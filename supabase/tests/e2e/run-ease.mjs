// Ease of use: a new coach signs up and follows Get started (invite, programme, first reply), builds a programme with the
// exercise search, and the client who joins can message straight away. Run after reset.sh. Invented people only.
// CATALOGUE_PACK=<folder> loads the 1,500-movement catalogue first; SHOTS=<dir> saves screenshots.
import { chromium } from 'playwright'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import pg from 'pg'
import { seedCatalogue } from './seed-catalogue.mjs'
import { openPart } from './phone.mjs'
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000', SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
if (process.env.CATALOGUE_PACK) await seedCatalogue(db)
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra && !cond ? ' — ' + extra : ''}`)
const browser = await chromium.launch()
const page = async (vp) => {
  const ctx = await browser.newContext({ viewport: vp, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: vp.width < 768, bypassCSP: true, timezoneId: 'Europe/London' })
  const p = await ctx.newPage(); p.setDefaultTimeout(12000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(`console: ${m.text()}`) })
  return p
}
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }) }
const clean = async (p, name) => {
  await p.addScriptTag({ path: AXE })
  const v = await p.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`))
  ok(`${name}: no accessibility issues`, !v.length, v.join('; '))
  ok(`${name}: no sideways scrolling`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
}
const signUp = async (p, email) => { await p.fill('#code', '123456'); await p.locator('button[type=submit]').click(); await p.locator('#new-password').fill('kettle river lamp'); await p.locator('button[type=submit]').click() }
await db.query('update public.app_controls set email = false')

// 1. A new coach signs up and lands on Today with their first jobs.
const c = await page({ width: 1280, height: 900 })
const stamp = Date.now()
await c.goto(`${B}/start`, { waitUntil: 'networkidle' })
await c.fill('#business', 'Fresh Start Co'); await c.fill('#email', `fresh-${stamp}@example.com`); await c.locator('button[type=submit]').click()
await c.locator('#code').waitFor(); await signUp(c)
await c.waitForURL('**/welcome'); await c.getByRole('button', { name: /create workspace/i }).click()
await c.waitForURL(/\/coach\/[0-9a-f-]{36}$/); await c.waitForLoadState('networkidle')
const home = c.url(), ws = home.split('/').pop()
const list = c.locator('.getstarted')
const state = async () => { await c.goto(home, { waitUntil: 'networkidle' }); return (await list.count()) ? (await list.locator('.panelbar span').innerText()) + ' / ' + (await list.locator('a.btn').allInnerTexts()).join() : 'gone' }
ok('a new coach starts on inviting a client', await state() === '0 of 3 done / Invite a client', await state())
await clean(c, 'Get started'); await shot(c, '1-get-started')
await list.getByRole('link', { name: 'Invite a client' }).click()
await c.fill('#invite-email', `client-${stamp}@example.com`); await c.getByRole('button', { name: 'Create invitation' }).click()
const link = (await c.locator('form code').innerText()).trim().replace(/^https?:\/\/[^/]+/, B)
ok('inviting ticks the first job; the programme is next', await state() === '1 of 3 done / Choose a programme', await state())

