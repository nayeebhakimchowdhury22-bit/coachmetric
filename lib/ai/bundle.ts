// The read-only record set the assistance rules work from: one client's data between two dates, as returned by
// the ai_client_bundle database function (owner-checked) or job_ai_bundle (scheduled job, token-checked).
// Plain types and a parser, so the rules stay pure and testable with synthetic fixtures.

import type { DayRow, Phase, RxRow } from '../app/weekly.ts'

export type Bundle = {
  client: { id: string; goal: string; joined: string; archived: boolean; time_zone: string; units: 'metric' | 'imperial'; checkin_day?: number /* 1 = Monday */ }
  today: string
  metrics: { key: string; enabled: boolean }[]
  observations: { key: string; date: string; value: number; id?: string }[]
  targets: { key: string; target: number; from: string; to: string | null }[]
  phases: { goal: 'lose' | 'gain' | 'maintain'; from: string; to: string | null; rate: number | null; name?: string }[]
  assignments: { id: string; version_id: string; programme_id: string; programme: string; from: string; to: string | null }[]
  // Planned sessions after moves. status is only set by tests and future features (a cancelled occurrence);
  // the database leaves out sessions a schedule change removed, so they never count.
  occurrences: { rule: string; session: string; planned: string; date: string; moved: boolean; weekday: number; status?: 'cancelled' | 'unknown' }[]
  sessions: { id: string; name: string; version_id: string; position: number; exercises: PlanExerciseRx[] }[]
  workouts: { id: string; session: string; version_id: string; date: string; completed_at: string; sets: LoggedSetRow[] }[]
  exercises: { id: string; name: string; equipment: string | null }[]
  checkins: { id: string; week: string; submitted_at: string; reviewed_at: string | null; draft: boolean; answers: AnswerRow[] }[]
  questions: { q: string; prompt: string; kind: string }[]
  skips: { week: string; status: string }[]
  habits: { id: string; name: string; from: string; to: string | null; per_week: number | null; min: number | null; max: number | null
    pauses: { from: string; to: string | null }[]; entries: { date: string; value: number }[] }[]
  actions: { due: string; done: boolean }[]
  // Only for programmes with a week-by-week schedule.
  programme_days?: (DayRow & { version_id: string })[]
  weekly_rx?: { session: string; exercise: string; rx: RxRow[] }[]
  devices: { status: string; last_sync: string | null; failures?: number }[]
}
export type PlanExerciseRx = { exercise: string; sets: number; rep_low: number; rep_high: number; kg: number | null; effort_kind: string | null; effort: number | null; alternatives?: string[] }
export type LoggedSetRow = { exercise: string; n: number; kg: number; reps: number; warmup: boolean; substitute_for: string | null }
export type AnswerRow = { q: string; option: string | null; options: string[] | null; num: number | null }

const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

