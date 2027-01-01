import test from 'node:test'
import assert from 'node:assert/strict'
import { fenceCode } from '../src/lib/codeFence.ts'

test('zäunt Code ohne Zaun ein und rückt ein', () => {
  const src =
    'Gegeben ist:\nint gcd1(int n, int m)\n{\nwhile (n != m)\n{\nif (n > m)\nn -= m;\nelse\nm -= n;\n}\nreturn n;\n}\nAufruf gcd1(12, 18). Gib an.'
  const out = fenceCode(src)
  assert.ok(
    out.includes(
      '```c\nint gcd1(int n, int m)\n{\n    while (n != m)\n    {\n        if (n > m)\n            n -= m;\n        else\n            m -= n;\n    }\n    return n;\n}\n```',
    ),
  )
  assert.ok(out.includes('Aufruf gcd1(12, 18). Gib an.'))
})

test('lässt Text und vorhandene Zäune in Ruhe', () => {
  assert.equal(fenceCode('Nur Text.\nNoch Text.'), 'Nur Text.\nNoch Text.')
  const f = '```c\nx = 1;\ny = 2;\n```'
  assert.equal(fenceCode(f), f)
})
