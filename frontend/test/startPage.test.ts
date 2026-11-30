// Reine Logik der Startseite: Arbeitsfenster, Stand der Sonne, Zustand der Karte oben, ruhende Projekte.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dayWindow, dormantProjects, heroKind, sunState, timeLeft } from '../src/lib/startPage.ts'

const day = { start: 9 * 60, end: 17 * 60 }

test('Arbeitsfenster: vom Backend, sonst der sichtbare Tagesbereich', () => {
  assert.deepEqual(dayWindow(540, 1020, 7, 22), { start: 540, end: 1020 })
  assert.deepEqual(dayWindow(0, 0, 7, 22), { start: 420, end: 1320 })
})

test('Sonne: tagsüber 0 bis 1, danach läuft die Nacht über Mitternacht weiter', () => {
  assert.deepEqual(sunState(540, day), { p: 0, night: false })
  assert.deepEqual(sunState(780, day), { p: 0.5, night: false })
  assert.deepEqual(sunState(1020, day), { p: 0, night: true })
  // 16 Stunden Nacht: 01:00 liegt in der Mitte
  assert.deepEqual(sunState(60, day), { p: 0.5, night: true })
})

test('Restzeit: vor dem Tag, während des Tages, nach Feierabend', () => {
  assert.deepEqual(timeLeft(480, day), { kind: 'before', minutes: 540 })
  assert.deepEqual(timeLeft(960, day), { kind: 'left', minutes: 60 })
  assert.deepEqual(timeLeft(1020, day), { kind: 'after', minutes: 0 })
})

const base = {
  running: false,
  nowMin: 780,
  dayEnd: day.end,
  planSkipped: false,
  candidates: 2,
  hasPlannedBlock: false,
  hasTask: true,
}

test('Karte oben: Timer gewinnt, ab Feierabend Rückblick statt „Starten“', () => {
  assert.equal(heroKind({ ...base, running: true, nowMin: 1300 }), 'run')
  assert.equal(heroKind({ ...base, nowMin: 1019 }), 'task')
  assert.equal(heroKind({ ...base, nowMin: 1020 }), 'review')
  // Wer länger arbeitet, bekommt den Rückblick auch erst später.
  assert.equal(heroKind({ ...base, nowMin: 1100, dayEnd: 1200 }), 'task')
})

test('Karte oben: morgens Planen, solange es etwas zu planen gibt', () => {
  assert.equal(heroKind({ ...base, nowMin: 600 }), 'plan')
  assert.equal(heroKind({ ...base, nowMin: 600, planSkipped: true }), 'task')
  assert.equal(heroKind({ ...base, nowMin: 600, hasPlannedBlock: true }), 'task')
  assert.equal(heroKind({ ...base, nowMin: 600, candidates: 0 }), 'task')
  assert.equal(heroKind({ ...base, hasTask: false }), 'done')
})

test('Ruht: nur aktive Projekte mit alter erfasster Zeit, die ältesten zuerst, höchstens zwei', () => {
  const now = Date.parse('2026-11-29T12:00:00Z')
  const at = (days: number) => new Date(now - days * 86_400_000).toISOString()
  const projects = ['frisch', 'alt', 'uralt', 'drittes', 'pausiert', 'nie'].map((id) => ({
    id,
    name: id,
    status: id === 'pausiert' ? 'PAUSED' : 'ACTIVE',
  }))
  const stats = [
    { project_id: 'frisch', last_active_at: at(13) },
    { project_id: 'alt', last_active_at: at(30) },
    { project_id: 'uralt', last_active_at: at(120) },
    { project_id: 'drittes', last_active_at: at(14) },
    { project_id: 'pausiert', last_active_at: at(200) },
  ]
  assert.deepEqual(
    dormantProjects(projects, stats, now).map((x) => x.project.id),
    ['uralt', 'alt'],
  )
  assert.deepEqual(
    dormantProjects(projects, stats, now, 14, 5).map((x) => x.project.id),
    ['uralt', 'alt', 'drittes'],
  )
})