// Numbers arrive from Postgres numeric as strings in JSON; normalise once here.
export function parseBundle(raw: unknown): Bundle {
  const r = (raw ?? {}) as Record<string, unknown>
  const c = (r.client ?? {}) as Record<string, unknown>
  return {
    client: { id: String(c.id), goal: String(c.goal ?? 'general_fitness'), joined: String(c.joined), archived: !!c.archived, time_zone: String(c.time_zone ?? 'Europe/London'), units: c.units === 'imperial' ? 'imperial' : 'metric', checkin_day: Number(c.checkin_day ?? 1) },
    today: String(r.today),
    metrics: arr<{ key: string; enabled: boolean }>(r.metrics),
    observations: arr<Record<string, unknown>>(r.observations).map((o) => ({ key: String(o.key), date: String(o.date), value: Number(o.value), id: o.id ? String(o.id) : undefined })),
    targets: arr<Record<string, unknown>>(r.targets).map((t) => ({ key: String(t.key), target: Number(t.target), from: String(t.from), to: t.to ? String(t.to) : null })),
    phases: arr<Record<string, unknown>>(r.phases).map((p) => ({ goal: p.goal as 'lose', from: String(p.from), to: p.to ? String(p.to) : null, rate: num(p.rate), name: p.name ? String(p.name) : undefined })),
    assignments: arr<Record<string, unknown>>(r.assignments).map((a) => ({ id: String(a.id), version_id: String(a.version_id), programme_id: String(a.programme_id), programme: String(a.programme), from: String(a.from), to: a.to ? String(a.to) : null })),
    occurrences: arr<Record<string, unknown>>(r.occurrences).map((o) => ({ rule: String(o.rule), session: String(o.session), planned: String(o.planned), date: String(o.date), moved: !!o.moved, weekday: Number(o.weekday) })),
    sessions: arr<Record<string, unknown>>(r.sessions).map((s) => ({ id: String(s.id), name: String(s.name), version_id: String(s.version_id), position: Number(s.position),
      exercises: arr<Record<string, unknown>>(s.exercises).map((x) => ({ exercise: String(x.exercise), sets: Number(x.sets), rep_low: Number(x.rep_low), rep_high: Number(x.rep_high), kg: num(x.kg),
        effort_kind: x.effort_kind ? String(x.effort_kind) : null, effort: num(x.effort), alternatives: arr<string>(x.alternatives) })) })),
    workouts: arr<Record<string, unknown>>(r.workouts).map((w) => ({ id: String(w.id), session: String(w.session), version_id: String(w.version_id), date: String(w.date), completed_at: String(w.completed_at),
      sets: arr<Record<string, unknown>>(w.sets).map((s) => ({ exercise: String(s.exercise), n: Number(s.n), kg: Number(s.kg), reps: Number(s.reps), warmup: !!s.warmup, substitute_for: s.substitute_for ? String(s.substitute_for) : null })) })),
    exercises: arr<Record<string, unknown>>(r.exercises).map((e) => ({ id: String(e.id), name: String(e.name), equipment: e.equipment ? String(e.equipment) : null })),
    checkins: arr<Record<string, unknown>>(r.checkins).map((c) => ({ id: String(c.id), week: String(c.week), submitted_at: String(c.submitted_at), reviewed_at: c.reviewed_at ? String(c.reviewed_at) : null, draft: !!c.draft,
      answers: arr<Record<string, unknown>>(c.answers).map((a) => ({ q: String(a.q), option: a.option ? String(a.option) : null, options: Array.isArray(a.options) ? (a.options as string[]) : null, num: num(a.num) })) })),
    questions: arr<Record<string, unknown>>(r.questions).map((q) => ({ q: String(q.q), prompt: String(q.prompt), kind: String(q.kind ?? 'choice') })),
    skips: arr<Record<string, unknown>>(r.skips).map((s) => ({ week: String(s.week), status: String(s.status) })),
    habits: arr<Record<string, unknown>>(r.habits).map((h) => ({ id: String(h.id), name: String(h.name), from: String(h.from), to: h.to ? String(h.to) : null, per_week: num(h.per_week), min: num(h.min), max: num(h.max),
      pauses: arr<Record<string, unknown>>(h.pauses).map((p) => ({ from: String(p.from), to: p.to ? String(p.to) : null })),
      entries: arr<Record<string, unknown>>(h.entries).map((e) => ({ date: String(e.date), value: Number(e.value) })) })),
    actions: arr<Record<string, unknown>>(r.actions).map((a) => ({ due: String(a.due), done: !!a.done })),
    programme_days: arr<Record<string, unknown>>(r.programme_days).map((d) => ({ version_id: String(d.version_id), week: Number(d.week), day: 0, phase: d.phase as Phase, session_id: String(d.session), rx: Number(d.rx) })),
    weekly_rx: arr<Record<string, unknown>>(r.weekly_rx).map((x) => ({ session: String(x.session), exercise: String(x.exercise), rx: arr<RxRow>(x.rx) })),
    devices: arr<Record<string, unknown>>(r.devices).map((d) => ({ status: String(d.status), last_sync: d.last_sync ? String(d.last_sync) : null, failures: Number(d.failures ?? 0) })),
  }
}

// A stable fingerprint of the records a result was built from, so a stored summary knows when it is out of date
// (late check-in, edited or deleted entry, amended programme). FNV-1a over a canonical string; not a secret.
export function fingerprint(parts: unknown): string {
  const s = JSON.stringify(parts)
  let h1 = 0x811c9dc5, h2 = 0x01000193
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')
}
