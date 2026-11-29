// Ziele nach der Anmeldung: nur innerhalb von Kairo.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { captureLink, safeRedirect } from '../src/lib/redirect.ts'

test('internes Ziel bleibt, alles andere geht nach /', () => {
  const link = captureLink('Heizung & Bad #1 +2 100% über')
  assert.equal(safeRedirect(link), link)
  for (const bad of [
    '//evil.example',
    'https://evil.example',
    '/\\evil.example',
    '/\t/evil.example',
    'tasks',
    '',
    undefined,
    ['/a', '/b'],
    '/login',
    '/login?redirect=/x',
    '/setup',
  ])
    assert.equal(safeRedirect(bad), '/', String(bad))
})
