// Business dates are local to the workspace's time zone, never UTC.

export function localDate(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant)
  const get = (t: string) => parts.find((p) => p.type === t)!.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

// ISO week starts on Monday. Works on plain YYYY-MM-DD strings, so no time zone can shift it.
export function weekStart(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const t = Date.UTC(y, m - 1, d)
  const dow = (new Date(t).getUTCDay() + 6) % 7
  return new Date(t - dow * 86400000).toISOString().slice(0, 10)
}

export function addDays(isoDate: string, n: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10)
}

export type Observation = { date: string; value: number }

// Mean over the 7 days ending on `end`. Missing days are left out of the denominator
// and reported, so a measured zero and a missing day are never confused.
export function sevenDayMean(obs: Observation[], end: string): { mean: number | null; days: number } {
  const from = addDays(end, -6)
  const vals = obs.filter((o) => o.date >= from && o.date <= end).map((o) => o.value)
  return { mean: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null, days: vals.length }
}

// Adherence = days with at least one entry / days in the period. Denominator is explicit.
export function adherence(entryDates: string[], from: string, to: string): { logged: number; days: number } {
  const set = new Set(entryDates.filter((d) => d >= from && d <= to))
  let days = 0
  for (let d = from; d <= to; d = addDays(d, 1)) days++
  return { logged: set.size, days }
}
