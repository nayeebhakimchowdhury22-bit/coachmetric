// Client directory (redesign phase 3). Pure functions over rows the page loads, so filters, sorting,
// grouping and the status rules are testable. Every status comes from records the coach can already
// see, using the same rules as Today's attention queue, so the two pages never disagree.
import { addDays } from '../domain/dates.ts'
import { attentionQueue, type Reason } from './attention.ts'

export type DirStatus = 'review' | 'attention' | 'new' | 'ontrack' | 'archived'
export const STATUSES: { k: DirStatus; label: string; tone: string; define: string }[] = [
  { k: 'review', label: 'Needs review', tone: 'pending', define: 'A check-in is waiting for your reply, or your reply is drafted but not sent.' },
  { k: 'attention', label: 'Needs attention', tone: 'attn', define: 'Missed last week’s check-in, asked to skip a week, has overdue actions, or logged nothing for 7 days.' },
  { k: 'new', label: 'New', tone: 'draft', define: 'Joined since the start of last week, so has no full week with you yet.' },
  { k: 'ontrack', label: 'On track', tone: 'reviewed', define: 'Nothing waiting and nothing flagged.' },
  { k: 'archived', label: 'Archived', tone: 'muted', define: 'Archived clients can read their history but can’t add to it.' },
]
export const statusOf = (k: DirStatus) => STATUSES.find((s) => s.k === k)!

// A client's goal is the aim of their current phase, which the coach sets. (The profile's own goal
// column is never filled in by the app, so it isn't shown.)
export const GOALS: Record<string, string> = { lose: 'Losing weight', gain: 'Gaining weight', maintain: 'Maintaining weight', none: 'No phase set' }

export type DirInput = {
  now: Date
  today: string
  thisWeek: string // Monday of the current week
  lastWeek: string // Monday of the most recent full week
  clients: { id: string; name: string; archived: boolean; joined: string; goal: string /* current phase aim, or 'none' */; lastEntry: string | null; lastWorkout: string | null
    daysLogged7: number; lastCheckinWeek: string | null }[]
  programmes: Map<string, { id: string; name: string; starts: string }> // client id -> open assignment
  waiting: { checkin_id: string; client_id: string; submitted_at: string }[]
  drafts: Set<string>
  skips: Set<string> // pending skip requests
  overdueActions: Map<string, number>
  sent: { client_id: string; week_start: string }[] // check-ins in the last 4 full weeks
  approvedSkips: { client_id: string; week_start: string }[] // approved skips in the last 4 full weeks
  intakeDone: Set<string>
}

export type DirRow = {
  id: string; name: string; status: DirStatus; reasons: Reason[]; goal: string; goalLabel: string
  programme: { id: string; name: string; starts: string } | null
  joined: string; lastLogged: string | null; daysLogged7: number; lastCheckinWeek: string | null
  checkinId: string | null // the oldest check-in waiting for a reply
  rate: { sent: number; of: number } // check-ins sent over the full weeks (up to 4) the client was with the coach; approved skips are left out
  next: { kind: 'due'; week: string } | { kind: 'skip'; week: string } | { kind: 'upcoming'; week: string; due: string } | null
  intake: boolean
}

const ATTENTION = new Set(['skip', 'actions', 'missed', 'quiet'])
const REVIEW = new Set(['waiting', 'overdue', 'draft'])

export function directoryRows(i: DirInput): DirRow[] {
  const active = i.clients.filter((c) => !c.archived)
  const covered = new Set([...i.sent, ...i.approvedSkips].filter((r) => r.week_start === i.lastWeek).map((r) => r.client_id))
  const queue = attentionQueue({
    now: i.now, today: i.today, lastWeek: i.lastWeek,
    clients: active.map((c) => ({ id: c.id, name: c.name, joined: c.joined, daysLogged7: c.daysLogged7, lastEntry: c.lastEntry })),
    waiting: i.waiting, drafts: i.drafts, skips: i.skips, overdueActions: i.overdueActions, coveredLastWeek: covered, intakeDone: i.intakeDone,
  })
  const byId = new Map(queue.map((q) => [q.client.id, q]))
  const weeks = [0, 1, 2, 3].map((k) => addDays(i.lastWeek, -7 * k))
  const sentSet = new Set(i.sent.map((r) => `${r.client_id}|${r.week_start}`))
  const skipSet = new Set(i.approvedSkips.map((r) => `${r.client_id}|${r.week_start}`))

  return i.clients.map((c) => {
    const q = c.archived ? undefined : byId.get(c.id)
    const reasons = q?.reasons ?? []
    const status: DirStatus = c.archived ? 'archived'
      : reasons.some((r) => REVIEW.has(r.kind)) ? 'review'
      : reasons.some((r) => ATTENTION.has(r.kind)) ? 'attention'
      : c.joined > i.lastWeek ? 'new' : 'ontrack'
    const mine = weeks.filter((w) => c.joined <= w && !skipSet.has(`${c.id}|${w}`))
    const rate = { sent: mine.filter((w) => sentSet.has(`${c.id}|${w}`)).length, of: mine.length }
    const last = [c.lastEntry, c.lastWorkout].filter(Boolean).sort().pop() ?? null
    const next: DirRow['next'] = c.archived ? null
      : c.joined <= i.lastWeek && !covered.has(c.id) ? (i.skips.has(c.id) ? { kind: 'skip', week: i.lastWeek } : { kind: 'due', week: i.lastWeek })
      : { kind: 'upcoming', week: i.thisWeek, due: addDays(i.thisWeek, 7) }
    return {
      id: c.id, name: c.name, status, reasons, goal: c.goal, goalLabel: GOALS[c.goal] ?? GOALS.none!, programme: i.programmes.get(c.id) ?? null,
      joined: c.joined, lastLogged: last, daysLogged7: c.daysLogged7, lastCheckinWeek: c.lastCheckinWeek, checkinId: q?.checkinId ?? null,
      rate, next, intake: i.intakeDone.has(c.id),
    }
  })
}

