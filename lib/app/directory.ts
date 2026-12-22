// Client directory (redesign phase 3). Pure functions over rows the page loads, so filters, sorting,
// grouping and the status rules are testable. Every status comes from records the coach can already
// see, using the same rules as Today's attention queue, so the two pages never disagree.
import { addDays } from '../domain/dates.ts'
import { attentionQueue, type Reason } from './attention.ts'
import { DEFAULT_DAY, checkinState, dueDate } from './checkin-day.ts'

export type DirStatus = 'review' | 'attention' | 'new' | 'ontrack' | 'archived'
export const STATUSES: { k: DirStatus; label: string; tone: string; define: string }[] = [
  { k: 'review', label: 'Awaiting feedback', tone: 'pending', define: 'A check-in is waiting for your reply, or your reply is drafted but not sent.' },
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
  lastWeek: string // Monday of the most recent full week
  clients: { id: string; name: string; archived: boolean; joined: string; goal: string /* current phase aim, or 'none' */; lastEntry: string | null; lastWorkout: string | null
    daysLogged7: number; lastCheckinWeek: string | null; checkinDay?: number /* 1 = Monday */ }[]
  programmes: Map<string, { id: string; name: string; starts: string }> // client id -> open assignment
  waiting: { checkin_id: string; client_id: string; submitted_at: string }[]
  drafts: Set<string>
  skips: Set<string> // pending skip requests
  overdueActions: Map<string, number>
  sent: { client_id: string; week_start: string }[] // check-ins in the last 4 full weeks and this one
  approvedSkips: { client_id: string; week_start: string }[] // approved skips in the last 4 full weeks and this one
  intakeDone: Set<string>
}

export type DirRow = {
  id: string; name: string; status: DirStatus; reasons: Reason[]; goal: string; goalLabel: string
  programme: { id: string; name: string; starts: string } | null
  joined: string; lastLogged: string | null; daysLogged7: number; lastCheckinWeek: string | null
  checkinId: string | null // the oldest check-in waiting for a reply
  rate: { sent: number; of: number } // check-ins sent over the full weeks (up to 4) the client was with the coach; approved skips are left out
  next: { kind: 'due'; week: string } | { kind: 'skip'; week: string } | { kind: 'upcoming'; week: string; due: string } | null
  checkinDay: number // 1 = Monday
  intake: boolean
}

const ATTENTION = new Set(['skip', 'actions', 'missed', 'quiet'])
const REVIEW = new Set(['waiting', 'overdue', 'draft'])

