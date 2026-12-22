// Every check on the programme library dataset (coachmetric.programmes.v1). Used by the import script and by the
// tests over the copy the app ships, so a changed or damaged file can't go out unnoticed.
import type { Library } from './library-types.ts'

export type LibraryCounts = { templates: number; session_designs: number; scheduled_sessions: number; distinct_exercises: number; scheduled_exercise_slots: number }

export function checkLibrary(d: Library): { problems: string[]; counts: LibraryCounts } {
  const problems: string[] = []
  const bad = (m: string) => problems.push(m)
  const used = new Set<string>()
  let designs = 0, scheduled = 0, slots = 0
  if (d.format !== 'coachmetric.programmes.v1') bad(`unknown format ${d.format}`)
  if (new Set(d.programmes.map((p) => p.template_key)).size !== d.programmes.length) bad('template keys repeat')
  const whole = (n: unknown, lo: number, hi: number) => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi
  for (const p of d.programmes) {
    const at = p.template_key
    designs += p.sessions.length
    if (!d.sources.some((s) => s.id === p.reference_id)) bad(`${at}: unknown source ${p.reference_id}`)
    if (p.calendar.length !== p.weeks) bad(`${at}: ${p.calendar.length} weeks listed, ${p.weeks} stated`)
    const names = new Map(p.sessions.map((s) => [s.key, s.name]))
    const order = new Map<string, string>()
    for (const [key, rx] of Object.entries(p.prescriptions)) {
      const s = key.replace(/\d+$/, '')
      if (names.get(s) !== rx.name) bad(`${at} ${key}: named "${rx.name}", session is "${names.get(s)}"`)
      const ids = rx.exercises.map((e) => e.exercise_id)
      if (new Set(ids).size !== ids.length) bad(`${at} ${key}: an exercise repeats`)
      if ((order.get(s) ?? ids.join()) !== ids.join()) bad(`${at} ${key}: exercises differ between prescriptions of session ${s}`)
      order.set(s, ids.join())
      if (!p.calendar.some((w) => w.schedule.some((x) => x.prescription === key))) bad(`${at} ${key}: never scheduled`)
      rx.exercises.forEach((e, i) => {
        const w = `${at} ${key} #${i + 1}`
        const x = d.exercise_index[e.exercise_id]
        if (!x) bad(`${w}: ${e.exercise_id} is not in the exercise index`)
        else if (x.name !== e.name) bad(`${w}: "${e.name}" is "${x.name}" in the index`)
        if (e.order !== i + 1) bad(`${w}: out of order`)
        if (!whole(e.sets, 1, 10)) bad(`${w}: sets ${e.sets}`)
        if (e.unit !== 'reps' && e.unit !== 'seconds') bad(`${w}: unit ${e.unit}`)
        const top = e.unit === 'seconds' ? 7200 : 100
        if (!whole(e.minimum, 1, top) || !whole(e.maximum, e.minimum, top)) bad(`${w}: range ${e.minimum}-${e.maximum}`)
        if (!whole(e.rest_seconds, 0, 900)) bad(`${w}: rest ${e.rest_seconds}`)
        if (!['strength', 'control', 'hold', 'cardio', 'mobility'].includes(e.effort_mode)) bad(`${w}: effort mode ${e.effort_mode}`)
        if ((e.effort_mode === 'strength') !== whole(e.rir, 0, 10)) bad(`${w}: reps in reserve ${e.rir}`)
        if (e.rir_floor !== undefined && (e.rir ?? -1) < e.rir_floor) bad(`${w}: effort below its floor`)
      })
    }
    const totals: number[] = []
    p.calendar.forEach((w, i) => {
      const a = `${at} week ${w.week}`
      if (w.week !== i + 1) bad(`${a}: out of order`)
      if (!d.conventions.phases[w.phase]) bad(`${a}: phase ${w.phase}`)
      if (w.schedule.length !== p.days_per_week) bad(`${a}: ${w.schedule.length} sessions, ${p.days_per_week} stated`)
      if (new Set(w.schedule.map((s) => s.day)).size !== w.schedule.length) bad(`${a}: two sessions on one day`)
      const perSession = new Map<string, string>()
      let sets = 0, cardio = 0
      for (const s of w.schedule) {
        scheduled++
        const rx = p.prescriptions[s.prescription]
        if (!whole(s.day, 1, 7) || !rx || !s.prescription.startsWith(s.session)) { bad(`${a}: bad entry ${s.day}/${s.session}/${s.prescription}`); continue }
        if ((perSession.get(s.session) ?? s.prescription) !== s.prescription) bad(`${a}: session ${s.session} has two prescriptions`)
        perSession.set(s.session, s.prescription)
        slots += rx.exercises.length
        for (const e of rx.exercises) {
          used.add(e.exercise_id)
          if (e.effort_mode === 'cardio') cardio += (e.sets * e.maximum) / 60
          else if (e.effort_mode !== 'mobility') sets += e.sets
        }
      }
      totals.push(sets)
      if (sets !== w.working_sets) bad(`${a}: ${sets} working sets, ${w.working_sets} stated`)
      if (cardio !== w.cardio_minutes) bad(`${a}: ${cardio} cardio minutes, ${w.cardio_minutes} stated`)
    })
    if (Math.min(...totals) !== p.working_sets_range[0] || Math.max(...totals) !== p.working_sets_range[1]) bad(`${at}: working set range`)
  }
  const counts = { templates: d.programmes.length, session_designs: designs, scheduled_sessions: scheduled, distinct_exercises: used.size, scheduled_exercise_slots: slots }
  for (const [k, v] of Object.entries(counts)) if (d.summary[k as keyof LibraryCounts] !== v) bad(`${k}: counted ${v}, stated ${d.summary[k as keyof LibraryCounts]}`)
  for (const id of Object.keys(d.exercise_index)) if (!used.has(id)) bad(`${id} is in the index but never used`)
  return { problems, counts }
}
