// CM11 plan builder and workout screen in a real browser. Run after reset.sh. Invented people and values only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const SHOTS = '/mnt/project-files/coachmetric/redesign'
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10) }
const today = (await db.query('select app.local_today($1)::text t', [ws])).rows[0].t
const ex = Object.fromEntries((await db.query("select name, id from public.exercises where workspace_id is null")).rows.map((r) => [r.name, r.id]))

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.coach, domain: 'localhost', path: '/' }])
const q = await ctx.newPage(); q.on('pageerror', (e) => errors.push(e.message))

// ---- coach: starter template, reorder, richer prescription, publish ----
await q.goto(`${B}/coach/${ws}/programmes/new?starter=upper-lower`, { waitUntil: 'networkidle' })
const sessionNames = async () => q.locator('section.plansession').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
ok('starter opens with four sessions', JSON.stringify(await sessionNames()) === JSON.stringify(['Session 1: Upper A', 'Session 2: Lower A', 'Session 3: Upper B', 'Session 4: Lower B']), JSON.stringify(await sessionNames()))
await q.getByRole('button', { name: 'Move session Lower A earlier' }).click()
const moved = await sessionNames()
await q.getByRole('button', { name: 'Move session Lower A later' }).click()
ok('sessions move up and back', moved[0] === 'Session 1: Lower A' && (await sessionNames())[0] === 'Session 1: Upper A')
const upperA = q.locator('section.plansession').first()
await upperA.getByRole('button', { name: 'Move Barbell row up' }).click()
const firstEx = await upperA.locator('.planex').first().getAttribute('aria-label')
await upperA.getByRole('button', { name: 'Move Barbell row down' }).click()
ok('exercises move up and back', firstEx === 'Exercise 1: Barbell row' && (await upperA.locator('.planex').first().getAttribute('aria-label')) === 'Exercise 1: Bench press')
await q.fill('#load-0-0', '135')
await q.getByLabel('Load unit for Bench press').selectOption('lb')
await q.selectOption('#effort_kind-0-0', 'rpe')
await q.getByLabel('RPE for Bench press').fill('8')
await q.fill('#tempo-0-0', '3-1-x-0')
await q.fill('#note-0-0', 'Pause each rep on the chest.')
await upperA.locator('.planex').first().scrollIntoViewIfNeeded()
await q.screenshot({ path: `${SHOTS}/35-coach-plan-builder.png` })
await q.getByRole('button', { name: 'Publish' }).click()
await q.waitForURL(/programmes\/[0-9a-f-]{36}$/)
await q.getByText('Version 1 is live').waitFor()
const pid = q.url().split('/').pop()
const bench = (await db.query(`select x.start_kg::text kg, x.load_unit, x.effort_kind, x.effort::text effort, x.rest_seconds, x.tempo, cardinality(x.alternatives) alts, x.note,
  (select count(*)::int from public.programme_sessions s2 where s2.version_id = s.version_id) sessions
  from public.session_exercises x join public.programme_sessions s on s.id = x.session_id join public.programme_versions v on v.id = s.version_id
  where v.programme_id = $1 and s.position = 1 and x.position = 1`, [pid])).rows[0]
ok('prescription stored in kg with the coach unit, effort, rest, tempo, alternatives and note',
  bench?.kg === '61.23' && bench.load_unit === 'lb' && bench.effort_kind === 'rpe' && bench.effort === '8.0' && bench.rest_seconds === 150 && bench.tempo === '3-1-X-0' && bench.alts === 2 && bench.note === 'Pause each rep on the chest.' && bench.sessions === 4, JSON.stringify(bench))
ok('editor shows the load back in pounds', (await q.inputValue('#load-0-0')) === '135' && (await q.getByLabel('Load unit for Bench press').inputValue()) === 'lb')

