// Client portal, immersive redesign: Home's date control and one state-aware action, metric tiles that open the
// day's history, the progress detail (period kept across measures, drag and keyboard reading, table alternative,
// sources, target, gaps), sleep when a device night is complete, partial or missing, device states, and the
// one-hand set bar with its rest timer, kept while the client visits the exercise library.
// Run after reset.sh. Invented people only; the device connection is flagged as a demo. SHOTS=<dir> saves screenshots.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
import { seedClientHistory } from './seed-client-history.mjs'

const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)

const seeded = await seedClientHistory(db, ws)
const avery = seeded.client
const today = seeded.today

// A two-exercise programme for Avery, so Train has a workout to log.
{
  const coachId = (await db.query("select user_id from public.memberships where workspace_id = $1 and role = 'owner'", [ws])).rows[0].user_id
  const ex = (await db.query("select id, name from public.exercises where workspace_id is null and name in ('Back squat', 'Bench press') order by name")).rows
  const row = (id, rest) => ({ exercise_id: id, sets: 3, rep_low: 6, rep_high: 8, start_kg: 60, load_unit: 'kg', effort_kind: null, effort: null, rest_seconds: rest, tempo: null, alternatives: [], note: null })
  const c = await db.connect()
  await c.query('begin'); await c.query('set local role authenticated')
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: coachId, aal: 'aal2' })])
  const vid = (await c.query("select public.save_programme($1, null, 'Immersive test plan', $2::jsonb, true) id", [ws, JSON.stringify([{ name: 'Day A', exercises: ex.map((e, i) => row(e.id, i ? 120 : 90)) }])])).rows[0].id
  await c.query('select public.assign_programme($1, $2, app.local_today($3))', [avery, vid, ws])
  await c.query('commit'); c.release()
}

const browser = await chromium.launch()
const page = async (vp = { width: 390, height: 844 }, scheme = 'light') => {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1 })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.avery, domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
  return p
}
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
const shot = async (p, name, full = false) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full }) }
const go = (p, path) => p.goto(`${B}/c/${ws}${path}`, { waitUntil: 'networkidle' })

// Tablet width: the wide layout. Phones have their own Today and workout screen (run-mobile.mjs).
// 1. Home: a quiet date control, one main action, a compact summary that opens each measure's history.
const p = await page({ width: 820, height: 1100 })
await go(p, '')
ok('Home opens with the date and "Today"', (await p.locator('header.hdate h1').innerText()) === 'Today')
ok('one dominant action', (await p.locator('.hero').count()) === 1 && (await p.locator('.hero a.btn, .hero .btn').count()) === 1, await p.locator('.hero').innerText().catch(() => ''))
ok('no greeting banner', !(await p.getByText(/^Good (morning|afternoon|evening)/).count()))
const tiles = p.locator('.dsum a')
ok('daily summary tiles for the enabled measures', (await tiles.count()) >= 4, String(await tiles.count()))
const stepsTile = p.locator('.dsum a[href*="/progress/steps"]')
ok('a tile links to that measure for the chosen date', /p=7&d=\d{4}-\d{2}-\d{2}/.test(await stepsTile.getAttribute('href') ?? ''))
await shot(p, 'ci-01-home')
await p.locator('.hdate-step a').first().click(); await p.waitForURL(/date=/); await p.waitForLoadState('networkidle')
ok('the previous-day control moves the day', (await p.locator('header.hdate h1').innerText()) !== 'Today')
ok('the hero is only shown for today', !(await p.locator('.hero').count()))
const yHref = await p.locator('.dsum a[href*="/progress/steps"]').getAttribute('href')
const yDate = yHref.match(/d=([\d-]+)/)[1]
await p.locator('.dsum a[href*="/progress/steps"]').click(); await p.waitForURL(/progress\/steps/); await p.waitForLoadState('networkidle')
ok('the steps tile opens steps history at that date', (await p.locator('.mchart-plot').getAttribute('aria-valuetext')).includes(new Date(yDate + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })), await p.locator('.mchart-plot').getAttribute('aria-valuetext'))

