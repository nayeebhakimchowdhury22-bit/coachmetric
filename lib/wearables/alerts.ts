// Coaching alerts from shared device data. Rules-based, deterministic and advisory: they point the coach
// at a conversation worth having. They never diagnose, never claim a cause and never change a programme.
//
// Trend rules compare the last 7 days with the client's own baseline (the 28 days before that) and only
// fire with enough data on both sides. Each alert has a fingerprint (rule + the day the episode began), so
// one ongoing issue is one alert: once the coach marks it reviewed it stays quiet until a new episode.
import { addDaysIso, daysBetween } from './time.ts'
import { mean, type Day } from './analytics.ts'

export type Rule = 'missed_steps' | 'sleep_decline' | 'recovery_decline' | 'resting_hr_change' | 'hrv_change' | 'training_drop' | 'missing_data' | 'sync_failed'
export type RuleSetting = { rule: Rule; enabled: boolean; threshold: number; days: number }

// threshold: consecutive days (missed_steps), % drop (sleep, recovery, hrv, training), bpm (resting HR), days (missing data, sync).
export const RULES: { rule: Rule; label: string; thresholdLabel: string; unit: string; threshold: number; days: number; daysLabel: string }[] = [
  { rule: 'missed_steps', label: 'Step target missed on consecutive days', thresholdLabel: 'Days in a row', unit: 'days', threshold: 3, days: 3, daysLabel: '' },
  { rule: 'sleep_decline', label: 'Sleep duration falling', thresholdLabel: 'Drop against their usual', unit: '%', threshold: 10, days: 7, daysLabel: 'Days compared' },
  { rule: 'recovery_decline', label: 'Recovery or readiness falling', thresholdLabel: 'Drop against their usual', unit: '%', threshold: 15, days: 7, daysLabel: 'Days compared' },
  { rule: 'resting_hr_change', label: 'Resting heart rate changed', thresholdLabel: 'Change against their usual', unit: 'bpm', threshold: 5, days: 7, daysLabel: 'Days compared' },
  { rule: 'hrv_change', label: 'Heart rate variability changed', thresholdLabel: 'Change against their usual', unit: '%', threshold: 15, days: 7, daysLabel: 'Days compared' },
  { rule: 'training_drop', label: 'Less training than usual', thresholdLabel: 'Drop against their usual', unit: '%', threshold: 50, days: 14, daysLabel: 'Days compared' },
  { rule: 'missing_data', label: 'No device data coming in', thresholdLabel: 'Days without data', unit: 'days', threshold: 3, days: 3, daysLabel: '' },
  { rule: 'sync_failed', label: 'Device connection needs attention', thresholdLabel: 'Days failing', unit: 'days', threshold: 1, days: 1, daysLabel: '' },
]
export const defaults = (): RuleSetting[] => RULES.map((r) => ({ rule: r.rule, enabled: true, threshold: r.threshold, days: r.days }))
export function settingsFrom(rows: { rule: string; enabled: boolean; threshold: number | string; days: number }[]): RuleSetting[] {
  return defaults().map((d) => {
    const r = rows.find((x) => x.rule === d.rule)
    return r ? { rule: d.rule, enabled: r.enabled, threshold: Number(r.threshold), days: r.days } : d
  })
}

export type ClientData = {
  client: string; name: string; today: string; stepTarget: number | null
  steps?: Map<string, Day>; sleep?: Map<string, Day>; recovery?: Map<string, Day>; recoveryLabel?: string
  restingHr?: Map<string, Day>; hrv?: Map<string, Day>; workouts?: Map<string, Day>
  connections: { provider: string; label: string; status: string; lastSuccess: string | null; demo: boolean }[]
  anyReading: string | null // latest local date with any shared reading
}
export type Alert = {
  client: string; name: string; rule: Rule; fingerprint: string; title: string; reason: string
  evidence: string[]; from: string; to: string; suggestion: string; tone: 'warn' | 'info'
}

const BASE_DAYS = 28, MIN_BASE = 14, MIN_RECENT = 5
const vals = (d: Map<string, Day> | undefined, from: string, to: string) => daysBetween(from, to).map((x) => d?.get(x)?.value ?? null)
const have = (vs: (number | null)[]) => vs.filter((v) => v !== null).length
const fmt = (v: number, dp = 0) => v.toLocaleString('en-GB', { maximumFractionDigits: dp, minimumFractionDigits: dp })
const hm = (min: number) => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')} min`
const short = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