export type Sort = 'name' | 'priority' | 'logged' | 'quiet' | 'newest'
export const SORTS: { k: Sort; label: string }[] = [
  { k: 'name', label: 'Name, A to Z' },
  { k: 'priority', label: 'Needs you first' },
  { k: 'logged', label: 'Least logged this week' },
  { k: 'quiet', label: 'Longest since last log' },
  { k: 'newest', label: 'Newest clients' },
]
export type Group = 'none' | 'status' | 'goal' | 'programme'
export const GROUPS: { k: Group; label: string }[] = [
  { k: 'none', label: 'No grouping' }, { k: 'status', label: 'Group by status' }, { k: 'goal', label: 'Group by goal' }, { k: 'programme', label: 'Group by programme' },
]
const RANK: Record<DirStatus, number> = { review: 0, attention: 1, new: 2, ontrack: 3, archived: 4 }
const byName = (a: DirRow, b: DirRow) => a.name.localeCompare(b.name, 'en-GB') || a.id.localeCompare(b.id)

export type Filters = { q: string; status: DirStatus | 'all'; goal: string; programme: string; sort: Sort; group: Group }

// Status 'all' means every active client; archived clients show only on their own tab.
export function filterRows(rows: DirRow[], f: Filters): DirRow[] {
  const t = f.q.trim().toLocaleLowerCase('en-GB')
  return rows.filter((r) => (f.status === 'all' ? r.status !== 'archived' : r.status === f.status)
    && (!t || r.name.toLocaleLowerCase('en-GB').includes(t))
    && (!f.goal || r.goal === f.goal)
    && (!f.programme || (f.programme === 'none' ? !r.programme : r.programme?.id === f.programme)))
}

export function groupKey(r: DirRow, g: Group): { key: string; label: string } {
  if (g === 'status') return { key: String(RANK[r.status]), label: statusOf(r.status).label }
  if (g === 'goal') return { key: r.goalLabel, label: r.goalLabel }
  if (g === 'programme') return r.programme ? { key: '0' + r.programme.name.toLocaleLowerCase('en-GB'), label: r.programme.name } : { key: '1', label: 'No programme' }
  return { key: '', label: '' }
}

export function sortRows(rows: DirRow[], sort: Sort, group: Group): DirRow[] {
  const cmp = (a: DirRow, b: DirRow): number => {
    switch (sort) {
      case 'priority': return RANK[a.status] - RANK[b.status] || b.reasons.length - a.reasons.length || byName(a, b)
      case 'logged': return a.daysLogged7 - b.daysLogged7 || byName(a, b)
      case 'quiet': return (a.lastLogged ?? '').localeCompare(b.lastLogged ?? '') || byName(a, b)
      case 'newest': return b.joined.localeCompare(a.joined) || byName(a, b)
      default: return byName(a, b)
    }
  }
  return [...rows].sort((a, b) => {
    if (group !== 'none') {
      const ga = groupKey(a, group).key, gb = groupKey(b, group).key
      if (ga !== gb) return ga.localeCompare(gb)
    }
    return cmp(a, b)
  })
}

export function counts(rows: DirRow[]): Record<DirStatus | 'all', number> {
  const out = { all: 0, review: 0, attention: 0, new: 0, ontrack: 0, archived: 0 }
  for (const r of rows) { out[r.status]++; if (r.status !== 'archived') out.all++ }
  return out
}