// 2. Progress detail: reading the chart by keyboard and by dragging; table, sources, target, gaps.
await go(p, '/progress/steps')
const plot = p.locator('.mchart-plot')
ok('30 days by default', (await p.locator('.mperiod a[aria-current=page]').innerText()).startsWith('30D'))
ok('a labelled target line', (await p.locator('.mc-target').count()) === 1 && await p.locator('.mchart-legend').getByText('Target').isVisible())
ok('daily values and a 7-day average', (await p.locator('.mc-bar').count()) > 15 && (await p.locator('.mc-avg').count()) === 1)
await plot.focus()
const v0 = Number(await plot.getAttribute('aria-valuenow'))
await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft')
const v1 = Number(await plot.getAttribute('aria-valuenow'))
ok('arrow keys step through the days', v1 === v0 - 2, `${v0} -> ${v1}`)
await p.keyboard.press('Home')
ok('Home jumps to the first day', Number(await plot.getAttribute('aria-valuenow')) === 0)
const readHome = await p.locator('.mchart-read').innerText()
await p.keyboard.press('End')
ok('the readout follows the chosen day', (await p.locator('.mchart-read').innerText()) !== readHome)
const box = await plot.boundingBox()
await p.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2); await p.mouse.down()
await p.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2, { steps: 6 })
const vDrag = Number(await plot.getAttribute('aria-valuenow'))
await p.mouse.up()
ok('dragging across the chart inspects each day', vDrag > 5 && vDrag < 25, String(vDrag))
await p.locator('.mchart-table summary').click()
const cells = await p.locator('.mchart-table tbody td').allInnerTexts()
ok('a table gives the same values as text', (await p.locator('.mchart-table tbody tr').count()) >= 28)
ok('missing days are gaps, not zero', cells.includes('–') && cells.some((c) => c === 'No entry'))
ok('each value names its source', cells.some((c) => c === 'Logged by you'))
await shot(p, 'ci-02-steps', true)
await p.locator('.mperiod a', { hasText: '90D' }).click(); await p.waitForURL(/p=90/); await p.waitForLoadState('networkidle')
await p.locator('.mswitch a', { hasText: 'Weight' }).click(); await p.waitForURL(/progress\/weight/); await p.waitForLoadState('networkidle')
ok('the period is kept when switching measures', /p=90/.test(p.url()) && (await p.locator('.mperiod a[aria-current=page]').innerText()).startsWith('90D'))
ok('weight shows a line and its change over the period', (await p.locator('.mc-line').count()) === 1 && /across the period|kg/.test(await p.locator('.mstats').innerText()))
await p.locator('.mperiod a', { hasText: '6M' }).click(); await p.waitForURL(/p=180/); await p.waitForLoadState('networkidle')
ok('longer periods are read week by week', (await p.locator('.mchart-legend').innerText()).includes('Weekly average'))
await go(p, '/progress/no-such-measure')
ok('an unknown measure is a not-found page', (await p.locator('main').innerText()).toLowerCase().includes('not found') || (await p.title()).toLowerCase().includes('not found'))

// 3. Sleep: complete night, partial night, no device night.
await go(p, '/progress/sleep')
const night = p.locator('section.night')
ok('last night from the device, with its date and source', await night.isVisible() && /from WHOOP \(demo connection\)/.test(await night.locator('.night-date').innerText()))
ok('bedtime and wake time when the device sends them', await night.getByText('Bedtime').isVisible() && await night.getByText('Woke').isVisible())
ok('stage totals when the device sends them', (await night.locator('.stagebar > *').count()) === 4)
await shot(p, 'ci-03-sleep-complete')
await db.query(`delete from public.wearable_observations where client_id = $1 and local_date = $2 and metric_key in ('sleep_deep','sleep_light','sleep_rem','sleep_awake')`, [avery, today])
await go(p, '/progress/sleep')
ok('a night with only a total shows no stages', await p.locator('section.night').isVisible() && !(await p.locator('.stagebar').count()))
await shot(p, 'ci-04-sleep-partial')
await db.query(`delete from public.wearable_observations where client_id = $1 and metric_key like 'sleep_%' and local_date >= $2::date - 4`, [avery, today])
await go(p, '/progress/sleep')
ok('no device night: the last manual entry, said to be entered by the client', await p.getByText(/entered by you/).isVisible() && !(await p.locator('section.night').count()))
await shot(p, 'ci-05-sleep-missing')

// 4. Device states: current, then out of date.
await go(p, '/devices')
ok('a current demo connection is labelled as a demo', /demo/i.test(await p.locator('main').innerText()))
await db.query(`update public.wearable_connections set last_success_at = now() - interval '3 days' where client_id = $1`, [avery])
await go(p, '/devices')
ok('a connection that has not synced for days says it is out of date', await p.getByText('Out of date').first().isVisible())
await db.query(`update public.wearable_connections set last_success_at = now() - interval '20 minutes' where client_id = $1`, [avery])

