// CM09 weight and answer observations in a real browser. Run after reset.sh. Invented people and values only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10) }

// Seed the spec's worked example for Avery: 77.3 kg (7/7) then 76.6 kg (6/7), a cut at 0.50% a week from 79.1 kg,
// and energy falling from 4 to 2 with sleep unchanged.
const today = (await db.query('select app.local_today($1)::text t', [ws])).rows[0].t
const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7
const last = addDays(today, -dow - 7), prev = addDays(last, -7)
const avery = (await db.query("select id from public.client_profiles where display_name = 'Avery Example'")).rows[0].id
const owner = (await db.query("select id from public.memberships where workspace_id = $1 and role = 'owner'", [ws])).rows[0].id
await db.query("insert into public.client_metric_settings (workspace_id, client_id, metric_key, enabled) values ($1, $2, 'weight', true) on conflict (workspace_id, client_id, metric_key) do update set enabled = true", [ws, avery])
const prevVals = [77.6, 77.5, 77.3, 77.2, 77.3, 77.1, 77.1], lastVals = [76.9, 76.8, 76.6, null, 76.5, 76.4, 76.4]
for (const [wk, vals] of [[prev, prevVals], [last, lastVals]]) {
  for (let i = 0; i < 7; i++) if (vals[i] !== null) {
    await db.query("insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1, $2, 'weight', $3, $4)", [ws, avery, addDays(wk, i), vals[i]])
  }
}
await db.query("insert into public.client_phases (workspace_id, client_id, name, goal, starts_on, planned_rate_pct, baseline_kg, set_by) values ($1, $2, 'Winter cut', 'lose', $3, 0.5, 79.1, $4)", [ws, avery, addDays(prev, -28), owner])
const form = (await db.query("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
const qkeys = (await db.query('select key from public.questionnaire_questions where questionnaire_id = $1 order by position', [form])).rows.map((r) => r.key)
const pickFor = { prev: { energy: '4', sleep: 'good' }, last: { energy: '2', sleep: 'good' } }
let lastId
for (const [name, wk] of [['prev', prev], ['last', last]]) {
  const cid = (await db.query('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start) values ($1, $2, $3, $4) returning id', [ws, avery, form, wk])).rows[0].id
  for (const k of qkeys) {
    const opt = pickFor[name][k] ?? (await db.query('select key from public.questionnaire_options where questionnaire_id = $1 and question_key = $2 order by position limit 1', [form, k])).rows[0].key
    await db.query('insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_key) values ($1, $2, $3, $4, $5)', [ws, cid, form, k, opt])
  }
  if (name === 'last') lastId = cid
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.coach, domain: 'localhost', path: '/' }])
const q = await ctx.newPage(); q.on('pageerror', (e) => errors.push(e.message))

await q.goto(`${B}/coach/${ws}/review/${lastId}`, { waitUntil: 'networkidle' })
const panel = q.locator('section', { has: q.getByRole('heading', { name: 'What changed' }) })
ok('at most three changes lead the page, the weight against its plan among them', (await panel.locator('.hls > li').count()) <= 3 && /Weight down 0\.7 kg, faster than planned/.test(await panel.locator('.hls').innerText()), await panel.locator('.hls').innerText())
await panel.locator('.alldiff > summary').click(); await panel.locator('.samelist summary').click()
const text = await panel.innerText()
ok('weekly mean and coverage 76.6 kg (6/7)', /76\.6 kg/.test(text) && text.includes('6/7 days'))
ok('change −0.7 kg and −0.91%', text.includes('−0.7 kg') && text.includes('−0.91%'), text.replace(/\s+/g, ' ').slice(0, 300))
ok('planned rate and phase change −2.5 kg', text.includes('planned −0.50% a week') && text.includes('−2.5 kg since it started'))
ok('flagged faster than planned', text.includes('Losing faster than planned'))
ok('energy 4 → 2 down 2, sleep unchanged', /Energy this week\s*4 → 2\s*\(down 2\)/.test(text) && /Sleep quality\s*unchanged at Good/.test(text))
await q.screenshot({ path: '/mnt/project-files/coachmetric/redesign/17-coach-progress-flags.png', fullPage: false })

// Deep link: focuses the answer row and leaves the reply draft alone.
await panel.getByRole('link', { name: 'Energy this week' }).click()
ok('deep link targets the answer row', q.url().endsWith('#a-energy') && await q.locator('#a-energy').evaluate((el) => el.matches(':target')))

// Trend chart: the phase plan line, the check-in week marked, daily view and table.
const trend = q.locator('section', { has: q.getByRole('heading', { name: 'Weight trend' }) })
ok('the plan line is named after the phase', (await trend.locator('.serieslegend').innerText()).includes('Winter cut plan'))
ok('the check-in week is marked on the chart', (await trend.locator('.markband rect').count()) === 1 && (await trend.locator('.serieslegend').innerText()).includes('Check-in week'))
await trend.getByRole('button', { name: 'Daily' }).click()
await trend.getByText('Show as a table').click()
ok('daily table lists a missing day as a dash', (await trend.locator('table tbody tr').count()) >= 14 && (await trend.locator('table').innerText()).includes('–'))
await trend.getByRole('button', { name: 'Weekly' }).click()
const box = await trend.locator('svg').boundingBox()
await q.mouse.move(box.x + box.width - 4, box.y + box.height / 2)
const tipText = await trend.locator('.tip').innerText()
ok('hover shows how many days were weighed', /Days recorded\s+\d+\/\d+/.test(tipText), tipText.replace(/\s+/g, ' '))
await trend.scrollIntoViewIfNeeded(); await q.screenshot({ path: '/mnt/project-files/coachmetric/redesign/18-coach-weight-trend.png' })

// Client page: start a maintain phase, which closes the cut the day before.
await q.goto(`${B}/coach/${ws}/clients/${avery}?tab=goals`, { waitUntil: 'networkidle' })
await q.fill('#ph-name', 'Hold steady'); await q.selectOption('#ph-goal', 'maintain')
ok('rate is not used for maintain', await q.locator('#ph-rate').isDisabled())
await q.getByRole('button', { name: 'Start phase' }).click()
await q.getByText('Saved. The previous phase now ends the day before.').waitFor()
const rows = (await db.query('select name, ends_on::text from public.client_phases where client_id = $1 order by starts_on', [avery])).rows
ok('previous phase closed the day before', rows.length === 2 && rows[0].ends_on === addDays(today, -1) && rows[1].ends_on === null)

// Phone width: panel readable without sideways scrolling.
const phone = await browser.newContext({ viewport: { width: 375, height: 800 }, deviceScaleFactor: 2 })
await phone.addCookies([{ name: 'sb-127-auth-token', value: cookies.coach, domain: 'localhost', path: '/' }])
const p = await phone.newPage(); p.on('pageerror', (e) => errors.push(e.message))
await p.goto(`${B}/coach/${ws}/review/${lastId}`, { waitUntil: 'networkidle' })
ok('no sideways scroll on a phone', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
await p.screenshot({ path: '/mnt/project-files/coachmetric/redesign/19-phone-progress-flags.png' })

await browser.close(); await db.end()
console.log(results.join('\n')); console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
process.exit(results.some((r) => r.startsWith('FAIL')) || errors.length ? 1 : 0)
