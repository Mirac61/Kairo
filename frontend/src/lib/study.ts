// Reine Logik der Lernseite, ohne Vue und DOM (test/study.test.ts).
import type { NoteNode, Project, Study, StudyQuestion, StudyTopic } from '@/api/client'
import { SETTLED_DAYS, shuffled } from './cards.ts'

export interface QuizItem {
  q: StudyQuestion
  options: string[] // gemischt, eine davon ist q.correct
}

export const quizItems = (qs: StudyQuestion[]): QuizItem[] =>
  qs.map((q) => ({ q, options: shuffled([q.correct, ...q.wrong]) }))

// Eine Aufgabe hat keine Antworten zum Ankreuzen: Die Lösung wird eingetippt und danach bewertet.
export const isTask = (q: StudyQuestion) => !q.wrong.length

// Ein laufendes Quiz. Falsch beantwortete Fragen hängen hinten noch einmal dran, bis sie sitzen;
// für das Ergebnis zählen nur die ersten `first` Antworten.
export interface QuizRun {
  items: QuizItem[]
  answers: string[]
  marks: Record<number, { right: boolean; feedback: string }> // Bewertung der Aufgaben, von Jarvis oder selbst
  draft: string // angefangene Lösung der aktuellen Aufgabe
  at: number
  first: number
  due: string // nächster Termin, sobald das Ergebnis gespeichert ist
  done: boolean
  rest?: boolean // eine Etappe ist geschafft, die nächste noch nicht begonnen
}

export const newRun = (qs: StudyQuestion[]): QuizRun => ({
  // Gemischt, sonst merkt man sich beim Wiederholen die Reihenfolge; die Aufgaben kommen nach dem Aufwärmen.
  items: quizItems(shuffled(qs).sort((a, b) => Number(isTask(a)) - Number(isTask(b)))),
  answers: [],
  marks: {},
  draft: '',
  at: 0,
  first: qs.length,
  due: '',
  done: false,
})

export const isRight = (r: QuizRun, i: number) =>
  isTask(r.items[i]!.q) ? !!r.marks[i]?.right : r.answers[i] === r.items[i]!.q.correct

// Ein langes Quiz läuft in Etappen von etwa fünf Fragen: nach wie vielen Fragen jede endet.
export function legEnds(first: number): number[] {
  const n = Math.max(1, Math.round(first / 5))
  return Array.from({ length: n }, (_, i) => Math.round(((i + 1) * first) / n))
}

// Nach der Antwort auf die aktuelle Frage: zur nächsten, sonst ist das Quiz fertig.
export function advance(r: QuizRun) {
  if (!isRight(r, r.at)) r.items.push(...quizItems([r.items[r.at]!.q]))
  r.draft = ''
  if (r.at < r.items.length - 1) r.at++
  else r.done = true
  r.rest = !r.done && r.at < r.first && legEnds(r.first).includes(r.at)
}

export const wrongFirst = (r: QuizRun) =>
  r.items
    .slice(0, r.first)
    .map((x, i) => ({ q: x.q, chosen: r.answers[i]! }))
    .filter((_, i) => !isRight(r, i))

// Kurze Runde: ein paar gespeicherte Fragen aus Themen, deren Quiz schon gemacht ist. Neue Themen fehlen, sonst wären
// ihre Antworten vor dem ersten Quiz verraten. Nur Ankreuzfragen: Aufgaben dauern länger und kosten Jarvis-Budget.
export const roundQuestions = (topics: StudyTopic[]): StudyQuestion[] =>
  shuffled(
    topics.flatMap((x) => (x.due && x.content?.questions.filter((q) => !isTask(q))) || []),
  ).slice(0, 5)

// Hier liegt der Stand eines Quiz im Browser, samt Ergebnis, bis es neu gestartet wird.
export const quizKey = (topicId: string) => `kairo-quiz-${topicId}`

