import { test } from 'node:test'
import assert from 'node:assert/strict'
import { directoryRows, filterRows, sortRows, counts, viewCounts, pickView, neighbours, type DirInput } from './directory.ts'

const now = new Date('2026-12-19T12:00:00Z')
const c = (id: string, o: Partial<DirInput['clients'][number]> = {}): DirInput['clients'][number] => ({
  id, name: id.toUpperCase(), archived: false, joined: '2026-11-01', goal: 'lose', lastEntry: '2026-12-18', lastWorkout: null, daysLogged7: 4, lastCheckinWeek: '2026-12-07', ...o,
})
const base = (clients: DirInput['clients'], o: Partial<DirInput> = {}): DirInput => ({
  now, today: '2026-12-19', lastWeek: '2026-12-07', clients,
  programmes: new Map(), waiting: [], drafts: new Set(), skips: new Set(), overdueActions: new Map(),
  sent: clients.map((x) => ({ client_id: x.id, week_start: '2026-12-07' })), approvedSkips: [], intakeDone: new Set(clients.map((x) => x.id)), ...o,
})

test('status follows the attention rules: waiting > flagged > new > on track; archived stays archived', () => {
  const rows = directoryRows(base([c('w'), c('m'), c('n', { joined: '2026-12-15' }), c('o'), c('x', { archived: true })], {
    waiting: [{ checkin_id: 'k', client_id: 'w', submitted_at: '2026-12-18T09:00:00Z' }],
    sent: [{ client_id: 'w', week_start: '2026-12-07' }, { client_id: 'o', week_start: '2026-12-07' }],
  }))
  assert.deepEqual(rows.map((r) => [r.id, r.status]), [['w', 'review'], ['m', 'attention'], ['n', 'new'], ['o', 'ontrack'], ['x', 'archived']])
  assert.equal(rows[0]!.checkinId, 'k')
  assert.deepEqual(rows[1]!.next, { kind: 'due', week: '2026-12-07' })
  assert.deepEqual(rows[3]!.next, { kind: 'upcoming', week: '2026-12-14', due: '2026-12-21' })
  assert.equal(rows[4]!.next, null)
})

test('check-in rate counts only full weeks with the coach and leaves approved skips out', () => {
  const rows = directoryRows(base([c('a'), c('b', { joined: '2026-11-30' })], {
    sent: [{ client_id: 'a', week_start: '2026-12-07' }, { client_id: 'a', week_start: '2026-11-23' }, { client_id: 'b', week_start: '2026-12-07' }],
    approvedSkips: [{ client_id: 'a', week_start: '2026-11-30' }],
  }))
  assert.deepEqual(rows[0]!.rate, { sent: 2, of: 3 }) // 16 Nov, 23 Nov, 7 Dec (30 Nov skipped)
  assert.deepEqual(rows[1]!.rate, { sent: 1, of: 2 }) // joined 30 Nov: 30 Nov and 7 Dec
})

test('a pending skip shows as the next check-in state instead of due', () => {
  const rows = directoryRows(base([c('s')], { sent: [], skips: new Set(['s']) }))
  assert.deepEqual(rows[0]!.next, { kind: 'skip', week: '2026-12-07' })
  assert.equal(rows[0]!.status, 'attention')
})

