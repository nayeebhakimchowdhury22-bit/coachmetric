// Check-in queue views (CM07). Pure functions over rows the page loads, so they are easy to test.

export type QueueCheckin = {
  id: string; client_id: string; name: string; week_start: string; submitted_at: string
  reviewed_at: string | null; acknowledged_at: string | null; draft_at: string | null
  actions_total: number; actions_done: number
}
export type SkipRow = { id: string; client_id: string; name: string; week_start: string; reason: string; status: string; requested_at: string }
export type View = 'waiting' | 'drafts' | 'reviewed' | 'missing' | 'skips'
export const VIEWS: { key: View; label: string }[] = [
  { key: 'waiting', label: 'To review' },
  { key: 'drafts', label: 'Drafts' },
  { key: 'missing', label: 'Not in yet' },
  { key: 'skips', label: 'Skip requests' },
  { key: 'reviewed', label: 'Replied' },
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

// Active clients with no check-in for the week, and no approved skip. A pending skip is shown beside them.
export function missingFor(week: string, clients: { id: string; name: string }[], rows: { client_id: string; week_start: string }[], skips: SkipRow[]) {
  const sent = new Set(rows.filter((r) => r.week_start === week).map((r) => r.client_id))
  const skip = new Map(skips.filter((s) => s.week_start === week && (s.status === 'approved' || s.status === 'pending')).map((s) => [s.client_id, s.status]))
  return clients
    .filter((c) => !sent.has(c.id) && skip.get(c.id) !== 'approved')
    .map((c) => ({ ...c, skipPending: skip.get(c.id) === 'pending' }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