// ---- list, duplicate, validation ----
await q.goto(`${B}/coach/${ws}/programmes`, { waitUntil: 'networkidle' })
const row = q.locator('.pg-card', { hasText: 'Upper/lower 4 days' })
ok('list shows session count and ordered labels', (await row.locator(".pg-sessions li").allInnerTexts()).map((t) => t.replace(/^\d+\s*/, "")).join(",") === "Upper A,Lower A,Upper B,Lower B" && (await row.innerText()).includes("4 sessions"))
await q.screenshot({ path: `${SHOTS}/36-coach-programmes-list.png` })
await row.getByRole('button', { name: 'Duplicate Upper/lower 4 days' }).click()
await q.waitForURL((u) => /programmes\/[0-9a-f-]{36}$/.test(u.pathname) && !u.pathname.endsWith(pid))
await q.getByRole('heading', { name: 'Copy of Upper/lower 4 days' }).waitFor()
ok('duplicate opens an unpublished copy', await q.getByText("You're editing an unpublished draft.").isVisible() && (await q.inputValue('#tempo-0-0')) === '3-1-X-0')
await q.fill('#tempo-0-0', 'slow')
await q.getByRole('button', { name: 'Save draft' }).click()
await q.getByText('Write tempo as four parts, such as 3-1-X-0.').waitFor()
ok('a bad tempo is explained', true)

// ---- client: home opens the session; prescription, last result, swap, resume ----
const avery = (await db.query("select id from public.client_profiles where display_name = 'Avery Example'")).rows[0].id
const vid = (await db.query('select id from public.programme_versions where programme_id = $1', [pid])).rows[0].id
await db.query('insert into public.programme_assignments (workspace_id, client_id, version_id, starts_on) values ($1, $2, $3, $4)', [ws, avery, vid, addDays(today, -1)])
const upperAId = (await db.query("select id from public.programme_sessions where version_id = $1 and position = 1", [vid])).rows[0].id
// The all-on-one-page logger, as tablets and desktops have it. The phone's workout screen is in run-mobile.mjs.
const cctx = await browser.newContext({ viewport: { width: 1024, height: 900 }, deviceScaleFactor: 2 })
await cctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.avery, domain: 'localhost', path: '/' }])
const c = await cctx.newPage(); c.on('pageerror', (e) => errors.push(e.message))
await c.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
await c.locator('a.nextsession').click()
await c.waitForURL(`**/c/${ws}/train?session=${upperAId}`)
ok('home opens the prescribed session', (await c.inputValue('#session')) === upperAId)
const benchBox = c.locator('section.logex').first()
const bt = await benchBox.innerText()
ok('prescription, coach note and no earlier result shown', (await benchBox.locator('.rxfacts .fact').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).join(' | ').startsWith('Sets 3 × 6–8 | Effort RPE 8 | Rest 2 min 30 s | Tempo 3-1-X-0') && bt.includes('Pause each rep on the chest.') && bt.includes('No earlier result'), bt.replace(/\s+/g, ' ').slice(0, 240))
ok('loads are entered in the coach unit', (await c.getByLabel('Bench press set 1 lb').inputValue()) === '135')
await c.selectOption(`#swap-${ex['Bench press']}`, ex['Incline DB press'])
await c.getByLabel('Incline DB press set 1 lb').fill('60')
await c.getByLabel('Incline DB press set 1 reps').fill('10')
await c.reload({ waitUntil: 'networkidle' })
await c.getByText('You started this session earlier.').waitFor()
ok('an interrupted session resumes with the swap and typed sets', (await c.inputValue(`#swap-${ex['Bench press']}`)) === ex['Incline DB press'] && (await c.getByLabel('Incline DB press set 1 reps').inputValue()) === '10')
await c.locator('.resume').scrollIntoViewIfNeeded()
await c.screenshot({ path: `${SHOTS}/37-client-resume-and-swap.png` })
await c.getByRole('button', { name: 'Start over' }).click()
ok('start over clears it', (await c.inputValue(`#swap-${ex['Bench press']}`)) === '' && !(await c.getByText('You started this session earlier.').isVisible()))
await c.selectOption(`#swap-${ex['Bench press']}`, ex['Incline DB press'])
await c.getByLabel('Incline DB press set 1 lb').fill('60')
await c.getByRole('button', { name: 'Save workout' }).click()
await c.getByText('Workout saved. Nice work.').waitFor()
const sets = (await db.query(`select e.name, s.set_number, s.kg::text kg, s.substitute_for from public.set_logs s join public.workout_logs w on w.id = s.workout_id
  join public.exercises e on e.id = s.exercise_id where w.client_id = $1 and w.session_id = $2 order by e.name, s.set_number`, [avery, upperAId])).rows
