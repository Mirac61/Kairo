import type { EventApi, EventInput } from '@fullcalendar/core'
import { addDays, hhmm, hm, isoWeek, ymd } from '@/lib/dates'
import { t } from '@/lib/i18n'

export { isoWeek }

export function createDomElement(tag: string, className: string, textContent = ''): HTMLElement {
  const element = document.createElement(tag)
  element.className = className
  element.textContent = textContent
  return element
}

// Ist und Plan stehen nur noch im Tooltip des Tageskopfs; der Vergleich lebt im Rückblick.
export function paintDay(th: HTMLElement, stats: Map<string, [number, number]>): void {
  if (!th.querySelector('.kt-dh')) return // Monats- und Tagesansicht haben keine Statistik

  const [p, ist] = stats.get(th.dataset.date ?? '') ?? [0, 0]
  th.title = `${t('Ist')}: ${hm(ist)} · ${t('Plan')}: ${hm(p)}`
}

export function renderDayHeader(
  a: { date: Date; isToday: boolean; view: { type: string } },
  localeVal: string,
): string | { domNodes: HTMLElement[] } {
  const month = a.view.type === 'dayGridMonth'
  const wd = a.date
    .toLocaleDateString(localeVal, { weekday: month ? 'short' : 'long' })
    .replace('.', '')
  if (month) return wd
  if (a.view.type === 'timeGridDay') {
    const head = createDomElement('div', 'kt-dayhead')
    head.append(
      createDomElement('span', '', t('Plan')),
      createDomElement('span', 'kt-trk-h', t('Erfasst')),
    )
    return { domNodes: [head] }
  }
  const root = createDomElement('div', `kt-dh${a.isToday ? ' today' : ''}`)
  root.append(
    createDomElement('small', 'kt-wd-l', wd),
    createDomElement(
      'small',
      'kt-wd-s',
      a.date.toLocaleDateString(localeVal, { weekday: 'short' }).replace('.', ''),
    ),
    createDomElement('b', '', String(a.date.getDate())),
  )
  return { domNodes: [root] }
}

// Platzhalter beim ersten Laden: echte FullCalendar-Einträge, damit sie in jeder Ansicht in den Spalten sitzen.
// Je Tag ein anderes Muster aus [Minuten nach Beginn, Dauer]; manche Tage bleiben dünn, wie eine echte Woche.
const SKELETON_DAYS: [number, number][][] = [
  [
    [60, 90],
    [270, 60],
  ],
  [[150, 60]],
  [
    [30, 120],
    [330, 90],
  ],
  [],
  [
    [90, 60],
    [210, 90],
  ],
]

// base: Minute des Tages, an der der sichtbare Ausschnitt beginnt.
export function skeletonEvents(from: Date, to: Date, month: boolean, base: number): EventInput[] {
  const events: EventInput[] = []
  for (let d = from, i = 0; d < to; d = addDays(d, 1), i++) {
    const pattern = SKELETON_DAYS[i % SKELETON_DAYS.length]!
    pattern.forEach(([offset, length], k) => {
      if (month && k > 0) return
      const at = (min: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, min)
      events.push({
        id: `sk:${i}:${k}`,
        start: month ? ymd(d) : at(base + offset),
        end: month ? undefined : at(base + offset + length),
        allDay: month,
        classNames: ['kt-sk'],
        editable: false,
        interactive: false,
        extendedProps: { kind: 'skeleton' },
      })
    })
  }
  return events
}

export function renderEventContent(a: { event: EventApi; view: { type: string } }): {
  domNodes: HTMLElement[]
} {
  const { event } = a
  const p = event.extendedProps as { kind: string; proj?: string; place?: string }
  if (p.kind === 'skeleton') {
    const card = createDomElement('div', 'kt-sk-in')
    card.setAttribute('aria-hidden', 'true')
    card.append(createDomElement('i', 'sk'), createDomElement('i', 'sk'))
    return { domNodes: [card] }
  }
  if (p.kind === 'track') {
    if (a.view.type !== 'timeGridDay') return { domNodes: [] }
    const x = event.extendedProps as { title: string; label: string }
    const card = createDomElement('div', 'kt-trk')
    card.append(createDomElement('b', '', x.title), createDomElement('span', '', x.label))
    return { domNodes: [card] }
  }
  const month = a.view.type === 'dayGridMonth'
  const { start, end } = event
  const timed = !event.allDay && start
  const time = createDomElement('span', 'kt-time', timed ? hhmm(start) : '')
  if (timed && end && !month) {
    time.append(createDomElement('span', 'kt-end', `–${hhmm(end)}`))
  }
  const titleText = createDomElement('span', 'kt-title', event.title)
  const meta = [p.proj, p.place].filter(Boolean).join(' · ')
  const root = createDomElement('div', month ? 'kt-in kt-month' : 'kt-in')
  if (month) {
    root.append(...(timed ? [time] : []), titleText)
  } else {
    const head = createDomElement('div', 'kt-head')
    head.append(titleText)
    root.append(
      head,
      ...(timed ? [time] : []),
      ...(meta ? [createDomElement('span', 'kt-meta', meta)] : []),
    )
  }
  return { domNodes: [root] }
}

export function mountEvent(a: { event: EventApi; el: HTMLElement; timeText: string }): void {
  if (a.event.extendedProps.kind === 'skeleton') return
  const color = a.event.extendedProps.color as string | undefined
  if (color) {
    a.el.style.setProperty('--acc', color)
    const m = color.match(/--p-([a-z]+)/) || color.match(/^([a-z]+)$/)
    if (m?.[1]) {
      a.el.setAttribute('data-color', m[1])
    }
  } else {
    a.el.setAttribute('data-color', 'blue')
  }
  const x = a.event.extendedProps as { kind: string; title?: string; label?: string }
  a.el.title =
    x.kind === 'track'
      ? `${t('Erfasst')}: ${x.title} · ${x.label}`
      : `${a.timeText ? `${a.timeText} ` : ''}${a.event.title}`
  if (x.kind === 'habit') {
    a.el.title += ` · ${t('Klick hakt ab, Verschieben ändert die Uhrzeit an allen Tagen')}`
  }
}

export function scrollStart(slotMinHour: number, evs: EventApi[] = []): string {
  const h = new Date().getHours() - 1
  let m = h <= slotMinHour ? slotMinHour * 60 : (h - 1) * 60 + 30
  for (const e of evs) {
    if (e.allDay || !e.start || !e.end || e.extendedProps.kind === 'track') continue
    const s = e.start.getHours() * 60 + e.start.getMinutes()
    if (s < m && m < e.end.getHours() * 60 + e.end.getMinutes()) {
      m = Math.floor(s / 60) * 60 - 30
    }
  }
  m = Math.max(m, slotMinHour * 60)
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`
}
