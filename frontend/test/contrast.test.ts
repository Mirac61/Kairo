// Nebentext (--tx-muted) muss in jeder Palette und jedem Theme WCAG AA (4,5:1) erreichen: node --test test/contrast.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const css = readFileSync(join(import.meta.dirname, '..', 'src', 'design.css'), 'utf8')
const PALETTES = ['graphit', 'slate2', 'neutral', 'carbonfox', 'dragon']

// Token-Blöcke stehen je als eigene Regel „selector { --x: …; }“ am Zeilenanfang.
function block(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`)
  if (start < 0) return {}
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start))
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
  )
}

// Reihenfolge wie die Kaskade: gleiche Spezifität → spätere Regel gewinnt, Palette steht nach dem Theme-Block.
function vars(palette: string, theme: 'dark' | 'light') {
  const p = `:root[data-palette='${palette}']`
  return theme === 'dark'
    ? { ...block(':root'), ...block(p) }
    : {
        ...block(':root'),
        ...block(":root[data-theme='light']"),
        ...block(p),
        ...block(`${p}[data-theme='light']`),
      }
}

function luminance(hex: string): number {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h.slice(0, 6)
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function ratio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

test('Kontrastformel stimmt', () => {
  assert.equal(Math.round(ratio('#000000', '#ffffff')), 21)
  assert.equal(ratio('#777777', '#777777'), 1)
})

for (const palette of PALETTES) {
  for (const theme of ['dark', 'light'] as const) {
    test(`${palette}/${theme}: --tx-muted auf --bg-0 bis --bg-2 ≥ 4.5`, () => {
      const v = vars(palette, theme)
      for (const bg of ['--bg-0', '--bg-1', '--bg-2']) {
        const r = ratio(v['--tx-muted'], v[bg])
        assert.ok(r >= 4.5, `${v['--tx-muted']} auf ${bg} ${v[bg]}: ${r.toFixed(2)}`)
      }
    })
  }
}