// 5. Training with one hand: the set bar, the rest timer, kept across a visit to the library.
await go(p, '/train')
await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('cm-workout')).forEach((k) => localStorage.removeItem(k)))
await go(p, '/train')
const bar = p.locator('.lxbar')
ok('the set bar shows the first set', /Set 1 of \d/.test(await bar.innerText()))
const barBox = await bar.boundingBox()
ok('the set bar stays in reach at the foot of the screen', barBox.y + barBox.height <= 1100 && barBox.y > 1100 / 2, `${Math.round(barBox.y)}-${Math.round(barBox.y + barBox.height)}`)
await bar.getByRole('button', { name: 'One more rep' }).click()
const reps = await bar.locator('input[inputmode=numeric]').inputValue()
await shot(p, 'ci-06-train-bar')
await bar.getByRole('button', { name: 'Log set' }).click()
ok('logging a set starts the rest timer', await bar.getByRole('timer').isVisible() && /\d:\d\d/.test(await bar.getByRole('timer').innerText()))
await shot(p, 'ci-07-train-rest')
const t1 = await bar.locator('.lxrest strong').innerText()
await bar.getByRole('button', { name: '+15 s' }).click()
const t2 = await bar.locator('.lxrest strong').innerText()
const secs = (t) => { const [m, s] = t.split(':').map(Number); return m * 60 + s }
ok('+15 s adds time', secs(t2) - secs(t1) >= 13, `${t1} -> ${t2}`)
await bar.getByRole('button', { name: 'Skip rest' }).click()
ok('then the next set is ready in the same place', /Set 2 of \d/.test(await bar.innerText()))
ok('the logged set is ticked in the list with its reps', (await p.locator('.setgrid .sets.done').count()) === 1 && (await p.locator('.setgrid .sets.done input[inputmode=numeric]').inputValue()) === reps)
ok('progress counts logged sets', /1 of \d+ sets logged/.test(await p.locator('.lxcount').innerText()))
await p.locator('.lxlib a').first().click(); await p.waitForURL(/train\/library\//); await p.waitForLoadState('networkidle')
ok('the library offers a way back to the workout', await p.getByRole('link', { name: /Back to your workout/ }).waitFor({ timeout: 10000 }).then(() => true, () => false))
await p.getByRole('link', { name: /Back to your workout/ }).click(); await p.waitForURL(/\/train(\?|$)/); await p.waitForLoadState('networkidle')
ok('the workout is as it was after the library', await p.waitForFunction(() => /1 of \d+ sets logged/.test(document.querySelector('.lxcount')?.textContent ?? '') && /Set 2 of \d/.test(document.querySelector('.lxbar')?.textContent ?? ''), null, { timeout: 8000 }).then(() => true, () => false), await p.locator('.lxcount').innerText())
await go(p, '')
ok('Home offers to resume the workout', await p.locator('.hero').getByRole('link', { name: 'Resume workout' }).isVisible())
await shot(p, 'ci-08-home-resume')

// 6. Layout: no sideways scroll at 360 and 390, light and dark; one h1.
const bad = []
for (const scheme of ['light', 'dark']) for (const width of [360, 390, 768]) {
  const q = await page({ width, height: 800 }, scheme)
  for (const path of ['', '/progress', '/progress/steps', '/progress/sleep', '/progress/weight', '/train', '/devices']) {
    await go(q, path)
    if (!(await noOverflow(q))) bad.push(`${path || '/'} ${width} ${scheme}`)
    if ((await q.locator('main h1').count()) !== 1) bad.push(`${path || '/'} h1s ${width} ${scheme}`)
  }
  if (width === 390 && scheme === 'dark') { await go(q, '/progress/steps'); await shot(q, 'ci-09-steps-dark') }
  await q.context().close()
}
ok('client pages fit 360, 390 and 768 px in both themes', !bad.length, bad.join(', '))
const d = await page({ width: 1440, height: 900 })
await go(d, '/progress/steps')
ok('desktop detail fits', await noOverflow(d))
await shot(d, 'ci-10-steps-desktop')

ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
console.log(results.some((r) => r.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close(); await db.end()
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
