// TEST ONLY. Adds a large synthetic roster to the end-to-end workspace so lists, filters and charts are
// tried at the size of a busy coaching business. Invented names and values; fixed pseudo-random seed,
// so every run builds the same roster.
const FIRST = ['Alex', 'Bailey', 'Cameron', 'Dakota', 'Ellis', 'Frankie', 'Gray', 'Harper', 'Indy', 'Jules', 'Kai', 'Lane', 'Morgan', 'Noel', 'Oakley',
  'Parker', 'Quinn', 'Reese', 'Sage', 'Tatum', 'Uma', 'Vale', 'Wren', 'Xan', 'Yael', 'Zion', 'Arden', 'Briar', 'Corin', 'Darcy']
const LAST = ['Ashby', 'Brookfield', 'Carrow', 'Denholm', 'Elstow', 'Farrant']

export async function seedRoster(db, ws, n = 150) {
  let s = 20261219
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648)
  const q = (sql, p) => db.query(sql, p)
  // History older than the app's 30-day logging window can't go through the write checks, so these
  // bulk inserts skip triggers (test database only; the rows are built to satisfy every rule but the date).
  const raw = async (sql, p) => {
    const c = await db.connect()
    try { await c.query('begin'); await c.query('set local session_replication_role = replica'); await c.query(sql, p); await c.query('commit') } finally { c.release() }
  }
  const today = (await q('select app.local_today($1)::text d', [ws])).rows[0].d
  const addDays = (d, k) => new Date(Date.parse(d + 'T12:00:00Z') + k * 86400000).toISOString().slice(0, 10)
  const monday = (d) => addDays(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7))
  const thisWeek = monday(today)
  const owner = (await q("select id from public.memberships where workspace_id = $1 and role = 'owner'", [ws])).rows[0].id
  const form = (await q("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
  // Answers use their own sequence so the rest of the roster stays as it was.
  let s2 = 1912
  const rnd2 = () => ((s2 = (s2 * 1103515245 + 12345) % 2147483648) / 2147483648)
  const opts = new Map()
  for (const r of (await q('select question_key, key from public.questionnaire_options where questionnaire_id = $1 order by question_key, position', [form])).rows) {
    if (!opts.has(r.question_key)) opts.set(r.question_key, [])
    opts.get(r.question_key).push(r.key)
  }
  const ex = new Map((await q('select name, id from public.exercises where workspace_id is null')).rows.map((r) => [r.name, r.id]))
  const LIFTS = {
    'Upper A': [['Bench press', 60], ['Barbell row', 50], ['Overhead press', 35]], 'Lower A': [['Back squat', 80], ['Romanian deadlift', 70], ['Leg press', 120]],
    'Upper B': [['Incline DB press', 22], ['Lat pulldown', 50], ['Overhead press', 35]], 'Lower B': [['Deadlift', 100], ['Leg press', 120]],
    'Day 1': [['Back squat', 80], ['Bench press', 60]], 'Day 2': [['Deadlift', 100], ['Overhead press', 35]], 'Day 3': [['Leg press', 120], ['Barbell row', 50]],
    'Squat day': [['Back squat', 80], ['Leg press', 120]], 'Bench day': [['Bench press', 60], ['Barbell row', 50]], 'Deadlift day': [['Deadlift', 100], ['Romanian deadlift', 70]],
  }

  // Three published programmes with sessions.
  const progs = []
  for (const [name, sessions] of [['Upper lower', ['Upper A', 'Lower A', 'Upper B', 'Lower B']], ['Full body three days', ['Day 1', 'Day 2', 'Day 3']], ['Strength block', ['Squat day', 'Bench day', 'Deadlift day']]]) {
    const p = (await q('insert into public.programmes (workspace_id, name) values ($1, $2) returning id', [ws, name])).rows[0].id
    const v = (await q('insert into public.programme_versions (workspace_id, programme_id, version) values ($1, $2, 1) returning id', [ws, p])).rows[0].id
    const ss = []
    for (const [i, sn] of sessions.entries()) {
      const sid = (await q('insert into public.programme_sessions (workspace_id, version_id, position, name) values ($1, $2, $3, $4) returning id', [ws, v, i + 1, sn])).rows[0].id
      ss.push(sid)
      for (const [k, [exName, kg]] of (LIFTS[sn] ?? []).entries()) {
        if (!ex.has(exName)) continue
        await q("insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high, start_kg, effort_kind, effort, rest_seconds) values ($1, $2, $3, $4, 3, 6, 10, $5, 'rpe', 8, 120)",
          [ws, sid, k + 1, ex.get(exName), kg])
      }
    }
    await q('update public.programme_versions set published_at = now() where id = $1', [v])
    progs.push({ p, v, ss })
  }

  const made = []
  for (let i = 0; i < n; i++) {
    const name = `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length) % LAST.length]}`
    const joinedAgo = i < 6 ? 2 + i : 14 + Math.floor(rnd() * 140)
    const joined = addDays(today, -joinedAgo)
    const level = i % 10 === 9 ? 0.05 : i % 7 === 3 ? 0.35 : 0.55 + rnd() * 0.4
    const u = (await q('insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), $1, now()) returning id', [`roster-${i}@example.com`])).rows[0].id
    const m = (await q("insert into public.memberships (workspace_id, user_id, role) values ($1, $2, 'client') returning id", [ws, u])).rows[0].id
    const id = (await q("insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at, created_at) values ($1, $2, $3, now(), ($4::date + time '09:00') at time zone 'Europe/London') returning id",
      [ws, m, name, joined])).rows[0].id
    made.push({ id, name, joined, level })
    const weightOn = rnd() < 0.6
    for (const k of ['weight', 'steps', 'sleep_hours', 'energy', 'hunger'])
      await q('insert into public.client_metric_settings (workspace_id, client_id, metric_key, enabled) values ($1, $2, $3, $4) on conflict do nothing', [ws, id, k, k === 'weight' ? weightOn : true])
    if (rnd() < 0.6) await q("insert into public.client_targets (workspace_id, client_id, metric_key, target, starts_on, set_by) values ($1, $2, 'steps', $3, $4, $5)", [ws, id, 8000 + 1000 * Math.floor(rnd() * 5), joined, owner])
    if (rnd() < 0.4) await q("insert into public.client_targets (workspace_id, client_id, metric_key, target, starts_on, set_by) values ($1, $2, 'sleep_hours', 8, $3, $4)", [ws, id, joined, owner])

    // Daily logging from joining (at most 100 days back). Level 0.05 clients went quiet 12 days ago.
    const keys = [], dates = [], vals = []
    let w = 70 + rnd() * 35
    const drift = (rnd() - 0.6) * 0.06
    // A phase for about two in three: aim follows the weight drift, baseline is the starting weight.
    if (rnd() < 0.66) {
      const aim = drift < -0.01 ? 'lose' : drift > 0.01 ? 'gain' : 'maintain'
      await q('insert into public.client_phases (workspace_id, client_id, name, goal, starts_on, planned_rate_pct, baseline_kg, set_by) values ($1, $2, $3, $4, $5, $6, $7, $8)',
        [ws, id, aim === 'lose' ? 'Cut' : aim === 'gain' ? 'Build' : 'Maintenance', aim, joinedAgo > 100 ? addDays(today, -100) : joined, aim === 'maintain' ? null : aim === 'lose' ? 0.5 : 0.25, Math.round(w * 10) / 10, owner])
    }
    const from = joinedAgo > 100 ? addDays(today, -100) : joined
    for (let d = from; d <= today; d = addDays(d, 1)) {
      if (level < 0.1 && d > addDays(today, -12)) continue
      if (rnd() > level) continue
      w += drift + (rnd() - 0.5) * 0.4
      if (weightOn && rnd() < 0.7) { keys.push('weight'); dates.push(d); vals.push(Math.round(w * 10) / 10) }
      keys.push('steps'); dates.push(d); vals.push(Math.round(4000 + rnd() * 9000))
      if (rnd() < 0.8) { keys.push('sleep_hours'); dates.push(d); vals.push(Math.round((5.5 + rnd() * 3) * 2) / 2) }
      if (rnd() < 0.5) { keys.push('energy'); dates.push(d); vals.push(1 + Math.floor(rnd() * 5)) }
      if (rnd() < 0.5) { keys.push('hunger'); dates.push(d); vals.push(1 + Math.floor(rnd() * 5)) }
    }
    if (keys.length) await raw('insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) select $1, $2, k, d::date, v from unnest($3::text[], $4::text[], $5::numeric[]) as t(k, d, v)', [ws, id, keys, dates, vals])

    // Programme for three in four, workouts on about half the days they log.
    if (i % 4 !== 1) {
      const pr = progs[i % 3]
      await q('insert into public.programme_assignments (workspace_id, client_id, version_id, starts_on) values ($1, $2, $3, $4)', [ws, id, pr.v, joined])
      const wd = [], ws2 = []
      for (let d = from, k = 0; d <= today; d = addDays(d, 1)) {
        if (level < 0.1 && d > addDays(today, -12)) continue
        if (rnd() < level * 0.5) { wd.push(d); ws2.push(pr.ss[k++ % pr.ss.length]) }
      }
      if (wd.length) {
        await raw(`insert into public.workout_logs (workspace_id, client_id, version_id, session_id, local_date, started_at, completed_at, client_request_id)
          select $1, $2, $3, s::uuid, d::date, least(now() - interval '5 minutes', (d::date + time '18:30') at time zone 'Europe/London') - make_interval(mins => 40 + abs(hashtext(d)) % 25),
            least(now() - interval '5 minutes', (d::date + time '18:30') at time zone 'Europe/London'), gen_random_uuid() from unnest($4::text[], $5::text[]) as t(d, s)`, [ws, id, pr.v, wd, ws2])
        // Three working sets per planned exercise; loads climb 2.5 kg a fortnight from a per-client start.
        const f = 0.7 + (i % 7) * 0.1
        await raw(`insert into public.set_logs (workspace_id, workout_id, exercise_id, set_number, kg, reps)
          select $1, w.id, se.exercise_id, n, round((se.start_kg * $3 + 2.5 * floor((w.local_date - $4::date) / 14)) / 2.5) * 2.5,
            se.rep_low + abs(hashtext(w.local_date::text || se.position || n)) % (se.rep_high - se.rep_low + 1)
          from public.workout_logs w join public.session_exercises se on se.session_id = w.session_id cross join generate_series(1, se.sets) n
          where w.client_id = $2`, [ws, id, f, joined])
      }
    }

    // Weekly check-ins for full weeks with the coach; all replied to except some of last week's.
    const ans = new Map()
    for (let wk = monday(joined) === joined ? joined : addDays(monday(joined), 7); wk < thisWeek; wk = addDays(wk, 7)) {
      if (rnd() > Math.max(level, 0.15) + 0.1) continue
      const last = wk === addDays(thisWeek, -7)
      // A drafted reply belongs to a recent check-in, so the longest-waiting one never has a draft.
      const drafted = last && i % 5 !== 0 && i % 11 === 0
      const roll = last ? rnd() : 0
      const hoursAgo = last ? (drafted ? 3 : 4 + Math.floor(roll * 110)) : (Date.parse(thisWeek) - Date.parse(wk)) / 3600000 - 150
      const ck = (await q('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start, submitted_at) values ($1, $2, $3, $4, now() - make_interval(hours => $5)) returning id', [ws, id, form, wk, Math.round(hoursAgo)])).rows[0].id
      // Answers move a step at a time from week to week, so "what changed" has something to say.
      const keys = [...opts.keys()], picks = keys.map((k) => {
        const o = opts.get(k), was = ans.get(k)
        const at = was === undefined ? Math.floor(rnd2() * o.length) : rnd2() < 0.6 ? was : Math.max(0, Math.min(o.length - 1, was + (rnd2() < 0.5 ? -1 : 1)))
        ans.set(k, at)
        return o[at]
      })
      await q('insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_key) select $1, $2, $3, k, o from unnest($4::text[], $5::text[]) as t(k, o)', [ws, ck, form, keys, picks])
      if (last && i % 5 === 0) continue // waiting for a reply
      if (last && i % 11 === 0) { await q("insert into public.review_drafts (checkin_id, workspace_id, updated_by, updated_at) values ($1, $2, $3, now() - interval '2 hours')", [ck, ws, owner]); continue }
      await q('insert into public.checkin_reviews (checkin_id, workspace_id, reviewer_id, reviewed_at, acknowledged_at) values ($1, $2, $3, now() - make_interval(hours => $4), $5)', [ck, ws, owner, Math.max(1, Math.round(hoursAgo) - 20), rnd() < 0.7 ? new Date(Date.now() - Math.max(0, Math.round(hoursAgo) - 30) * 3600000).toISOString() : null])
    }
    if (i % 13 === 4) await q("insert into public.checkin_skip_requests (workspace_id, client_id, week_start, reason) values ($1, $2, $3, 'travel') on conflict do nothing", [ws, id, addDays(thisWeek, -7)])
  }
  return { today, made, programmes: progs }
}
