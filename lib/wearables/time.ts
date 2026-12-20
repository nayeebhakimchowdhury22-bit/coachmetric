// Instants are stored in UTC. The local date a reading belongs to comes from the offset the provider
// recorded with it (WHOOP's timezone_offset, a phone's local offset) when there is one, otherwise from the
// client's IANA time zone at that instant, which follows daylight-saving changes.

// "+01:00", "-05:30", "Z" -> minutes east of UTC. Anything else -> null.
export function parseOffset(s: string | null | undefined): number | null {
  if (!s) return null
  if (s === 'Z' || s === '+00:00' || s === '-00:00') return 0
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(s)
  if (!m) return null
  const v = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]))
  return Math.abs(v) <= 14 * 60 ? v : null
}

// Minutes east of UTC that a time zone uses at an instant (DST-aware).
export function zoneOffset(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(instant)
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'))
  return Math.round((asUtc - Math.floor(instant.getTime() / 60000) * 60000) / 60000)
}

export function localDate(instant: Date | string, offsetMinutes: number | null, timeZone: string): string {
  const t = typeof instant === 'string' ? new Date(instant) : instant
  const off = offsetMinutes ?? zoneOffset(t, timeZone)
  return new Date(t.getTime() + off * 60000).toISOString().slice(0, 10)
}

// Minutes after local midnight, for bedtimes and wake times (a 23:30 bedtime is 1410).
export function localMinutes(instant: Date | string, offsetMinutes: number | null, timeZone: string): number {
  const t = typeof instant === 'string' ? new Date(instant) : instant
  const off = offsetMinutes ?? zoneOffset(t, timeZone)
  const d = new Date(t.getTime() + off * 60000)
  return d.getUTCHours() * 60 + d.getUTCMinutes()
}

export const isoDay = (d: Date) => d.toISOString().slice(0, 10)
export function addDaysIso(day: string, n: number): string {
  const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return isoDay(d)
}
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to && out.length < 800; d = addDaysIso(d, 1)) out.push(d)
  return out
}