const inc = sets.filter((s) => s.name === 'Incline DB press')
ok('swapped sets are saved against the alternative and say what they replaced', inc.length === 3 && inc.every((s) => s.substitute_for === ex['Bench press']) && inc[0].kg === '27.22' && !sets.some((s) => s.name === 'Bench press'), JSON.stringify(inc))
ok('the kept copy is cleared after saving', (await c.evaluate(([w, s]) => localStorage.getItem(`cm-workout-draft:${w}:${s}`), [ws, upperAId])) === null)
const recent = await c.locator('details', { hasText: 'Upper A' }).first().innerText().catch(() => '')
await c.locator('details', { hasText: 'Upper A' }).first().locator('summary').click()
ok('recent workouts show the swap', (await c.locator('details[open]').first().innerText()).includes('Incline DB press (instead of Bench press)'), recent.slice(0, 80))
await c.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
const card = await c.locator('a.nextsession').innerText()
ok('home moves on to the next session', card.includes('Done today: Upper A') && card.includes('Up next: Lower A'), card)
await c.screenshot({ path: `${SHOTS}/38-client-home-next-session.png` })
// A session the coach planned on the calendar for today comes first.
const assignment = (await db.query('select id from public.programme_assignments where client_id = $1 and version_id = $2', [avery, vid])).rows[0].id
const lowerB = (await db.query("select id from public.programme_sessions where version_id = $1 and name = 'Lower B'", [vid])).rows[0].id
const owner = (await db.query("select m.id from public.memberships m where m.workspace_id = $1 and m.role = 'owner' limit 1", [ws])).rows[0].id
const isoDow = ((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1
await db.query("insert into public.session_rules (workspace_id, client_id, assignment_id, session_id, weekday, local_time, time_zone, valid_from, created_by) values ($1, $2, $3, $4, $5, '18:30', 'Europe/London', $6, $7)",
  [ws, avery, assignment, lowerB, isoDow, today, owner])
await c.reload({ waitUntil: 'networkidle' })
// Today's planned session becomes Home's one main action (the immersive Home hero).
const planned = await c.locator('.hero').innerText()
ok("home opens today's planned session first", planned.includes('Planned for today · 18:30') && planned.includes('Lower B') && (await c.locator('.hero a.btn').getAttribute('href')).endsWith(lowerB), planned)
await c.goto(`${B}/c/${ws}/train?session=${upperAId}`, { waitUntil: 'networkidle' })
await c.selectOption(`#swap-${ex['Bench press']}`, ex['Incline DB press'])
ok('last result appears for the exercise done last time', (await c.locator('section.logex').first().innerText()).includes('60 lb × 8'))
await c.locator('section.logex').first().scrollIntoViewIfNeeded()
await c.screenshot({ path: `${SHOTS}/39-client-logger-prescription.png` })

// ---- coach sees the swap and the full prescription in the review ----
const form = (await db.query("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7
const cid = (await db.query('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start) values ($1, $2, $3, $4) returning id', [ws, avery, form, addDays(today, -dow)])).rows[0].id
for (const k of (await db.query('select key from public.questionnaire_questions where questionnaire_id = $1', [form])).rows.map((r) => r.key)) {
  const o = (await db.query('select key from public.questionnaire_options where questionnaire_id = $1 and question_key = $2 order by position limit 1', [form, k])).rows[0].key
  await db.query('insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_key) values ($1, $2, $3, $4, $5)', [ws, cid, form, k, o])
}
await q.goto(`${B}/coach/${ws}/review/${cid}`, { waitUntil: 'networkidle' })
const panel = q.locator('section', { has: q.getByRole('heading', { name: 'Training that week' }) })
await panel.locator('summary', { hasText: 'Incline DB press' }).click()
const pt = await panel.innerText()
ok('review shows the swap against the planned exercise', pt.includes('Instead of Bench press') && pt.includes('3 × 6–8 at 135 lb · RPE 8 · rest 2 min 30 s · tempo 3-1-X-0') && pt.includes('60 lb × 8'), pt.replace(/\s+/g, ' ').slice(0, 300))
await panel.scrollIntoViewIfNeeded(); await q.screenshot({ path: `${SHOTS}/40-coach-review-swap.png` })

await browser.close(); await db.end()
console.log(results.join('\n')); console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
process.exit(results.some((r) => r.startsWith('FAIL')) || errors.length ? 1 : 0)
