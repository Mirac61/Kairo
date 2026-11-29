// Ideen landen in einer Notiz: Einfügen der Zeile und Speichern mit Versionsprüfung.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addIdea, saveIdea, type IdeaIO } from '../src/lib/ideas.ts'

const d = '2026-11-29'

test('addIdea: Überschrift, Reihenfolge, Zeilen', () => {
  assert.equal(addIdea('', 'Heizung prüfen', d), '# Ideen\n\n- 2026-11-29 Heizung prüfen\n')
  assert.equal(addIdea('# Ideen', 'Neu', d), '# Ideen\n\n- 2026-11-29 Neu\n')
  assert.equal(
    addIdea('# Ideen\n\n- 2026-11-28 Alt\n', 'Neu', d),
    '# Ideen\n\n- 2026-11-29 Neu\n- 2026-11-28 Alt\n',
  )
  assert.equal(
    addIdea('', '  erste\n zweite\r\n\tdritte ', d),
    '# Ideen\n\n- 2026-11-29 erste zweite dritte\n',
  )
  assert.equal(addIdea('', '#Uni @fr', d), '# Ideen\n\n- 2026-11-29 #Uni @fr\n')
  assert.equal(addIdea('', 'kostet $& und $1', d), '# Ideen\n\n- 2026-11-29 kostet $& und $1\n')
})

test('addIdea: ohne Überschrift bleibt alles erhalten', () => {
  assert.equal(addIdea('Eigener Text\n', 'Neu', d), '- 2026-11-29 Neu\n\nEigener Text\n')
  assert.equal(addIdea('## Ideen\n', 'Neu', d), '- 2026-11-29 Neu\n\n## Ideen\n')
  assert.equal(addIdea('- alt\n', 'Neu', d), '- 2026-11-29 Neu\n- alt\n')
  assert.equal(
    addIdea('---\ntags: [a]\n---\nText\n', 'Neu', d),
    '---\ntags: [a]\n---\n- 2026-11-29 Neu\n\nText\n',
  )
  assert.equal(
    addIdea('# Ideen\r\n\r\n- alt\r\n', 'Neu', d),
    '# Ideen\r\n\r\n- 2026-11-29 Neu\r\n- alt\r\n',
  )
})

const fail = (status: number) => Object.assign(new Error(), { status })

// reads/creates/saves: je Aufruf das nächste Ergebnis; das letzte gilt weiter. Eine Zahl ist ein Fehlerstatus.
function fake(reads: (string | number)[], saves: number[] = [200], creates: number[] = [201]) {
  const log = { reads: 0, creates: 0, saved: [] as { content: string; mtime: string }[] }
  const next = <T>(list: T[], i: number) => list[Math.min(i, list.length - 1)]!
  const io: IdeaIO = {
    async read() {
      const r = next(reads, log.reads++)
      if (typeof r === 'number') throw fail(r)
      return { content: r, mtime: `r${log.reads}` }
    },
    async create() {
      const r = next(creates, log.creates++)
      if (r >= 400) throw fail(r)
      return { mtime: 'm0' }
    },
    async save(_path, content, mtime) {
      const r = next(saves, log.saved.length)
      log.saved.push({ content, mtime })
      if (r >= 400) throw fail(r)
    },
  }
  return { io, log }
}

test('legt fehlende Notiz an', async () => {
  const { io, log } = fake([404])
  await saveIdea('Neu', d, io)
  assert.deepEqual(log.saved, [{ content: '# Ideen\n\n- 2026-11-29 Neu\n', mtime: 'm0' }])
})

test('Anlegen kollidiert', async () => {
  const { io, log } = fake([404, '# Ideen\n\n- alt\n'], [200], [409])
  await saveIdea('Neu', d, io)
  assert.equal(log.saved.length, 1)
  assert.equal(log.saved[0]!.content, '# Ideen\n\n- 2026-11-29 Neu\n- alt\n')
})

test('ein Konflikt wird wiederholt', async () => {
  const { io, log } = fake(['# Ideen\n', '# Ideen\n\n- fremd\n'], [409, 200])
  await saveIdea('Neu', d, io)
  assert.equal(log.reads, 2)
  assert.equal(log.saved.length, 2)
  assert.deepEqual(log.saved[1], { content: '# Ideen\n\n- 2026-11-29 Neu\n- fremd\n', mtime: 'r2' })
})

test('zweiter Konflikt gibt auf', async () => {
  const { io, log } = fake(['# Ideen\n'], [409])
  await assert.rejects(saveIdea('Neu', d, io), { status: 409 })
  assert.equal(log.saved.length, 2)
})

test('anderer Fehler sofort', async () => {
  const { io, log } = fake(['# Ideen\n'], [500])
  await assert.rejects(saveIdea('Neu', d, io), { status: 500 })
  assert.equal(log.saved.length, 1)
})

test('Lesefehler legt nichts an', async () => {
  const { io, log } = fake([500])
  await assert.rejects(saveIdea('Neu', d, io), { status: 500 })
  assert.equal(log.creates + log.saved.length, 0)
})
