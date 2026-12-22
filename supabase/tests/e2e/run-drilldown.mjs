// CM12 review drill-down in a real browser. Run after reset.sh. Invented people and values only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10) }

// A three-session programme for Avery; last week two of three done in 48 and 52 minutes with one bench record.
const today = (await db.query('select app.local_today($1)::text t', [ws])).rows[0].t
const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7
const last = addDays(today, -dow - 7), prev = addDays(last, -7)
const avery = (await db.query("select id from public.client_profiles where display_name = 'Avery Example'")).rows[0].id
const ex = Object.fromEntries((await db.query("select name, id from public.exercises where name in ('Bench press', 'Back squat')")).rows.map((r) => [r.name, r.id]))
const p = (await db.query("insert into public.programmes (workspace_id, name) values ($1, 'Upper lower') returning id", [ws])).rows[0].id
const v = (await db.query('insert into public.programme_versions (workspace_id, programme_id, version) values ($1, $2, 1) returning id', [ws, p])).rows[0].id
const S = {}
for (const [pos, name, exs] of [[1, 'Upper A', ['Bench press']], [2, 'Lower A', ['Back squat']], [3, 'Upper B', ['Bench press']]]) {
  S[name] = (await db.query('insert into public.programme_sessions (workspace_id, version_id, position, name) values ($1, $2, $3, $4) returning id', [ws, v, pos, name])).rows[0].id
  for (const [i, e] of exs.entries()) await db.query('insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high, start_kg) values ($1, $2, $3, $4, 3, 6, 8, 60)', [ws, S[name], i + 1, ex[e]])
}
await db.query('update public.programme_versions set published_at = now() where id = $1', [v])
await db.query('insert into public.programme_assignments (workspace_id, client_id, version_id, starts_on) values ($1, $2, $3, $4)', [ws, avery, v, addDays(prev, -7)])
const workout = async (session, date, minutes, sets) => {
  const end = `${date}T18:${String(minutes % 60).padStart(2, '0')}:00Z`
  const start = minutes === null ? null : new Date(Date.parse(`${date}T17:00:00Z`) + (60 - minutes) * 60000).toISOString()
  const w = (await db.query('insert into public.workout_logs (workspace_id, client_id, version_id, session_id, local_date, client_request_id, started_at, completed_at) values ($1, $2, $3, $4, $5, gen_random_uuid(), $6, $7) returning id',
    [ws, avery, v, S[session], date, start, minutes === null ? `${date}T18:00:00Z` : new Date(Date.parse(`${date}T18:00:00Z`)).toISOString()])).rows[0].id
  for (const [i, [e, kg, reps, warm]] of sets.entries()) await db.query('insert into public.set_logs (workspace_id, workout_id, exercise_id, set_number, kg, reps, warmup) values ($1, $2, $3, $4, $5, $6, $7)', [ws, w, ex[e], i + 1, kg, reps, !!warm])
  void end
}
await workout('Upper A', addDays(prev, 1), null, [['Bench press', 60, 8], ['Bench press', 60, 8]])
await workout('Lower A', addDays(prev, 3), null, [['Back squat', 80, 5]])
await workout('Upper A', addDays(last, 1), 48, [['Bench press', 62.5, 8], ['Bench press', 60, 8]])
await workout('Lower A', addDays(last, 3), 52, [['Back squat', 100, 1, true], ['Back squat', 80, 5]])
// A check-in for last week to review.
const form = (await db.query("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
const cid = (await db.query('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start) values ($1, $2, $3, $4) returning id', [ws, avery, form, last])).rows[0].id
for (const k of (await db.query('select key from public.questionnaire_questions where questionnaire_id = $1', [form])).rows.map((r) => r.key)) {
  const o = (await db.query('select key from public.questionnaire_options where questionnaire_id = $1 and question_key = $2 order by position limit 1', [form, k])).rows[0].key
  await db.query('insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_key) values ($1, $2, $3, $4, $5)', [ws, cid, form, k, o])
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.coach, domain: 'localhost', path: '/' }])
const q = await ctx.newPage(); q.on('pageerror', (e) => errors.push(e.message))
await q.goto(`${B}/coach/${ws}/review/${cid}`, { waitUntil: 'networkidle' })
const panel = q.locator('section', { has: q.getByRole('heading', { name: 'Training that week' }) })
const t = await panel.innerText()
ok('2/3 sessions with plan name', t.includes('2/3 sessions') && t.includes('Upper lower (v1)'), t.replace(/\s+/g, ' ').slice(0, 200))
ok('48 and 52 minutes', t.includes('48 min') && t.includes('52 min'))
ok('one unlogged session', t.includes('Not logged: Upper B'))
ok('a single record, not the warm-up or the tie', (await panel.locator('.pill.pr').count()) === 1 && t.includes('Record: Bench press 62.5 kg × 8 (was 60 kg)'))
await panel.locator('summary', { hasText: 'Bench press' }).first().click()
const cmp = await panel.locator('details[open] .cmp').first().innerText()
ok('planned, done and last time side by side', cmp.includes('3 × 6–8 at 60 kg') && cmp.includes('62.5 kg × 8') && cmp.includes('60 kg × 8'))
await panel.scrollIntoViewIfNeeded(); await q.screenshot({ path: '/mnt/project-files/coachmetric/redesign/20-coach-training-drilldown.png' })

// Client logs a session with a warm-up set; the start time is kept.
const cctx = await browser.newContext({ viewport: { width: 1024, height: 900 }, deviceScaleFactor: 2 })
await cctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.avery, domain: 'localhost', path: '/' }])
const c = await cctx.newPage(); c.on('pageerror', (e) => errors.push(e.message))
await c.goto(`${B}/c/${ws}/train`, { waitUntil: 'networkidle' })
await c.selectOption('#session', S['Upper B'])
await c.getByRole('checkbox', { name: 'Bench press set 1 is a warm-up' }).check()
await c.getByRole('button', { name: 'Save workout' }).click()
await c.getByText('Workout saved. Nice work.').waitFor()
const row = (await db.query("select w.started_at is not null as timed, (select bool_or(warmup) from public.set_logs s where s.workout_id = w.id and s.set_number = 1) as wu from public.workout_logs w where w.client_id = $1 and w.session_id = $2", [avery, S['Upper B']])).rows[0]
ok('client workout keeps start time and warm-up', row?.timed === true && row?.wu === true, JSON.stringify(row))
await c.screenshot({ path: '/mnt/project-files/coachmetric/redesign/21-client-logger-warmup.png' })

await browser.close(); await db.end()
console.log(results.join('\n')); console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
process.exit(results.some((r) => r.startsWith('FAIL')) || errors.length ? 1 : 0)
