// CM17 noticeboard. Pure, so node --test can run it. The database decides who sees what; this decides
// how items are ordered, labelled and summed up on the page.
import type { IconName } from '../../components/Icon.tsx'

export type BoardKind = 'post' | 'guide' | 'event' | 'poll'
export type BoardStatus = 'draft' | 'published' | 'archived'
export type BoardItem = {
  id: string; kind: BoardKind; title: string; body: string; link_url: string | null
  starts_at: string | null; ends_at: string | null; time_zone: string | null; place: string | null
  audience: 'everyone' | 'selected'; status: BoardStatus; pinned: boolean; published_at: string | null; updated_at: string
}
export type PollOption = { id: string; item_id: string; position: number; label: string }
export type Count = { item_id: string; answer: string; n: number }

export const KINDS: Record<BoardKind, { label: string; plural: string; icon: IconName; hint: string }> = {
  post: { label: 'Update', plural: 'Updates', icon: 'megaphone', hint: 'News and reminders' },
  guide: { label: 'Guide', plural: 'Guides', icon: 'book', hint: 'How-tos to keep, with an optional video link' },
  event: { label: 'Event', plural: 'Events', icon: 'calendar', hint: 'A date, a time and a place or link; clients say if they can come' },
  poll: { label: 'Poll', plural: 'Polls', icon: 'poll', hint: 'One question, 2 to 6 options, one vote each' },
}
// The editor's fields. Event times are wall-clock values (YYYY-MM-DDTHH:MM) in the event's time zone.
export type BoardDraft = {
  kind: BoardKind; title: string; body: string; link: string; starts: string; ends: string; tz: string; place: string
  audience: 'everyone' | 'selected'; recipients: string[]; options: string[]; pinned: boolean
}
export type EditorInitial = BoardDraft & { id: string | null; status: BoardStatus | null; locked: boolean }
export const blankItem = (kind: BoardKind, tz: string): EditorInitial => ({
  id: null, status: null, locked: false, kind, title: '', body: '', link: '', starts: '', ends: '', tz, place: '',
  audience: 'everyone', recipients: [], options: kind === 'poll' ? ['', ''] : [], pinned: false,
})

export const KIND_ORDER: BoardKind[] = ['post', 'guide', 'event', 'poll']
export const isKind = (k: unknown): k is BoardKind => typeof k === 'string' && k in KINDS

// Pinned first, then newest published first (drafts by last change).
export function sortFeed<T extends Pick<BoardItem, 'id' | 'pinned' | 'published_at' | 'updated_at'>>(rows: T[]): T[] {
  const at = (r: T) => r.published_at ?? r.updated_at
  return [...rows].sort((a, b) => Number(b.pinned) - Number(a.pinned) || at(b).localeCompare(at(a)) || a.id.localeCompare(b.id))
}

// What a client who joined today would see: published items for Everyone. Items for chosen clients are left out.
export const newClientView = <T extends Pick<BoardItem, 'status' | 'audience'>>(rows: T[]) =>
  rows.filter((r) => r.status === 'published' && r.audience === 'everyone')

// An event's date and time, in the event's own time zone, with the zone's short name.
export function eventWhen(item: Pick<BoardItem, 'starts_at' | 'ends_at' | 'time_zone'>): string {
  if (!item.starts_at) return ''
  const tz = item.time_zone ?? 'UTC'
  const day = (d: Date) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: tz })
    .formatToParts(d).filter((p) => p.type !== 'literal').map((p) => p.value).join(' ')
  // Newer browsers write winter time in London as "GMT+0" where the server writes "GMT"; both must match.
  const time = (d: Date, zone = false) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz, ...(zone ? { timeZoneName: 'short' } : {}) }).format(d).replace(/GMT\+0$/, 'GMT')
  const s = new Date(item.starts_at)
  if (!item.ends_at) return `${day(s)}, ${time(s, true)}`
  const e = new Date(item.ends_at)
  return day(s) === day(e) ? `${day(s)}, ${time(s)} to ${time(e, true)}` : `${day(s)}, ${time(s)} to ${day(e)}, ${time(e, true)}`
}

// The parts of a calendar date in a time zone, for the date badge on event cards.
export function eventBadge(starts: string, tz: string) {
  const d = new Date(starts)
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: tz }).format(d)
  return { month: f({ month: 'short' }), day: f({ day: 'numeric' }) }
}

// A stored instant as the wall-clock value a datetime-local input wants, in the given zone.
export function toLocalInput(iso: string | null, tz: string | null): string {
  if (!iso || !tz) return ''
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map((p) => [p.type, p.value]))
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
}

export const isPast = (item: Pick<BoardItem, 'starts_at' | 'ends_at'>, now = new Date()) =>
  !!item.starts_at && new Date(item.ends_at ?? item.starts_at).getTime() < now.getTime()
export const answersOpen = (item: Pick<BoardItem, 'starts_at'>, now = new Date()) =>
  !!item.starts_at && now.getTime() < new Date(item.starts_at).getTime()

// The host name of a link, shown next to it so people can see where it goes.
export function linkHost(url: string | null): string {
  if (!url) return ''
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}

export function countsFor(counts: Count[], item: string): Map<string, number> {
  return new Map(counts.filter((c) => c.item_id === item).map((c) => [c.answer, Number(c.n)]))
}

// One line about the answers so far, without names.
export function answerSummary(kind: BoardKind, counts: Map<string, number>): string {
  if (kind === 'event') {
    const going = counts.get('going') ?? 0, not = counts.get('not_going') ?? 0
    if (!going && !not) return 'No answers yet'
    return `${going} going${not ? ` · ${not} can't make it` : ''}`
  }
  if (kind === 'poll') {
    const n = [...counts.values()].reduce((a, b) => a + b, 0)
    return n ? `${n} ${n === 1 ? 'vote' : 'votes'}` : 'No votes yet'
  }
  return ''
}

// Poll results as whole percentages that add up to 100 (largest remainder), in option order.
export function pollShares(options: Pick<PollOption, 'id'>[], counts: Map<string, number>): { id: string; n: number; pct: number }[] {
  const total = options.reduce((a, o) => a + (counts.get(o.id) ?? 0), 0)
  if (!total) return options.map((o) => ({ id: o.id, n: 0, pct: 0 }))
  const raw = options.map((o, i) => { const n = counts.get(o.id) ?? 0; const exact = (n * 100) / total; return { i, id: o.id, n, pct: Math.floor(exact), rem: exact - Math.floor(exact) } })
  let left = 100 - raw.reduce((a, r) => a + r.pct, 0)
  for (const r of [...raw].sort((a, b) => b.rem - a.rem || a.i - b.i)) { if (left <= 0) break; if (r.rem > 0) { r.pct++; left-- } }
  return raw.map(({ id, n, pct }) => ({ id, n, pct }))
}

// The audience in a few words.
export const audienceText = (audience: BoardItem['audience'], chosen: number) =>
  audience === 'everyone' ? 'Everyone' : `${chosen} ${chosen === 1 ? 'client' : 'clients'}`

// A short preview of the body for list rows: the first line, cut at a word.
export function excerpt(body: string, max = 140): string {
  const line = body.split(/\n+/).map((s) => s.trim()).find(Boolean) ?? ''
  if (line.length <= max) return line
  const cut = line.slice(0, max)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).trimEnd()}…`
}