// Compare the window ending on `end` with the baseline before it. null when there is not enough data.
function compare(d: Map<string, Day> | undefined, end: string, days: number) {
  const rFrom = addDaysIso(end, -(days - 1)), bTo = addDaysIso(rFrom, -1), bFrom = addDaysIso(bTo, -(BASE_DAYS - 1))
  const r = vals(d, rFrom, end), b = vals(d, bFrom, bTo)
  if (have(r) < Math.min(MIN_RECENT, days) || have(b) < MIN_BASE) return null
  return { recent: mean(r)!, base: mean(b)!, rHave: have(r), rOf: r.length, bHave: have(b), rFrom, bFrom, bTo }
}

// The first day of the trailing run of days on which `holds` is true (looking back up to 21 days).
function episodeStart(today: string, holds: (day: string) => boolean): string | null {
  if (!holds(today)) return null
  let start = today
  for (let i = 1; i <= 21; i++) { const d = addDaysIso(today, -i); if (!holds(d)) break; start = d }
  return start
}

export function evaluate(c: ClientData, settings: RuleSetting[]): Alert[] {
  const on = (r: Rule) => settings.find((s) => s.rule === r && s.enabled)
  const out: Alert[] = []
  const add = (a: Omit<Alert, 'client' | 'name'>) => out.push({ client: c.client, name: c.name, ...a })
  const t = c.today
  const yday = addDaysIso(t, -1) // today is usually incomplete for steps; judge up to yesterday

  const ms = on('missed_steps')
  if (ms && c.stepTarget && c.steps) {
    const n = Math.max(2, Math.round(ms.threshold))
    // Missed = a recorded day below target. A day with no record breaks the run (missing is not a miss).
    const missed = (d: string) => { const v = c.steps!.get(d)?.value; return v !== undefined && v !== null && v < c.stepTarget! }
    let run = 0; let start = ''
    for (let d = yday; run < 30 && missed(d); d = addDaysIso(d, -1)) { run++; start = d }
    if (run >= n) {
      const days = daysBetween(start, yday)
      add({ rule: 'missed_steps', fingerprint: `missed_steps:${start}`, tone: 'warn', from: start, to: yday,
        title: `Step target missed ${run} days in a row`, reason: `Below the ${fmt(c.stepTarget)} step target every recorded day since ${short(start)}.`,
        evidence: days.slice(-7).map((d) => `${short(d)}: ${fmt(c.steps!.get(d)!.value!)} steps`),
        suggestion: 'Ask what has got in the way this week and agree one easy way to add steps, such as a short walk after a meal.' })
    }
  }

  const trend = (rule: Rule, d: Map<string, Day> | undefined, what: string, opts: { pct: boolean; dir: 'down' | 'both'; unit: (v: number) => string; suggestion: string }) => {
    const s = on(rule)
    if (!s || !d) return
    const days = Math.min(Math.max(s.days, 3), 14)
    const test = (end: string) => {
      const x = compare(d, end, days)
      if (!x) return false
      const ch = opts.pct ? ((x.recent - x.base) / Math.abs(x.base)) * 100 : x.recent - x.base
      return opts.dir === 'down' ? ch <= -s.threshold : Math.abs(ch) >= s.threshold
    }
    const start = episodeStart(t, test)
    if (!start) return
    const x = compare(d, t, days)!
    const ch = opts.pct ? ((x.recent - x.base) / Math.abs(x.base)) * 100 : x.recent - x.base
    const dirWord = ch < 0 ? 'lower' : 'higher'
    add({ rule, fingerprint: `${rule}:${start}`, tone: 'warn', from: x.rFrom, to: t,
      title: `${what} ${dirWord} than usual`,
      reason: `Last ${days} days averaged ${opts.unit(x.recent)}, against ${opts.unit(x.base)} over their previous ${BASE_DAYS} days (${opts.pct ? `${fmt(Math.abs(ch))}%` : `${fmt(Math.abs(ch))} ${'bpm'}`} ${dirWord}).`,
      evidence: [`Recent: ${x.rHave} of ${x.rOf} days recorded`, `Baseline: ${x.bHave} of ${BASE_DAYS} days recorded (${short(x.bFrom)} to ${short(x.bTo)})`],
      suggestion: opts.suggestion })
  }
  trend('sleep_decline', c.sleep, 'Sleep', { pct: true, dir: 'down', unit: hm,
    suggestion: 'Ask how the week has been: work, stress, travel, late training or screens. Agree one small change to their evening routine.' })
  trend('recovery_decline', c.recovery, c.recoveryLabel ?? 'Recovery', { pct: true, dir: 'down', unit: (v) => fmt(v),
    suggestion: 'Ask how they are feeling and how sessions have gone. You might talk about sleep, stress and whether this week needs an easier day.' })
  trend('resting_hr_change', c.restingHr, 'Resting heart rate', { pct: false, dir: 'both', unit: (v) => `${fmt(v)} bpm`,
    suggestion: 'Ask how they feel, and about sleep, stress, alcohol, travel or recent illness. If they feel unwell, suggest they speak to a healthcare professional.' })
  trend('hrv_change', c.hrv, 'Heart rate variability', { pct: true, dir: 'both', unit: (v) => `${fmt(v)} ms`,
    suggestion: 'One device’s reading against its own baseline only. Ask about recovery, sleep and stress rather than drawing conclusions from the number.' })

  const td = on('training_drop')
  if (td && c.workouts) {
    const days = Math.min(Math.max(td.days, 7), 28)
    const count = (a: string, b: string) => daysBetween(a, b).filter((d) => (c.workouts!.get(d)?.value ?? 0) > 0).length
    const rFrom = addDaysIso(t, -(days - 1)), bTo = addDaysIso(rFrom, -1), bFrom = addDaysIso(bTo, -27)
    const recent = count(rFrom, t) / (days / 7), base = count(bFrom, bTo) / 4
    if (base >= 2 && recent <= base * (1 - td.threshold / 100)) {
      add({ rule: 'training_drop', fingerprint: `training_drop:${rFrom.slice(0, 7)}`, tone: 'info', from: rFrom, to: t,
        title: 'Training less than usual', reason: `About ${fmt(recent, 1)} recorded workout days a week lately, against ${fmt(base, 1)} before.`,
        evidence: [`${count(rFrom, t)} workout days in the last ${days} days`, `${count(bFrom, bTo)} in the 28 days before`],
        suggestion: 'Check whether the plan still fits their week, and whether workouts are being done without the device.' })
    }
  }

  const md = on('missing_data')
  const live = c.connections.filter((x) => x.status !== 'disconnected' && x.status !== 'pending')
  if (md && live.length) {
    const last = c.anyReading
    const gap = last ? daysBetween(last, t).length - 1 : 99
    if (gap >= Math.round(md.threshold)) {
      const from = last ? addDaysIso(last, 1) : addDaysIso(t, -Math.round(md.threshold))
      add({ rule: 'missing_data', fingerprint: `missing_data:${from}`, tone: 'info', from, to: t,
        title: last ? `No device data for ${gap} days` : 'No device data yet', reason: last ? `Last shared reading was on ${short(last)}.` : 'Connected, but nothing shared yet.',
        evidence: live.map((x) => `${x.label}: ${x.lastSuccess ? `last synced ${short(x.lastSuccess.slice(0, 10))}` : 'never synced'}`),
        suggestion: 'A quick check: is the device being worn and charged, and has its app synced recently?' })
    }
  }

  const sf = on('sync_failed')
  if (sf) {
    for (const x of c.connections) {
      if (!['reconnect_required', 'expired', 'permission_required', 'sync_failed'].includes(x.status)) continue
      const since = x.lastSuccess ? x.lastSuccess.slice(0, 10) : t
      if (daysBetween(since, t).length - 1 < Math.round(sf.threshold) && x.status === 'sync_failed') continue
      add({ rule: 'sync_failed', fingerprint: `sync_failed:${x.provider}:${since}`, tone: 'info', from: since, to: t,
        title: `${x.label} ${x.status === 'sync_failed' ? 'is not syncing' : 'needs reconnecting'}`,
        reason: x.status === 'sync_failed' ? 'The last few attempts to fetch data failed. CoachMetric keeps retrying.' : 'The provider ended access. Only the client can reconnect it.',
        evidence: [`Last successful sync: ${x.lastSuccess ? short(x.lastSuccess.slice(0, 10)) : 'never'}`],
        suggestion: 'Ask them to open Connected devices in CoachMetric and tap Reconnect.' })
    }
  }
  return out
}

export type State = { fingerprint: string; status: 'reviewed' | 'snoozed'; snoozed_until: string | null }
// Hide alerts the coach has dealt with: reviewed ones (same episode) and snoozed ones until the date.
export function visible(alerts: Alert[], states: (State & { client_id: string })[], today: string) {
  return alerts.filter((a) => {
    const s = states.find((x) => x.client_id === a.client && x.fingerprint === a.fingerprint)
    if (!s) return true
    if (s.status === 'reviewed') return false
    return !!s.snoozed_until && s.snoozed_until <= today
  })
}