// Gespeicherter Zwischenstand; null, wenn es keinen gibt oder das Quiz inzwischen neu erstellt wurde.
export function parseRun(raw: string | null, qs: StudyQuestion[]): QuizRun | null {
  try {
    const r = JSON.parse(raw || 'null') as QuizRun | null
    const same = (xs: StudyQuestion[]) => JSON.stringify(xs.map((x) => JSON.stringify(x)).sort())
    if (!r || same(r.items.slice(0, r.first).map((x) => x.q)) !== same(qs)) return null
    return { ...r, marks: r.marks ?? {}, draft: r.draft ?? '' } // ältere Zwischenstände kennen beides nicht
  } catch {
    return null
  }
}

// Voraussetzungen, die noch fehlen. Weggelassene Themen und fehlende Dateien halten nie etwas auf.
export const unmet = (x: StudyTopic, topics: StudyTopic[]) =>
  topics.filter((o) => x.requires.includes(o.id) && !o.missing && !o.mastered_on)

// Themen, die mit dem heute zum ersten Mal bestandenen x offen stehen.
export const unlockedBy = (x: StudyTopic, topics: StudyTopic[], today: string) =>
  x.mastered_on !== today
    ? []
    : topics.filter(
        (o) =>
          o.requires.includes(x.id) && !o.mastered_on && !o.missing && !unmet(o, topics).length,
      )

// Die Sperre ist weich: 'later' heißt nur „erst etwas anderes“, öffnen geht trotzdem.
export type NodeState = 'mastered' | 'open' | 'later'
export const nodeState = (x: StudyTopic, topics: StudyTopic[]): NodeState =>
  x.mastered_on ? 'mastered' : unmet(x, topics).length ? 'later' : 'open'

// Wie fest ein Thema sitzt, mit denselben Grenzen wie bei den Lernkarten: 0 neu, 1 angefangen (letztes Quiz
// nicht bestanden), 2 bestanden, 3 sitzt (7 Tage Abstand), 4 sitzt sicher (30 Tage).
export const STAGES = ['Neu', 'Angefangen', 'Bestanden', 'Sitzt', 'Sitzt sicher']
export const topicStage = (x: StudyTopic) =>
  !x.due
    ? 0
    : x.last_score < 60
      ? 1
      : x.interval_days < SETTLED_DAYS
        ? 2
        : x.interval_days < 30
          ? 3
          : 4

// Kurzer Name für Baum und Knöpfe: ohne den Anfang, den alle Dateien teilen.
export function shortName(x: StudyTopic, topics: StudyTopic[]): string {
  const cut = sharedPrefix(topics.map((o) => o.name)).length
  return (x.name.slice(cut) || x.name).replaceAll('_', ' ')
}

// „K7 Graphen“ wird zu K7 + Graphen; ohne Nummer bleibt `no` leer.
export function splitName(name: string): { no: string; name: string } {
  const m = /^(?=\S*\d)(\S{1,6}) (.+)$/.exec(name)
  return m ? { no: m[1]!, name: m[2]! } : { no: '', name }
}

// Der gemeinsame Anfang aller Dateinamen („algorithmen_skript_“) sagt im Baum nichts aus und fällt weg.
export function sharedPrefix(names: string[]): string {
  if (names.length < 2) return ''
  let p = names[0]!
  for (const n of names) while (!n.startsWith(p)) p = p.slice(0, -1)
  return p.slice(0, Math.max(...[' ', '_', '-'].map((c) => p.lastIndexOf(c))) + 1)
}

// Mindestmaße des Baums; breiter wird er im Ganzen gestreckt.
export const NODE_W = 108 // drei nebeneinander passen aufs Handy
const LANE_W = 10 // Lücke für eine durchlaufende Linie
const GAP_X = 10
export const cellWidth = (c: TreeCell) => (c.lane ? LANE_W : NODE_W)

// Ein Platz in einer Zeile des Baums: ein Thema, oder die Lücke, durch die eine lange Linie zu ihm läuft.
export interface TreeCell {
  key: string
  topic: StudyTopic
  lane: boolean
  above: string[] // Plätze der Zeile darüber, von denen eine Linie kommt
  x: number // Mitte
}