export function directoryRows(i: DirInput): DirRow[] {
  const active = i.clients.filter((c) => !c.archived)
  const covered = new Set([...i.sent, ...i.approvedSkips].filter((r) => r.week_start === i.lastWeek).map((r) => r.client_id))
  const queue = attentionQueue({
    now: i.now, today: i.today, lastWeek: i.lastWeek,
    clients: active.map((c) => ({ id: c.id, name: c.name, joined: c.joined, daysLogged7: c.daysLogged7, lastEntry: c.lastEntry, checkinDay: c.checkinDay })),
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
    const day = c.checkinDay ?? DEFAULT_DAY
    const isSent = (w: string) => sentSet.has(`${c.id}|${w}`), isSkipped = (w: string) => skipSet.has(`${c.id}|${w}`)
    // A week counts once its check-in is due (or already in), so nobody loses a point before their day.
    const mine = weeks.filter((w) => c.joined <= w && !isSkipped(w) && (dueDate(w, day) <= i.today || isSent(w)))
    const ck = checkinState(i.today, day, c.joined, (w) => isSent(w) || isSkipped(w))
    const rate = { sent: mine.filter(isSent).length, of: mine.length }
    const last = [c.lastEntry, c.lastWorkout].filter(Boolean).sort().pop() ?? null
    const next: DirRow['next'] = c.archived ? null
      : ck.due ? { kind: i.skips.has(c.id) ? 'skip' : 'due', week: ck.week }
      : { kind: 'upcoming', week: ck.week, due: ck.on }
    return {
      id: c.id, name: c.name, status, reasons, goal: c.goal, goalLabel: GOALS[c.goal] ?? GOALS.none!, programme: i.programmes.get(c.id) ?? null,
      joined: c.joined, lastLogged: last, daysLogged7: c.daysLogged7, lastCheckinWeek: c.lastCheckinWeek, checkinId: q?.checkinId ?? null,
      rate, next, checkinDay: day, intake: i.intakeDone.has(c.id),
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
export const RANK: Record<DirStatus, number> = { review: 0, attention: 1, new: 2, ontrack: 3, archived: 4 }
const byName = (a: DirRow, b: DirRow) => a.name.localeCompare(b.name, 'en-GB') || a.id.localeCompare(b.id)

// Saved views (Attio-style): each is a rule over the same rows, so a view's count and its list always
// agree, and Today links straight to them. Only views the data supports: programmes have no planned end
// date, so there is no "Programme ending" view.
export type ViewKey = 'all' | 'feedback' | 'due' | 'needsyou' | 'attention' | 'new' | 'ontrack' | 'noprog' | 'nointake' | 'archived'
export const VIEWS: { k: ViewKey; label: string; define: string; match: (r: DirRow) => boolean; main?: boolean }[] = [
  { k: 'all', label: 'All clients', define: 'Every active client.', match: (r) => r.status !== 'archived', main: true },
  { k: 'feedback', label: 'Awaiting feedback', define: STATUSES[0]!.define, match: (r) => r.status === 'review', main: true },
  { k: 'due', label: 'Check-ins due', define: 'Their check-in day has come and the check-in hasn’t arrived (a pending skip request counts as due until you decide).', match: (r) => r.status !== 'archived' && (r.next?.kind === 'due' || r.next?.kind === 'skip'), main: true },
  { k: 'needsyou', label: 'Needs you', define: 'Awaiting feedback or needing attention: the same clients as Today’s list.', match: (r) => r.status === 'review' || r.status === 'attention' },
  { k: 'attention', label: 'Needs attention', define: STATUSES[1]!.define, match: (r) => r.status === 'attention', main: true },
  { k: 'new', label: 'New', define: STATUSES[2]!.define, match: (r) => r.status === 'new', main: true },
  { k: 'ontrack', label: 'On track', define: STATUSES[3]!.define, match: (r) => r.status === 'ontrack', main: true },
  { k: 'noprog', label: 'No programme', define: 'Active clients with no training programme assigned.', match: (r) => r.status !== 'archived' && !r.programme, main: true },
  { k: 'nointake', label: 'Starting answers missing', define: 'Active clients who haven’t filled in the starting questions yet.', match: (r) => r.status !== 'archived' && !r.intake },
  { k: 'archived', label: 'Archived', define: STATUSES[4]!.define, match: (r) => r.status === 'archived', main: true },
]
export const viewOf = (k: ViewKey) => VIEWS.find((v) => v.k === k)!
// Older links used ?status=; they map onto the matching view.
export function pickView(view?: string, status?: string, archived?: string): ViewKey {
  if (archived === '1') return 'archived'
  if (VIEWS.some((v) => v.k === view)) return view as ViewKey
  const old: Record<string, ViewKey> = { review: 'feedback', attention: 'attention', new: 'new', ontrack: 'ontrack', archived: 'archived' }
  return old[status ?? ''] ?? 'all'
}
export function viewCounts(rows: DirRow[]): Record<ViewKey, number> {
  const out = Object.fromEntries(VIEWS.map((v) => [v.k, 0])) as Record<ViewKey, number>
  for (const r of rows) for (const v of VIEWS) if (v.match(r)) out[v.k]++
  return out
}

export type Filters = { q: string; view: ViewKey; goal: string; programme: string; sort: Sort; group: Group }

// The 'all' view means every active client; archived clients show only in their own view.
export function filterRows(rows: DirRow[], f: Filters): DirRow[] {
  const t = f.q.trim().toLocaleLowerCase('en-GB')
  const inView = viewOf(f.view).match
  return rows.filter((r) => inView(r)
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

// The rows either side of one row in the list as filtered and sorted, for previous / next in the preview.
export function neighbours<T extends { id: string }>(list: T[], id: string): { prev: string | null; next: string | null; at: number } {
  const at = list.findIndex((r) => r.id === id)
  if (at < 0) return { prev: null, next: null, at }
  return { prev: list[at - 1]?.id ?? null, next: list[at + 1]?.id ?? null, at }
}
