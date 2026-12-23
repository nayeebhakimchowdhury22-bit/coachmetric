// Dates and times for demo bookings, written the same way by the page (browser) and the emails (server).
export const UK = 'Europe/London'
export const MINUTES = 15
export const BEST_TIMES = { morning: 'Mornings', afternoon: 'Afternoons', evening: 'Evenings', any: 'I’m flexible' } as const
export type BestTime = keyof typeof BEST_TIMES

const parts = (at: Date, timeZone: string) => {
  const o: Record<string, string> = {}
  for (const p of new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at)) o[p.type] = p.value
  return o
}
// Built by hand: browsers and Node disagree about the space before "am".
export function timeIn(at: Date, tz: string) {
  const p = parts(at, tz), h = +p.hour % 24
  return `${h % 12 || 12}:${p.minute}${h < 12 ? 'am' : 'pm'}`
}
export function dayIn(at: Date, tz: string) { const p = parts(at, tz); return `${p.weekday} ${p.day} ${p.month}` }
// The calendar date there, as YYYY-MM-DD.
export function dateIn(at: Date, tz: string) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at)
  const g = (t: string) => p.find((x) => x.type === t)!.value
  return `${g('year')}-${g('month')}-${g('day')}`
}
export function partOfDay(at: Date, tz: string): Exclude<BestTime, 'any'> {
  const h = +parts(at, tz).hour % 24
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'
}
export const isZone = (tz: string) => { try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return tz.length <= 64 } catch { return false } }
export const zoneName = (tz: string) => tz.split('/').pop()!.replace(/_/g, ' ')
// Same clock as the UK at that moment, whatever the zone is called.
export const sameClock = (at: Date, tz: string) => timeIn(at, tz) === timeIn(at, UK) && dateIn(at, tz) === dateIn(at, UK)
// "Monday 28 December at 10:15am UK time (2:15pm Dubai time)"
export function whenLine(at: Date, tz: string) {
  const uk = `${dayIn(at, UK)} at ${timeIn(at, UK)} UK time`
  if (sameClock(at, tz)) return uk
  const day = dateIn(at, tz) === dateIn(at, UK) ? '' : `${dayIn(at, tz)}, `
  return `${uk} (${day}${timeIn(at, tz)} ${zoneName(tz)} time)`
}
