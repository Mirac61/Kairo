import assert from 'node:assert/strict'
import { test } from 'node:test'
import { examIn, isStale, orderOverview } from '../src/lib/overview.ts'

const p = (id: string, kind: 'PROJECT' | 'MODULE', exam: string | null = null) =>
  ({
    id,
    name: id,
    description: '',
    local_path: null,
    status: 'ACTIVE',
    color: 'blue',
    kind,
    exam_date: exam,
  }) as const

test('examIn zählt Tage bis zur Prüfung', () => {
  assert.equal(examIn('2027-02-10', '2027-02-01'), 9)
  assert.equal(examIn('2027-02-01', '2027-02-03'), -2)
  assert.equal(examIn(null, '2027-02-01'), null)
})

test('isStale: nie oder älter als 14 Tage', () => {
  const now = Date.parse('2027-02-20')
  assert.equal(isStale(undefined, now), true)
  assert.equal(isStale(Date.parse('2027-02-01'), now), true)
  assert.equal(isStale(Date.parse('2027-02-10'), now), false)
})

test('orderOverview: Module nach Prüfung, dann Projekte nach letzter Arbeit', () => {
  const items = [
    p('alt', 'PROJECT'),
    p('neu', 'PROJECT'),
    p('ohne', 'MODULE'),
    p('spaet', 'MODULE', '2027-03-01'),
    p('bald', 'MODULE', '2027-02-10'),
  ]
  const order = orderOverview(items, { alt: 1, neu: 2 }, '2027-02-01').map((x) => x.id)
  assert.deepEqual(order, ['bald', 'spaet', 'ohne', 'neu', 'alt'])
})
