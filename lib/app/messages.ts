// Direct messages (CM16). Pure, so node --test can run it.

export type Msg = { id: string; from_coach: boolean; body: string; created_at: string }
export type Part = { text: string } | { text: string; href: string }

export const MESSAGE_MAX = 2000

// A client the coach can start a conversation with: whether messages are on for them, and when anyone last wrote.
export type Person = { id: string; name: string; on: boolean; last: string | null }

// The "New message" search: every typed word has to appear somewhere in the name, ignoring case and accents.
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export function findPeople<T extends { name: string }>(people: T[], q: string): T[] {
  const words = plain(q).split(/\s+/).filter(Boolean)
  return words.length ? people.filter((p) => { const n = plain(p.name); return words.every((w) => n.includes(w)) }) : people
}

// Plain text with web links turned into links. Only http(s) addresses are linked, and the text shown is
// exactly what was typed, so a message can't dress one address up as another.
const URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi
export function linkify(body: string): Part[] {
  const out: Part[] = []
  let last = 0
  for (const m of body.matchAll(URL_RE)) {
    // Trailing punctuation usually ends the sentence, not the address.
    const raw = m[0].replace(/[.,;:!?)\]]+$/, '')
    const at = m.index ?? 0
    let href: string | null = null
    try { const u = new URL(raw); if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href } catch { href = null }
    if (!href) continue
    if (at > last) out.push({ text: body.slice(last, at) })
    out.push({ text: raw, href })
    last = at + raw.length
  }
  if (last < body.length) out.push({ text: body.slice(last) })
  return out
}

// "Usually replies within 4 hours" / "within a day" / "within 3 days".
export function replyText(hours: number | null | undefined): string | null {
  if (!hours || hours < 1) return null
  if (hours < 24) return `Usually replies within ${hours} ${hours === 1 ? 'hour' : 'hours'}`
  if (hours === 24) return 'Usually replies within a day'
  const days = Math.round(hours / 24)
  return hours % 24 === 0 && days > 1 ? `Usually replies within ${days} days` : `Usually replies within ${hours} hours`
}

// Messages grouped by the day they were sent, in the workspace's time zone.
export function byDay(msgs: Msg[], tz: string): { day: string; label: string; msgs: Msg[] }[] {
  const key = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: tz })
  const out: { day: string; label: string; msgs: Msg[] }[] = []
  for (const m of msgs) {
    const d = key(m.created_at)
    let g = out[out.length - 1]
    if (!g || g.day !== d) {
      g = { day: d, label: new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }), msgs: [] }
      out.push(g)
    }
    g.msgs.push(m)
  }
  return out
}

export const timeOf = (iso: string, tz: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz })

// Messages from the other side that arrived after the reader last read the conversation.
export function unreadFor(msgs: Pick<Msg, 'from_coach' | 'created_at'>[], coach: boolean, readAt: string | null): number {
  return msgs.filter((m) => m.from_coach !== coach && (!readAt || m.created_at > readAt)).length
}

// Adds newly fetched messages to those shown, once each, oldest first.
export function mergeMsgs(shown: Msg[], fresh: Msg[]): Msg[] {
  const seen = new Set(shown.map((m) => m.id))
  const add = fresh.filter((m) => !seen.has(m.id))
  if (!add.length) return shown
  return [...shown, ...add].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
}

export const preview = (body: string, n = 80) => { const t = body.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t }
