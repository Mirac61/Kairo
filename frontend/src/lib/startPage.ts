// Reine Logik der Startseite, ohne Vue und DOM (test/startPage.test.ts).

const DAY_MIN = 24 * 60
const DAY_MS = 86_400_000

export interface DayWindow {
  start: number // Minuten seit Mitternacht
  end: number
}

// Arbeitsfenster aus dem Backend; ohne Fenster (0/0) zählt der sichtbare Tagesbereich aus den Einstellungen.
export function dayWindow(
  workStart: number,
  workEnd: number,
  prefStartHour: number,
  prefEndHour: number,
): DayWindow {
  return workEnd > workStart
    ? { start: workStart, end: workEnd }
    : { start: prefStartHour * 60, end: prefEndHour * 60 }
}

// Stand der Sonne: p läuft tagsüber von Aufgang (0) bis Untergang (1), nachts der Mond ebenso.
export function sunState(nowMin: number, { start, end }: DayWindow) {
  if (nowMin >= start && nowMin < end) return { p: (nowMin - start) / (end - start), night: false }
  const sinceEnd = (nowMin < start ? nowMin + DAY_MIN : nowMin) - end
  return { p: sinceEnd / (DAY_MIN - end + start), night: true }
}

export function timeLeft(nowMin: number, { start, end }: DayWindow) {
  if (nowMin < start) return { kind: 'before' as const, minutes: start }
  if (nowMin >= end) return { kind: 'after' as const, minutes: 0 }
  return { kind: 'left' as const, minutes: end - nowMin }
}

export type HeroKind = 'run' | 'review' | 'plan' | 'task' | 'done'

// Was oben steht. Ab Feierabend der Rückblick, damit die Seite nicht „Feierabend“ und „Starten“ zugleich sagt.
export function heroKind(s: {
  running: boolean // läuft oder ist pausiert
  nowMin: number
  dayEnd: number
  planSkipped: boolean
  candidates: number
  hasPlannedBlock: boolean
  hasTask: boolean
}): HeroKind {
  if (s.running) return 'run'
  if (s.nowMin >= s.dayEnd) return 'review'
  if (s.nowMin < 12 * 60 && !s.planSkipped && s.candidates && !s.hasPlannedBlock) return 'plan'
  return s.hasTask ? 'task' : 'done'
}

// Aktive Projekte, an denen länger keine Zeit erfasst wurde. Projekte ohne jede erfasste Zeit fehlen:
// über sie weiß Kairo nicht, wann zuletzt daran gearbeitet wurde.
export function dormantProjects<P extends { id: string; status: string }>(
  projects: P[],
  stats: { project_id: string; last_active_at: string }[],
  now: number,
  minDays = 14,
  max = 2,
): { project: P; lastActive: number }[] {
  const last = new Map(stats.map((s) => [s.project_id, Date.parse(s.last_active_at)]))
  return projects
    .filter((p) => p.status === 'ACTIVE')
    .map((project) => ({ project, lastActive: last.get(project.id) ?? NaN }))
    .filter((x) => now - x.lastActive >= minDays * DAY_MS)
    .sort((a, b) => a.lastActive - b.lastActive)
    .slice(0, max)
}
