// Today's attention queue: which clients need the coach next, and why. Pure, so the ranking is testable.
// Every reason comes from a record the coach can already see; nothing is predicted or scored by a model.
import { addDays } from '../domain/dates.ts'
import { OVERDUE_DAYS, hoursSince } from './queue.ts'
import { DEFAULT_DAY, dueDate } from './checkin-day.ts'

export type ReasonKind = 'overdue' | 'waiting' | 'draft' | 'skip' | 'actions' | 'missed' | 'quiet' | 'intake'
export type Reason = { kind: ReasonKind; text: string; tone: 'rose' | 'blue' | 'violet' | 'amber' | 'mut' }
export type AttentionClient = { id: string; name: string; joined: string; daysLogged7: number; lastEntry: string | null; checkinDay?: number }
export type AttentionRow = { client: AttentionClient; reasons: Reason[]; score: number; checkinId: string | null; waited: number | null }

const WEIGHT: Record<ReasonKind, number> = { overdue: 100, waiting: 60, draft: 55, skip: 50, actions: 30, missed: 25, quiet: 20, intake: 10 }
const day = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export function attentionQueue(i: {
  now: Date
  today: string
  lastWeek: string // Monday of the most recent full week
  clients: AttentionClient[]
  waiting: { checkin_id: string; client_id: string; submitted_at: string }[]
  drafts: Set<string> // check-in ids with a saved draft
  skips: Set<string> // clients with a pending skip request
  overdueActions: Map<string, number>
  coveredLastWeek: Set<string> // clients who sent last week's check-in or had a skip approved
  intakeDone: Set<string>
}): AttentionRow[] {
  const out: AttentionRow[] = []
  for (const c of i.clients) {
    const reasons: Reason[] = []
    let checkinId: string | null = null
    let waited: number | null = null // hours since the oldest unanswered check-in was sent
    const mine = i.waiting.filter((w) => w.client_id === c.id).sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))
    if (mine.length) {
      const w = mine[0]!
      checkinId = w.checkin_id
      const h = hoursSince(w.submitted_at, i.now)
      waited = h
      if (i.drafts.has(w.checkin_id)) reasons.push({ kind: 'draft', text: 'Reply drafted, not sent', tone: 'violet' })
      else if (h >= OVERDUE_DAYS * 24) reasons.push({ kind: 'overdue', text: `Check-in waiting ${Math.floor(h / 24)} days`, tone: 'rose' })
      else reasons.push({ kind: 'waiting', text: `Check-in waiting ${Math.max(1, Math.round(h))} h`, tone: 'blue' })
    }
    if (i.skips.has(c.id)) reasons.push({ kind: 'skip', text: 'Asked to skip a week', tone: 'amber' })
    const late = i.overdueActions.get(c.id) ?? 0
    if (late) reasons.push({ kind: 'actions', text: `${late} overdue action${late === 1 ? '' : 's'}`, tone: 'amber' })
    // Only clients who were with the coach for all of last week can have missed its check-in,
    // and only once their check-in day has come.
    if (c.joined <= i.lastWeek && dueDate(i.lastWeek, c.checkinDay ?? DEFAULT_DAY) <= i.today && !i.coveredLastWeek.has(c.id) && !mine.length && !i.skips.has(c.id)) reasons.push({ kind: 'missed', text: 'No check-in last week', tone: 'amber' })
    // A week of silence matters only once the client has had a week to log.
    if (c.daysLogged7 === 0 && c.joined <= addDays(i.today, -7)) reasons.push({ kind: 'quiet', text: c.lastEntry ? `Nothing logged since ${day(c.lastEntry)}` : 'Hasn\u2019t logged anything yet', tone: 'mut' })
    if (!i.intakeDone.has(c.id)) reasons.push({ kind: 'intake', text: 'No starting answers', tone: 'mut' })
    if (!reasons.length) continue
    out.push({ client: c, reasons, checkinId, waited, score: reasons.reduce((s, r) => s + WEIGHT[r.kind], 0) })
  }
  // Overdue check-ins always come first, however many other reasons someone else has.
  const late = (r: AttentionRow) => (r.reasons.some((x) => x.kind === 'overdue') ? 1 : 0)
  return out.sort((a, b) => late(b) - late(a) || b.score - a.score || (b.waited ?? 0) - (a.waited ?? 0) || a.client.name.localeCompare(b.client.name))
}
