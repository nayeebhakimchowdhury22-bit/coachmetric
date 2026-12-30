// Check-in queue views (CM07). Pure functions over rows the page loads, so they are easy to test.
import { addDays } from '../domain/dates.ts'
import { DEFAULT_DAY, dueDate, joinedBy, openWeek } from './checkin-day.ts'

export type QueueCheckin = {
  id: string; client_id: string; name: string; week_start: string; submitted_at: string
  reviewed_at: string | null; acknowledged_at: string | null; draft_at: string | null
  actions_total: number; actions_done: number
}
export type SkipRow = { id: string; client_id: string; name: string; week_start: string; reason: string; status: string; requested_at: string }
export type View = 'all' | 'waiting' | 'overdue' | 'drafts' | 'reviewed' | 'missing' | 'days' | 'skips'
// Overdue rows are flagged and sorted first inside To review, so Overdue is no longer a tab of its own
// (?view=overdue still works for old links).
export const VIEWS: { key: View; label: string; tab?: false }[] = [
  { key: 'waiting', label: 'To review' },
  { key: 'days', label: 'By day' },
  { key: 'overdue', label: 'Overdue', tab: false },
  { key: 'drafts', label: 'Drafts' },
  { key: 'reviewed', label: 'Replied' },
  { key: 'all', label: 'All' },
  { key: 'missing', label: 'Not in yet' },
  { key: 'skips', label: 'Skip requests' },
]
export const REASONS: Record<string, string> = { travel: 'Travelling', illness: 'Unwell', holiday: 'On holiday', busy: 'A busy week', other: 'Something else' }

// A check-in waiting more than this many days is flagged as overdue for a reply.
export const OVERDUE_DAYS = 2

export const hoursSince = (iso: string, now: Date) => Math.max(0, (now.getTime() - new Date(iso).getTime()) / 3600000)

export function splitQueue(rows: QueueCheckin[]) {
  const waiting = rows.filter((r) => !r.reviewed_at && !r.draft_at).sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))
  const drafts = rows.filter((r) => !r.reviewed_at && r.draft_at).sort((a, b) => (b.draft_at ?? '').localeCompare(a.draft_at ?? ''))
  const reviewed = rows.filter((r) => r.reviewed_at).sort((a, b) => (b.reviewed_at ?? '').localeCompare(a.reviewed_at ?? ''))
  return { waiting, drafts, reviewed }
}

// Active clients whose check-in day has come and who have sent nothing for that week, with no approved skip.
// Clients who joined after that week ended had nothing to send, unless they asked to skip it. A pending skip is shown beside them. Longest overdue first.
export function missingFor(today: string, clients: { id: string; name: string; day?: number; joined?: string }[], rows: { client_id: string; week_start: string }[], skips: SkipRow[]) {
  const sent = new Set(rows.map((r) => `${r.client_id}|${r.week_start}`))
  const skip = new Map(skips.filter((s) => s.status === 'approved' || s.status === 'pending').map((s) => [`${s.client_id}|${s.week_start}`, s.status]))
  return clients
    .map((c) => {
      const day = c.day ?? DEFAULT_DAY, week = openWeek(today, day), key = `${c.id}|${week}`
      return { id: c.id, name: c.name, joined: c.joined ?? '', week, due: dueDate(week, day), key, skipPending: skip.get(key) === 'pending' }
    })
    .filter((c) => c.due <= today && (joinedBy(c.joined, c.week) || c.skipPending) && !sent.has(c.key) && skip.get(c.key) !== 'approved')
    .sort((a, b) => a.due.localeCompare(b.due) || a.name.localeCompare(b.name))
}

// Redesign: one status per check-in, so the table can show a badge. A sent reply wins over a draft,
// and a draft wins over waiting time. Overdue means waiting for a first reply for OVERDUE_DAYS or more.
export type Status = 'pending' | 'overdue' | 'draft' | 'reviewed'
export const STATUS_LABEL: Record<Status, string> = { pending: 'Pending', overdue: 'Overdue', draft: 'Draft', reviewed: 'Reviewed' }
export function statusOf(r: QueueCheckin, now: Date): Status {
  if (r.reviewed_at) return 'reviewed'
  if (r.draft_at) return 'draft'
  return hoursSince(r.submitted_at, now) >= OVERDUE_DAYS * 24 ? 'overdue' : 'pending'
}

// Date ranges count whole weeks of check-ins back from the week that has just ended.
export const RANGES = [
  { key: '1', weeks: 1, label: "Last week's check-ins" },
  { key: '4', weeks: 4, label: 'Last 4 weeks' },
  { key: '8', weeks: 8, label: 'Last 8 weeks' },
  { key: '12', weeks: 12, label: 'Last 12 weeks' },
] as const
export type RangeKey = (typeof RANGES)[number]['key']
export const DEFAULT_RANGE: RangeKey = '8'
export const pickRange = (k: string | undefined) => RANGES.find((r) => r.key === k) ?? RANGES.find((r) => r.key === DEFAULT_RANGE)!

// Case-insensitive name search; blank matches everyone.
export const nameMatches = (name: string, q: string) => {
  const t = q.trim().toLocaleLowerCase('en-GB')
  return !t || name.toLocaleLowerCase('en-GB').includes(t)
}

// Typical time from a client sending a check-in to the coach replying, as a median in hours.
// Null when nothing has been replied to, so the page never shows a made-up number.
export function medianReplyHours(rows: QueueCheckin[]): number | null {
  const h = rows.filter((r) => r.reviewed_at).map((r) => hoursSince(r.submitted_at, new Date(r.reviewed_at!))).sort((a, b) => a - b)
  if (!h.length) return null
  const m = Math.floor(h.length / 2)
  return h.length % 2 ? h[m]! : (h[m - 1]! + h[m]!) / 2
}

// "To review" is every check-in still without a sent reply, drafts included, so it matches the sidebar badge,
// Today and the review pager. Rows for one tab, in a stable order: the oldest wait first for work still to do, newest first otherwise.
export function viewRows(rows: QueueCheckin[], view: View, now: Date, order: 'oldest' | 'newest' | null = null) {
  const pick = rows.filter((r) => {
    const s = statusOf(r, now)
    return view === 'all' ? true : view === 'waiting' ? s !== 'reviewed' : view === 'overdue' ? s === 'overdue'
      : view === 'drafts' ? s === 'draft' : view === 'reviewed' ? s === 'reviewed' : false
  })
  const dir = order ?? (view === 'waiting' || view === 'overdue' ? 'oldest' : 'newest')
  return pick.sort((a, b) => (dir === 'oldest' ? 1 : -1) * a.submitted_at.localeCompare(b.submitted_at) || a.id.localeCompare(b.id))
}

export const waitText = (h: number) => (h < 1 ? 'under an hour' : h < 48 ? `${Math.floor(h)} h` : `${Math.floor(h / 24)} days`)