test('filters, sorting and grouping', () => {
  const rows = directoryRows(base([
    c('amy', { name: 'Amy', goal: 'gain', daysLogged7: 1 }), c('bo', { name: 'Bo', daysLogged7: 6 }),
    c('cy', { name: 'Cy', goal: 'gain', daysLogged7: 3 }), c('dee', { name: 'Dee', archived: true }),
  ], { programmes: new Map([['bo', { id: 'p1', name: 'Upper lower', starts: '2026-11-02' }]]) }))
  assert.deepEqual(filterRows(rows, { q: '', view: 'all', goal: '', programme: '', sort: 'name', group: 'none' }).map((r) => r.name), ['Amy', 'Bo', 'Cy'])
  assert.deepEqual(filterRows(rows, { q: 'c', view: 'all', goal: '', programme: '', sort: 'name', group: 'none' }).map((r) => r.name), ['Cy'])
  assert.deepEqual(filterRows(rows, { q: '', view: 'all', goal: 'gain', programme: '', sort: 'name', group: 'none' }).map((r) => r.name), ['Amy', 'Cy'])
  assert.deepEqual(filterRows(rows, { q: '', view: 'all', goal: '', programme: 'none', sort: 'name', group: 'none' }).map((r) => r.name), ['Amy', 'Cy'])
  assert.deepEqual(filterRows(rows, { q: '', view: 'archived', goal: '', programme: '', sort: 'name', group: 'none' }).map((r) => r.name), ['Dee'])
  const active = rows.filter((r) => r.status !== 'archived')
  assert.deepEqual(sortRows(active, 'logged', 'none').map((r) => r.name), ['Amy', 'Cy', 'Bo'])
  assert.deepEqual(sortRows(active, 'name', 'programme').map((r) => r.name), ['Bo', 'Amy', 'Cy'])
  assert.deepEqual(counts(rows), { all: 3, review: 0, attention: 0, new: 0, ontrack: 3, archived: 1 })
})

test('saved views: counts and lists come from the same rule, old links still work', () => {
  const rows = directoryRows(base([c('w'), c('m'), c('n', { joined: '2026-12-15' }), c('o'), c('x', { archived: true })], {
    waiting: [{ checkin_id: 'k', client_id: 'w', submitted_at: '2026-12-18T09:00:00Z' }],
    sent: [{ client_id: 'w', week_start: '2026-12-07' }, { client_id: 'o', week_start: '2026-12-07' }],
    programmes: new Map([['o', { id: 'p1', name: 'Upper lower', starts: '2026-11-02' }]]),
  }))
  const vc = viewCounts(rows)
  for (const k of ['all', 'feedback', 'due', 'needsyou', 'attention', 'new', 'ontrack', 'noprog', 'nointake', 'archived'] as const) {
    assert.equal(filterRows(rows, { q: '', view: k, goal: '', programme: '', sort: 'name', group: 'none' }).length, vc[k], k)
  }
  assert.deepEqual([vc.all, vc.feedback, vc.due, vc.needsyou, vc.noprog, vc.archived], [4, 1, 1, 2, 3, 1])
  assert.equal(pickView(undefined, 'review'), 'feedback')
  assert.equal(pickView('due'), 'due')
  assert.equal(pickView('nonsense'), 'all')
  assert.equal(pickView(undefined, undefined, '1'), 'archived')
})

test('previous and next stay inside the filtered list', () => {
  const list = ['a', 'b', 'c'].map((id) => ({ id }))
  assert.deepEqual(neighbours(list, 'a'), { prev: null, next: 'b', at: 0 })
  assert.deepEqual(neighbours(list, 'c'), { prev: 'b', next: null, at: 2 })
  assert.deepEqual(neighbours(list, 'zz'), { prev: null, next: null, at: -1 })
})

test('next check-in follows the client’s own check-in day', () => {
  // Saturday 19 December: Sunday clients are due tomorrow, Friday clients were due yesterday.
  const rows = directoryRows(base([c('fri', { checkinDay: 5 }), c('sun', { checkinDay: 7 }), c('sat', { checkinDay: 6 })], { sent: [{ client_id: 'sun', week_start: '2026-12-07' }] }))
  assert.deepEqual(rows.map((r) => r.next), [{ kind: 'due', week: '2026-12-07' }, { kind: 'upcoming', week: '2026-12-14', due: '2026-12-20' }, { kind: 'due', week: '2026-12-07' }])
  // The same Friday client two days earlier: not due, not flagged, and not marked down yet.
  const [thu] = directoryRows(base([c('fri', { checkinDay: 5 })], { today: '2026-12-17', sent: [] }))
  assert.deepEqual([thu!.next, thu!.status, thu!.rate.of], [{ kind: 'upcoming', week: '2026-12-07', due: '2026-12-18' }, 'ontrack', 3])
})