// Zeilen des Skill-Trees: ein Thema steht eine Zeile unter seiner tiefsten Voraussetzung. Linien über mehrere
// Zeilen bekommen eigene Lücken, damit sie nie durch ein Thema laufen. Kanten, die schon über ein anderes
// Thema folgen, entfallen. Themen ganz ohne Verbindung kommen in `loose`.
export function treeRows(all: StudyTopic[]): {
  rows: TreeCell[][]
  width: number
  loose: StudyTopic[]
} {
  const byId = new Map(all.map((x) => [x.id, x]))
  const reqs = (x: StudyTopic) => x.requires.flatMap((id) => byId.get(id) ?? [])
  const needed = new Set(all.flatMap((x) => x.requires))
  const isLoose = (x: StudyTopic) => !needed.has(x.id) && !reqs(x).length
  const depths = new Map<string, number>()
  const depth = (x: StudyTopic): number => {
    const known = depths.get(x.id)
    if (known !== undefined) return known
    depths.set(x.id, 0) // gegen Kreise; das Backend lässt keine zu
    const d = Math.max(0, ...reqs(x).map((r) => depth(r) + 1))
    depths.set(x.id, d)
    return d
  }
  const reaches = (from: StudyTopic, id: string): boolean =>
    reqs(from).some((r) => r.id === id || (depth(r) < depth(from) && reaches(r, id)))

  const rows: TreeCell[][] = []
  const add = (row: number, key: string, topic: StudyTopic, above: string[]) =>
    (rows[row] ??= []).push({ key, topic, lane: key !== topic.id, above, x: 0 })
  for (const x of all) {
    if (isLoose(x)) continue
    const direct = reqs(x).filter((r) => !reqs(x).some((o) => o !== r && reaches(o, r.id)))
    const above = direct.map((r) => {
      let from = r.id
      for (let row = depth(r) + 1; row < depth(x); row++) {
        const key = `${r.id}>${x.id}@${row}`
        add(row, key, x, [from])
        from = key
      }
      return from
    })
    add(depth(x), x.id, x, above)
  }

  const width = Math.max(
    0,
    ...rows.map((r) => r.reduce((sum, c) => sum + cellWidth(c) + GAP_X, -GAP_X)),
  )
  const at = new Map<string, number>()
  for (const row of rows) {
    for (const c of row)
      c.x = c.above.length
        ? c.above.reduce((sum, k) => sum + at.get(k)!, 0) / c.above.length
        : width / 2
    placeRow(row, width)
    for (const c of row) at.set(c.key, c.x)
  }
  return { rows, width, loose: all.filter(isLoose) }
}

// Jeder Platz möchte unter die Mitte seiner Vorgänger (c.x). Wo es eng wird, rücken Nachbarn gemeinsam so weit
// auseinander wie nötig, bleiben aber zusammen mittig unter ihrem Wunschort.
function placeRow(row: TreeCell[], width: number) {
  row.sort((a, b) => a.x - b.x)
  const offsets: number[] = []
  row.forEach((c, i) => {
    const prev = row[i - 1]
    offsets.push(prev ? offsets[i - 1]! + (cellWidth(prev) + cellWidth(c)) / 2 + GAP_X : 0)
  })
  const groups: { sum: number; n: number }[] = []
  row.forEach((c, i) => {
    let g = { sum: c.x - offsets[i]!, n: 1 }
    for (let p = groups.at(-1); p && p.sum / p.n > g.sum / g.n; p = groups.at(-1)) {
      g = { sum: g.sum + p.sum, n: g.n + p.n }
      groups.pop()
    }
    groups.push(g)
  })
  const min = cellWidth(row[0]!) / 2
  const max = width - cellWidth(row.at(-1)!) / 2 - offsets.at(-1)!
  const starts = groups.flatMap((g) => Array<number>(g.n).fill(g.sum / g.n))
  row.forEach((c, i) => (c.x = Math.min(max, Math.max(min, starts[i]!)) + offsets[i]!))
}

// Was als Nächstes dran ist: erst fällige Wiederholungen, die älteste zuerst, dann neuer Stoff in Reihenfolge,
// bevorzugt solcher, dessen Voraussetzungen sitzen.
export function nextTopic(s: Study, today: string, current = ''): StudyTopic | undefined {
  const open = s.topics.filter((x) => x.path !== current && !x.missing && (x.content || s.jarvis))
  return (
    open.filter((x) => x.due && x.due <= today).sort((a, b) => a.due.localeCompare(b.due))[0] ??
    open.find((x) => !x.due && !unmet(x, s.topics).length) ??
    open.find((x) => !x.due)
  )
}

