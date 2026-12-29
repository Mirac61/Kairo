import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Project, Study, StudyTopic } from '../src/api/client.ts'
import {
  advance,
  explainPrompt,
  folders,
  labelBoxes,
  legEnds,
  newRun,
  nextTopic,
  nodeState,
  parseRun,
  quizItems,
  roundQuestions,
  studyModules,
  cellWidth,
  splitName,
  topicStage,
  unlockedBy,
  sharedPrefix,
  treeRows,
  wrongFirst,
} from '../src/lib/study.ts'

const q = { question: 'Q', correct: 'A', wrong: ['B', 'C', 'D'], explanation: 'E' }

test('quizItems: alle Antworten genau einmal', () => {
  const [item] = quizItems([q])
  assert.deepEqual([...item!.options].sort(), ['A', 'B', 'C', 'D'])
})

test('Quiz: Fehler kommen wieder, bis sie sitzen; es zählt die erste Antwort', () => {
  const run = newRun([q, { ...q, question: 'Q2' }])
  const answer = (a: string) => {
    run.answers[run.at] = a
    advance(run)
  }
  const first = run.items[0]!.q.question // gemischt
  answer('B')
  answer('A')
  assert.equal(run.done, false)
  assert.equal(run.items[run.at]!.q.question, first)
  answer('C') // wieder falsch
  assert.equal(run.done, false)
  answer('A')
  assert.equal(run.done, true)
  assert.deepEqual(
    wrongFirst(run).map((x) => [x.q.question, x.chosen]),
    [[first, 'B']],
  )
})

test('Etappen: etwa fünf Fragen, Pause dazwischen, aber nicht am Ende oder bei Wiederholungen', () => {
  assert.deepEqual(legEnds(5), [5])
  assert.deepEqual(legEnds(8), [4, 8])
  assert.deepEqual(legEnds(18), [5, 9, 14, 18])
  assert.deepEqual(legEnds(24), [5, 10, 14, 19, 24])
  const run = newRun(Array.from({ length: 8 }, (_, i) => ({ ...q, question: `Q${i}` })))
  const rests: number[] = []
  for (let i = 0; !run.done; i++) {
    run.answers[run.at] = i ? 'A' : 'B' // die erste falsch, sie kommt am Ende wieder
    advance(run)
    if (run.rest) rests.push(run.at)
  }
  assert.equal(run.items.length, 9)
  assert.deepEqual(rests, [4])
})

test('unlockedBy: nur was seit heute ganz offen steht', () => {
  const topic = (id: string, requires: string[], mastered_on = '') =>
    ({ id, requires, mastered_on, missing: false }) as unknown as StudyTopic
  const all = [
    topic('a', [], '2027-01-10'),
    topic('b', ['a']),
    topic('c', ['a', 'b']), // b fehlt noch
    topic('d', ['a'], '2027-01-02'),
    topic('e', []),
  ]
  const ids = (today: string) => unlockedBy(all[0]!, all, today).map((x) => x.id)
  assert.deepEqual(ids('2027-01-10'), ['b'])
  assert.deepEqual(ids('2027-01-11'), []) // eine Wiederholung schaltet nichts neu frei
})

test('parseRun: setzt fort, aber nicht mit einem neu erstellten Quiz', () => {
  const qs = Array.from({ length: 8 }, (_, i) => ({ ...q, question: `Q${i}` }))
  const run = newRun(qs)
  run.answers[0] = 'B'
  advance(run)
  assert.deepEqual(parseRun(JSON.stringify(run), qs), run)
  assert.equal(
    parseRun(
      JSON.stringify(run),
      qs.map((x) => ({ ...x, explanation: 'neu' })),
    ),
    null,
  )
  for (const raw of [null, '', 'kaputt', '{}']) assert.equal(parseRun(raw, [q]), null)
})

test('nextTopic: Wiederholungen vor neuem Stoff', () => {
  const topic = (path: string, due: string, x: Partial<StudyTopic> = {}) =>
    ({
      path,
      due,
      content: null,
      missing: false,
      requires: [],
      mastered_on: '',
      ...x,
    }) as StudyTopic
  const next = (jarvis: boolean, topics: StudyTopic[], current = '') =>
    nextTopic({ topics, jarvis } as Study, '2027-01-10', current)?.path
  const all = [
    topic('a', '2027-01-09'),
    topic('b', '2027-01-08'),
    topic('weg', '', { missing: true }),
    topic('neu', ''),
    topic('später', '2027-01-11'),
  ]
  assert.equal(next(true, all), 'b')
  assert.equal(next(true, all, 'b'), 'a')
  assert.equal(next(true, all.slice(2)), 'neu')
  assert.equal(next(true, all.slice(4)), undefined)
  assert.equal(next(false, all), undefined) // ohne Jarvis und ohne Quiz geht nichts weiter
})