// 2. Building a programme from scratch.
await c.goto(`${home}/programmes/new`, { waitUntil: 'networkidle' })
const first = c.locator('#e-0-0'), dlg = c.locator('dialog[open]'), box = dlg.getByRole('combobox', { name: 'Search exercises' })
ok('a new row starts with nothing chosen', (await first.innerText()).trim() === 'Choose an exercise')
await c.fill('#p-name', 'Search test')
await c.getByRole('button', { name: 'Save draft' }).click()
ok('saving points at the exercise still to choose', await c.getByText('Choose exercise 1 in Day 1.').isVisible() && await first.evaluate((e) => new Promise((r) => setTimeout(() => r(document.activeElement === e), 100))))
await first.click(); await box.waitFor()
ok('the search has the cursor', await box.evaluate((e) => document.activeElement === e))
ok('browsing is grouped by muscle', await dlg.getByRole('group', { name: 'Chest' }).count() === 1 && await dlg.getByRole('option').count() > 15)
await box.fill('press bench')
ok('words match in any order', (await dlg.getByRole('option').allInnerTexts()).every((t) => /bench/i.test(t) && /press/i.test(t)) && await dlg.getByRole('option').count() > 0)
await clean(c, 'exercise search'); await shot(c, '2-exercise-search')
await box.fill('zzzz')
ok('nothing found says so', await dlg.getByText('Nothing matches').isVisible())
await box.fill('back squat'); await c.keyboard.press('Enter'); await dlg.waitFor({ state: 'detached' })
ok('Enter chooses the closest match', (await first.innerText()).trim() === 'Back squat' && await first.evaluate((e) => new Promise((r) => setTimeout(() => r(document.activeElement === e), 100))), await first.innerText())
await c.getByRole('button', { name: 'Add exercise' }).click(); await box.waitFor()
ok('adding an exercise opens the search straight away', true)
await c.keyboard.press('Escape'); await dlg.waitFor({ state: 'detached' })
await c.locator('#e-0-1').click(); await dlg.getByRole('option', { name: /^Deadlift/ }).first().click()
ok('a tap chooses from the list', /Deadlift/.test(await c.locator('#e-0-1').innerText()))
await c.locator('.pgb-more summary').first().click()
await c.locator('#alt1-0-0').click(); await box.fill('leg press'); await c.keyboard.press('Enter'); await dlg.waitFor({ state: 'detached' })
ok('an alternative can be chosen', /Leg press/i.test(await c.locator('#alt1-0-0').innerText()))
await c.locator('#alt2-0-0').click(); await box.fill('back squat')
ok('the exercise itself is not offered as its alternative', !(await dlg.getByRole('option', { name: /^Back squat/ }).count()))
await c.keyboard.press('Escape'); await dlg.waitFor({ state: 'detached' })
await c.locator('#alt1-0-0').click(); await dlg.getByRole('option', { name: 'None', exact: true }).click(); await dlg.waitFor({ state: 'detached' })
ok('an alternative can be cleared', (await c.locator('#alt1-0-0').innerText()).trim() === 'None', await c.locator('#alt1-0-0').innerText())
await clean(c, 'builder')
await c.getByRole('button', { name: 'Publish' }).click(); await c.waitForURL(/programmes\/[0-9a-f-]{36}$/); await c.waitForLoadState('networkidle')
ok('the programme saves with the chosen exercises', JSON.stringify((await db.query('select e.name from public.session_exercises s join public.exercises e on e.id = s.exercise_id where s.workspace_id = $1 order by s.position', [ws])).rows.map((r) => /squat/i.test(r.name) ? 1 : /deadlift/i.test(r.name) ? 2 : 0)) === '[1,2]')
// On a phone.
const ph = await c.context().newPage(); await ph.setViewportSize({ width: 390, height: 844 })
await ph.goto(c.url(), { waitUntil: 'networkidle' }); await ph.locator('#e-0-0').click(); await ph.locator('dialog[open] input').fill('row')
await clean(ph, 'exercise search on a phone'); await shot(ph, '3-exercise-search-phone')
await ph.goto(home, { waitUntil: 'networkidle' }); await clean(ph, 'Get started on a phone'); await shot(ph, '4-get-started-phone'); await ph.close()

// 3. The client joins and can write straight away.
const r = await page({ width: 390, height: 844 })
await r.goto(link, { waitUntil: 'networkidle' })
await r.fill('#email', `client-${stamp}@example.com`); await r.getByRole('button', { name: 'Email me a code' }).click()
await r.fill('#code', '123456'); await r.getByRole('button', { name: 'Continue' }).click()
await r.fill('#new-password', 'kettle river lamp'); await r.getByRole('button', { name: 'Save and continue' }).click()
await r.fill('#name', 'Nia Example'); await r.check('#adult'); await r.check('#notice')
await r.getByRole('button', { name: 'Join', exact: true }).click(); await r.waitForURL(`**/c/${ws}`)
await r.goto(`${B}/c/${ws}/messages`, { waitUntil: 'networkidle' })
await r.getByRole('textbox').fill('Hi, I have just joined.'); await r.getByRole('button', { name: 'Send' }).click()
await r.locator('main').getByText('Hi, I have just joined.').first().waitFor()
await shot(r, '5-new-client-messages')
await c.goto(`${home}/messages`, { waitUntil: 'networkidle' })
ok('a client who has just joined can message their coach', await c.getByText('Hi, I have just joined.').first().isVisible())

// 4. Assigning, then replying to the first check-in, finishes the list.
const nia = (await db.query("select id from public.client_profiles where workspace_id = $1", [ws])).rows[0].id
const v = (await db.query('select id from public.programme_versions where workspace_id = $1 and published_at is not null', [ws])).rows[0].id
await db.query('insert into public.programme_assignments (workspace_id, client_id, version_id, starts_on) values ($1, $2, $3, app.local_today($1))', [ws, nia, v])
ok('assigning a programme ticks the second job', await state() === '2 of 3 done / See check-ins', await state())
const wk = (await db.query("select (app.local_today($1) - extract(isodow from app.local_today($1))::int - 6)::text d", [ws])).rows[0].d
await db.query('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start) values ($1, $2, app.active_form($1), $3)', [ws, nia, wk])
ok('a waiting check-in is offered', await state() === '2 of 3 done / Reply now', await state())
await list.getByRole('link', { name: 'Reply now' }).click(); await c.waitForURL(/review/); await c.waitForTimeout(500)
await openPart(c, 'Saved replies'); await c.getByLabel('Great consistency this week. Keep it rolling.').check(); await c.getByRole('button', { name: 'Send to client' }).click()
for (let i = 0; i < 40 && !(await db.query('select 1 from public.checkin_reviews where workspace_id = $1', [ws])).rows.length; i++) await c.waitForTimeout(150)
ok('the list goes after the first reply', await state() === 'gone', await state())

ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
await browser.close(); await db.end()
console.log(results.join('\n'))
const bad = results.filter((x) => x.startsWith('FAIL')).length
console.log(bad ? `${bad} FAILED` : 'ALL PASSED'); process.exit(bad ? 1 : 0)
