import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LIBRARY, TEMPLATES, templateProgramme, templateBySlug, slugOf, suggestedFor, exerciseIds } from './library.ts'
import { checkLibrary } from './library-check.ts'
import { weekTotals, applyRx } from './weekly.ts'

const idOf = (c: string) => `db-${c}`

test('the shipped library passes every dataset check: 14 programmes, 332 sessions, 1,718 prescriptions', () => {
  const { problems, counts } = checkLibrary(LIBRARY)
  assert.deepEqual(problems, [])
  assert.deepEqual(counts, { templates: 14, session_designs: 44, scheduled_sessions: 332, distinct_exercises: 63, scheduled_exercise_slots: 1718 })
})

test('the dataset checks notice a damaged file', () => {
  const broken = structuredClone(LIBRARY)
  broken.programmes[0].prescriptions.A1.exercises[0].sets += 1
  delete broken.programmes[1].prescriptions.A2
  assert.ok(checkLibrary(broken).problems.length >= 2)
})

test('every scheduled prescription survives the change into a saved programme, number for number', () => {
  let sessions = 0, slots = 0
  for (const t of TEMPLATES) {
    const p = templateProgramme(t, idOf)
    assert.equal(p.plan.weeks!.length, t.weeks)
    t.calendar.forEach((w, wi) => {
      const out = p.plan.weeks![wi]
      assert.equal(out.phase, w.phase)
      const totals = weekTotals(out, p.sessions)
      assert.deepEqual([totals.sets, totals.cardio], [w.working_sets, w.cardio_minutes], `${t.name} week ${w.week}`)
      w.schedule.forEach((d, di) => {
        sessions++
        const day = out.days[di], s = p.sessions[day.session - 1], src = t.prescriptions[d.prescription]
        assert.equal(day.day, d.day); assert.equal(s.name, src.name); assert.equal(s.exercises.length, src.exercises.length)
        src.exercises.forEach((e, i) => {
          slots++
          const x = applyRx(s.exercises[i], day.rx)
          assert.deepEqual([x.exercise_id, x.sets, x.rep_low, x.rep_high, x.rest_seconds, x.effort, x.effort_kind, x.unit, x.per_side, x.mode, x.note],
            [idOf(e.exercise_id), e.sets, e.minimum, e.maximum, e.rest_seconds, e.rir ?? null, e.rir === undefined ? null : 'rir', e.unit, e.per_side, e.effort_mode, e.override ?? null])
        })
      })
    })
  }
  assert.deepEqual([sessions, slots], [332, 1718])
})

test('a missing exercise stops the programme instead of leaving a gap', () => {
  const t = TEMPLATES[0], gone = exerciseIds(t)[2]
  assert.throws(() => templateProgramme(t, (c) => (c === gone ? undefined : c)), /missing_exercise/)
})

test('templates are found by their address and suggested for the older demo programmes', () => {
  assert.equal(new Set(TEMPLATES.map(slugOf)).size, 14)
  for (const t of TEMPLATES) assert.equal(templateBySlug(slugOf(t)), t)
  assert.equal(templateBySlug('nope'), null)
  assert.equal(suggestedFor('Upper lower · 4 days')?.name, 'Upper / lower strength & size')
  assert.equal(suggestedFor('My own plan'), null)
  assert.equal(TEMPLATES[0].name, 'Strength & mobility')
})