test('roundQuestions: fünf Ankreuzfragen, nur aus schon abgefragten Themen', () => {
  const qs = (id: string) => Array.from({ length: 4 }, (_, i) => ({ ...q, question: `${id}${i}` }))
  const topic = (id: string, due: string, extra: object[] = []) =>
    ({ due, content: { questions: [...qs(id), ...extra] } }) as unknown as StudyTopic
  const task = { ...q, question: 'Aufgabe', wrong: [] }
  const all = [topic('a', '2027-01-09', [task]), topic('b', '2027-02-01'), topic('neu', '')]
  const round = roundQuestions(all).map((x) => x.question)
  assert.equal(new Set(round).size, 5)
  assert.ok(round.every((x) => /^[ab]\d$/.test(x)))
  assert.deepEqual(
    roundQuestions([topic('neu', ''), { due: 'x', content: null } as StudyTopic]),
    [],
  )
})

test('studyModules: Lernblock von heute, dann nächste Prüfung, nichts nach der Prüfung', () => {
  const module = (name: string, exam_date: string | null, x: Partial<Project> = {}) =>
    ({ name, exam_date, kind: 'MODULE', status: 'ACTIVE', ...x }) as Project
  const all = [
    module('Ohne Termin', null),
    module('Spät', '2027-02-01'),
    module('Bald', '2027-01-10'),
    module('Vorbei', '2027-01-09'),
    module('Projekt', '2027-01-11', { kind: 'PROJECT' }),
    module('Alt', '2027-01-12', { status: 'COMPLETED' }),
  ]
  const names = (blocks: string[]) => studyModules(all, blocks, '2027-01-10').map((p) => p.name)
  assert.deepEqual(names([]), ['Bald', 'Spät', 'Ohne Termin'])
  assert.deepEqual(names(['Zahnarzt', 'Spät: K1, K2']), ['Spät', 'Bald', 'Ohne Termin'])
})

test('folders: verschachtelt, ohne Dateien', () => {
  const file = { name: 'x.md', path: 'Uni/x.md', dir: false }
  const sub = { name: 'AlgoDat', path: 'Uni/AlgoDat', dir: true }
  assert.deepEqual(folders([{ name: 'Uni', path: 'Uni', dir: true, children: [sub, file] }]), [
    'Uni',
    'Uni/AlgoDat',
  ])
})

test('explainPrompt bleibt unter dem Limit des Backends', () => {
  const long = 'x'.repeat(9000)
  const p = explainPrompt('T', { ...q, question: long, correct: long, explanation: long }, long)
  assert.ok(p.length < 8000)
  assert.match(explainPrompt('Bäume', q, 'B'), /Meine Antwort: B\nRichtig wäre: A/)
})

test('Skill-Tree: Ebenen, weiche Sperre und Reihenfolge', () => {
  const topic = (id: string, requires: string[] = [], mastered_on = '') =>
    ({
      id,
      path: id,
      name: id,
      requires,
      mastered_on,
      due: '',
      content: {},
      missing: false,
    }) as never
  const [a, b, c, d] = [topic('a', ['b']), topic('b'), topic('c', ['a', 'b']), topic('d', ['weg'])]
  const all = [a, b, c, d]
  const keys = (xs: never[]) => treeRows(xs).rows.map((r) => r.map((c) => c.key))
  assert.deepEqual(keys(all), [['b'], ['a'], ['c']]) // b→c folgt schon über a
  assert.deepEqual(treeRows(all).loose, [d])
  // Eine lange Linie bekommt eine Lücke, statt durch das Thema dazwischen zu laufen.
  assert.deepEqual(
    keys([topic('x'), topic('y', ['x']), topic('z', ['y']), topic('n'), topic('m', ['z', 'n'])])[1],
    ['y', 'n>m@1'],
  )
  assert.equal(nodeState(a, all), 'later')
  assert.equal(nodeState(d, all), 'open') // weggelassene Voraussetzung hält nichts auf
  const study = (topics: never[]) => ({ topics, jarvis: true }) as never
  assert.equal(nextTopic(study(all), '2027-01-04')?.id, 'b')
  assert.equal(nextTopic(study([a, topic('b', ['a'])]), '2027-01-04')?.id, 'a') // nie ohne Vorschlag
})

