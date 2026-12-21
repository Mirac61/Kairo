// Reine Logik der Übersichtsseite, ohne Vue und DOM (test/overview.test.ts).
import type { Project } from '@/api/client'

const DAY = 86_400_000
// So lange ohne Arbeit gilt ein Projekt als „vergessen“.
export const STALE_DAYS = 14

// Tage bis zur Prüfung (negativ = vorbei), null ohne Termin.
export function examIn(exam: string | null | undefined, today: string): number | null {
  return exam ? Math.round((Date.parse(exam) - Date.parse(today)) / DAY) : null
}

// last = Zeitstempel (ms) der letzten Arbeit, 0 oder undefined = nie.
export function isStale(last: number | undefined, now: number): boolean {
  return !last || now - last > STALE_DAYS * DAY
}

// Module zuerst (nächste Prüfung oben, ohne Termin zuletzt), dann Projekte nach letzter Arbeit.
export function orderOverview(
  items: Project[],
  last: Record<string, number>,
  today: string,
): Project[] {
  const modules = items
    .filter((p) => p.kind === 'MODULE')
    .sort((a, b) => {
      const ea = examIn(a.exam_date, today) ?? Infinity
      const eb = examIn(b.exam_date, today) ?? Infinity
      return ea - eb || a.name.localeCompare(b.name)
    })
  const projects = items
    .filter((p) => p.kind !== 'MODULE')
    .sort((a, b) => (last[b.id] ?? 0) - (last[a.id] ?? 0) || a.name.localeCompare(b.name))
  return [...modules, ...projects]
}