// Module für „Lernen“ auf der Startseite: erst das mit dem nächsten Lernblock, dann nach Prüfung, danach keins mehr.
// blocks sind die Titel der restlichen Termine von heute; Lernblöcke heißen „Modul: Themen“.
export function studyModules(projects: Project[], blocks: string[], today: string): Project[] {
  const block = (p: Project) => {
    const i = blocks.findIndex((title) => title.startsWith(`${p.name}: `))
    return i < 0 ? blocks.length : i
  }
  return projects
    .filter((p) => p.kind === 'MODULE' && p.status === 'ACTIVE' && (p.exam_date || '9') >= today)
    .sort((a, b) => block(a) - block(b) || (a.exam_date || '9').localeCompare(b.exam_date || '9'))
}

// Alle Ordner des Notizbaums als Pfade.
export const folders = (ns: NoteNode[]): string[] =>
  ns.flatMap((n) => (n.dir ? [n.path, ...folders(n.children ?? [])] : []))

// Frage an Jarvis zu einer falsch beantworteten Quizfrage. Das Backend nimmt höchstens 8000 Zeichen.
export function explainPrompt(topic: string, q: StudyQuestion, chosen: string): string {
  const cut = (s: string) => s.slice(0, 1500)
  return [
    `Ich lerne gerade „${topic}“ und habe diese Quizfrage falsch beantwortet.`,
    `Frage: ${cut(q.question)}`,
    `Meine Antwort: ${cut(chosen)}`,
    `Richtig wäre: ${cut(q.correct)}`,
    `Begründung aus dem Quiz: ${cut(q.explanation)}`,
    'Erklär mir das bitte einfach und von Grund auf, mit einem Beispiel. Stell mir danach eine kurze Frage, mit der ich prüfen kann, ob ich es verstanden habe.',
  ].join('\n')
}

export interface PageText {
  str: string
  transform: number[]
  width: number
  height: number
  fontName?: string
}

// Vergleich ohne Groß/Klein, Leerraum, Trennstriche und Ligaturen. NFKD: Umlaute passen auch zerlegt zusammen.
export const plain = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\s\u00ad\u2010-]+/g, '')

// Wo label auf einer PDF-Seite steht: je Treffer und Textstück die vier Ecken in PDF-Koordinaten. Alle Treffer,
// sonst verrät ein zweiter die Lösung. Leer, wenn der Begriff nicht als Text auf der Seite liegt.
export function labelBoxes(
  items: PageText[],
  label: string,
  measure: (s: string, font?: string) => number = (s) => s.length,
): [number, number][][] {
  let text = ''
  const at: [number, number][] = [] // je Zeichen von text: Textstück und Stelle darin
  items.forEach(({ str }, i) => {
    for (let k = 0; k < str.length; k++)
      for (const c of plain(str[k]!)) {
        text += c
        at.push([i, k])
      }
  })
  const want = plain(label)
  const boxes: [number, number][][] = []
  for (let p = text.indexOf(want); want && p >= 0; p = text.indexOf(want, p + 1)) {
    const span = new Map<number, [number, number]>()
    for (const [i, k] of at.slice(p, p + want.length)) span.set(i, [span.get(i)?.[0] ?? k, k + 1])
    for (const [i, [from, to]] of span) {
      const { str, transform, width, height, fontName } = items[i]!
      const [a = 1, b = 0, , , x = 0, y = 0] = transform
      const len = Math.hypot(a, b) || 1
      const [ux, uy] = [a / len, b / len] // Schreibrichtung, auch bei gedrehtem Text
      const h = height || len
      const full = measure(str, fontName) || 1
      const x0 = (width * measure(str.slice(0, from), fontName)) / full - h * 0.25
      const x1 = (width * measure(str.slice(0, to), fontName)) / full + h * 0.25
      const corner = (along: number, up: number): [number, number] => [
        x + ux * along - uy * up,
        y + uy * along + ux * up,
      ]
      boxes.push([corner(x0, -0.3 * h), corner(x1, -0.3 * h), corner(x1, h), corner(x0, h)])
    }
  }
  return boxes
}