test('Skill-Tree: Themen stehen unter ihren Vorgängern und überlappen nie', () => {
  const topic = (id: string, ...requires: string[]) => ({ id, requires }) as unknown as StudyTopic
  const { rows, width } = treeRows([
    topic('1'),
    topic('2', '1'),
    topic('3', '1'),
    topic('4', '3'),
    topic('5', '2', '3'),
    topic('6', '2'),
    topic('7', '4'),
    topic('8', '1', '7'),
    topic('9', '1'),
    topic('10', '9', '7'),
  ])
  const x = new Map(rows.flat().map((c) => [c.key, c.x]))
  assert.equal(x.get('7'), x.get('4')) // Einzelkind genau unter seinem Vorgänger
  for (const row of rows) {
    let right = 0
    for (const c of row) {
      assert.ok(c.x - cellWidth(c) / 2 >= right - 1e-6, c.key)
      right = c.x + cellWidth(c) / 2
    }
    assert.ok(right <= width + 1e-6)
  }
})

test('sharedPrefix: nur ganze Wortteile, die alle Namen teilen', () => {
  assert.equal(sharedPrefix(['algo_skript_K1_Al', 'algo_skript_K10_It']), 'algo_skript_')
  assert.equal(sharedPrefix(['K1 Algorithmen', 'K2 Suchen']), '')
  assert.equal(sharedPrefix(['K1 Algorithmen']), '')
})

test('Karten: Nummer und Name getrennt, Stufe nach Ergebnis und Abstand', () => {
  assert.deepEqual(splitName('K7 Graphen'), { no: 'K7', name: 'Graphen' })
  assert.deepEqual(splitName('M05-2 DSP'), { no: 'M05-2', name: 'DSP' })
  assert.deepEqual(splitName('Die Bäume'), { no: '', name: 'Die Bäume' })
  const stage = (last_score: number, interval_days: number, due = '2027-01-01') =>
    topicStage({ due, last_score, interval_days } as StudyTopic)
  assert.equal(stage(0, 0, ''), 0)
  assert.equal(stage(59, 30), 1) // zuletzt durchgefallen zählt mehr als der alte Abstand
  assert.deepEqual([stage(60, 6), stage(60, 7), stage(60, 29), stage(60, 30)], [2, 3, 3, 4])
})

test('Aufgaben: kommen nach den Fragen, zählen nach Bewertung und kommen bei Fehlern wieder', () => {
  const task = { ...q, question: 'T', wrong: [] }
  const run = newRun([task, q])
  assert.deepEqual(
    run.items.map((x) => x.q.question),
    ['Q', 'T'],
  )
  run.answers[0] = 'A'
  advance(run)
  Object.assign(run, { draft: 'egal' })
  run.answers[1] = 'A' // wortgleich, aber als falsch bewertet
  run.marks[1] = { right: false, feedback: '' }
  advance(run)
  assert.deepEqual([run.done, run.draft, wrongFirst(run).length], [false, '', 1])
  run.answers[2] = 'anders gesagt'
  run.marks[2] = { right: true, feedback: '' }
  advance(run)
  assert.equal(run.done, true)
  // Zwischenstände von vor den Aufgaben bleiben lesbar.
  const old = JSON.parse(JSON.stringify(newRun([q])))
  delete old.marks
  delete old.draft
  assert.deepEqual(parseRun(JSON.stringify(old), [q])?.marks, {})
})

test('labelBoxes deckt jeden Treffer ab, auch über Textstücke und Trennungen', () => {
  const item = (str: string, x: number, y: number) => ({
    str,
    transform: [10, 0, 0, 10, x, y],
    width: str.length * 5,
    height: 10,
  })
  const page = [
    item('Die Wurzel', 0, 100),
    item('Sattel-', 0, 80),
    item('punkt und wur', 0, 60),
    item('zel', 80, 60),
  ]
  assert.equal(labelBoxes(page, 'Wurzel').length, 3) // einmal ganz, einmal auf zwei Stücke verteilt
  assert.equal(labelBoxes(page, 'Sattelpunkt').length, 2)
  assert.deepEqual(labelBoxes(page, 'Blatt'), [])
  assert.equal(labelBoxes([item('U\u0308bergang', 0, 0)], 'Übergang').length, 1)
  assert.equal(
    labelBoxes([item('Jacobi-', 0, 20), item('Iteration', 0, 0)], 'Jacobi-Iteration').length,
    2,
  )
  const [box] = labelBoxes(page, 'Wurzel')
  assert.deepEqual(box![0], [17.5, 97]) // beginnt kurz vor dem vierten Zeichen
})
