// Pausen-Erkennung im Jarvis-Gespräch: node --test test/voice.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { silence } from '../src/lib/voice.ts'

test('stoppt nach Sprechpause, nicht mittendrin', () => {
  const s = silence(0)
  assert.equal(s.feed(0.1, 100), false) // spricht
  assert.equal(s.feed(0.001, 1000), false) // kurze Pause
  assert.equal(s.feed(0.1, 1200), false) // spricht weiter
  assert.equal(s.feed(0.001, 2600), false)
  assert.equal(s.feed(0.001, 2800), true) // 1,6 s still
  assert.equal(s.spoke, true)
})

test('ohne Sprechen erst nach langer Stille', () => {
  const s = silence(0)
  assert.equal(s.feed(0.001, 5000), false)
  assert.equal(s.feed(0.001, 8100), true)
  assert.equal(s.spoke, false)
})
