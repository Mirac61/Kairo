// Jeder Text in t('…'), $t('…') und tn(n, '…', '…') hat eine englische Übersetzung: node --test test/i18n.test.ts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import en from '../src/lib/en.ts'
import { lang, t, tn } from '../src/lib/i18n.ts'

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.(vue|ts)$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  )
const STR = `'((?:[^'\\\\]|\\\\.)*)'`
const keys = new Set<string>()
const sources = files(new URL('../src', import.meta.url).pathname).map(
  (f) => [f, readFileSync(f, 'utf8')] as const,
)
for (const [, src] of sources) {
  for (const m of src.matchAll(new RegExp(`(?<![\\w.])\\$?t\\(${STR}`, 'g')))
    keys.add(m[1]!.replace(/\\'/g, "'"))
  for (const m of src.matchAll(new RegExp(`(?<![\\w.])\\$?tn\\([^,]+,\\s*${STR},\\s*${STR}`, 'g')))
    keys.add(m[1]!).add(m[2]!)
}

test('alle Schlüssel übersetzt', () => {
  const missing = [...keys].filter((k) => !(k in en)).sort()
  assert.deepEqual(
    missing,
    [],
    `fehlt in en.ts:\n${missing.map((k) => JSON.stringify(k)).join('\n')}`,
  )
  // Platzhalter bleiben gleich, sonst fehlen Werte im Text.
  for (const [k, v] of Object.entries(en))
    assert.deepEqual(v.match(/\{\w+\}/g)?.sort(), k.match(/\{\w+\}/g)?.sort(), k)
})

// Zeiteinträge korrigieren: Seit dem Widget-Raster (197aba8) fehlt die Oberfläche, die
// Entscheidung über eine Rückkehr ist offen. Client-Funktionen und Backend gibt es noch.
const PARKED = new Set([
  'Zeit nachtragen',
  'Eintragen',
  'Zeiteintrag gelöscht',
  'Zeiteintrag löschen?',
  'Noch keine Zeit erfasst.',
  'Starte eine Aufgabe, um Zeit zu erfassen.',
])

test('keine verwaisten Übersetzungen', () => {
  const all = sources
    .filter(([f]) => !f.endsWith('/lib/en.ts'))
    .map(([, src]) => src)
    .join('\n')
  // Als eigener String, nicht nur als Teil eines längeren Texts oder Kommentars.
  const used = (k: string) =>
    [`'${k.replace(/'/g, "\\'")}'`, `"${k}"`, `\`${k}\``].some((s) => all.includes(s))
  const orphaned = Object.keys(en).filter((k) => !PARKED.has(k) && !used(k))
  assert.deepEqual(
    orphaned,
    [],
    `ungenutzt in en.ts:\n${orphaned.map((k) => JSON.stringify(k)).join('\n')}`,
  )
  // Wieder benutzte Texte gehören aus PARKED heraus.
  assert.deepEqual(
    [...PARKED].filter((k) => used(k) || !(k in en)),
    [],
  )
})

test('t und tn', () => {
  lang.value = 'en'
  assert.equal(t('Speichern'), 'Save')
  assert.equal(t('nicht übersetzt'), 'nicht übersetzt')
  assert.equal(tn(1, '{n} Karte', '{n} Karten'), '1 card')
  assert.equal(tn(3, '{n} Karte', '{n} Karten'), '3 cards')
  lang.value = 'de'
  assert.equal(t('„{title}“ gelöscht', { title: 'X' }), '„X“ gelöscht')
})
