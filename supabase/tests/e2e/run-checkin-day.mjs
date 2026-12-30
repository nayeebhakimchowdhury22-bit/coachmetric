// Allocated client check-in day in a real browser: chosen on the invite form, carried over when the client joins,
// shown under Check-ins > By day and on the calendar on that day, told to the client, and changed on the Account
// tab. Run after reset.sh. Invented people only. SHOTS=<dir> saves screenshots.
import { chromium } from 'playwright'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import pg from 'pg'
import { DAY_NAMES, dueDate, openWeek } from '../../../lib/app/checkin-day.ts'
import { addDays, localDate, weekStart } from '../../../lib/domain/dates.ts'
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra && !cond ? ' — ' + extra : ''}`)
const browser = await chromium.launch()
const PHONE = { width: 390, height: 844 }
const page = async (who, vp = { width: 1280, height: 900 }) => {
  const ctx = await browser.newContext({ viewport: vp, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: vp.width < 768, bypassCSP: true })
  if (who) await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(`console: ${m.text()}`) })
  return p
}
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }) }
const axe = async (p) => {
  await p.addScriptTag({ path: AXE })
  return p.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const out = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })
    return out.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`)
  })
}
const clean = async (p, name) => {
  const v = await axe(p)
  ok(`${name}: no serious accessibility issues`, !v.length, v.join('; '))
  ok(`${name}: no sideways scrolling`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
}
await db.query('update public.app_controls set email = false')
const today = localDate(new Date(), (await db.query('select time_zone from public.workspaces where id = $1', [ws])).rows[0].time_zone)
const long = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const LABEL = 'Allocated client check-in day'

// 1. The invite form offers Monday to Sunday; the coach picks Thursday.
const c = await page('coach')
await c.goto(`${B}/coach/${ws}/invite`, { waitUntil: 'networkidle' })
const sel = c.getByLabel(LABEL, { exact: true })
ok('invite form lists Monday through to Sunday', JSON.stringify(await sel.locator('option').allTextContents()) === JSON.stringify(DAY_NAMES))
await sel.selectOption('Sunday')
ok('the hint explains what Sunday covers', await c.getByText('Due every Sunday, covering the week that ends that day.').isVisible())
await sel.selectOption('Thursday')
await clean(c, 'invite form')
await shot(c, '1-invite')
await c.fill('#invite-email', 'cd-e2e-robin@example.com')
await c.getByRole('button', { name: 'Create invitation' }).click()
await c.locator('code').first().waitFor()
const link = (await c.locator('code').first().textContent()).trim().replace(/^https?:\/\/[^/]+/, B)
await c.reload({ waitUntil: 'networkidle' })
ok('the open invitation shows the day', await c.getByText(/checks in on Thursdays/).isVisible())

// 2. Robin joins on a phone; the day carries over.
const r = await page(null, PHONE)
await r.goto(link, { waitUntil: 'networkidle' })
await r.fill('#email', 'cd-e2e-robin@example.com'); await r.getByRole('button', { name: 'Email me a code' }).click()
await r.fill('#code', '123456'); await r.getByRole('button', { name: 'Continue' }).click()
await r.fill('#new-password', 'kettle river lamp'); await r.getByRole('button', { name: 'Save and continue' }).click()
await r.fill('#name', 'Robin Example'); await r.check('#adult'); await r.check('#notice')
await r.getByRole('button', { name: 'Join' }).click()
await r.waitForURL(`**/c/${ws}`)
const robin = (await db.query("select id, checkin_day from public.client_profiles where display_name = 'Robin Example' and workspace_id = $1", [ws])).rows[0]
ok('the joined client has Thursday', robin?.checkin_day === 4, JSON.stringify(robin))
// Just joined: last week's check-in isn't asked for, on Today or on Check-in, or offered as a week to skip.
const firstWeek = addDays(openWeek(today, 4), 7)
await r.waitForLoadState('networkidle')
ok('a new client is not asked for a check-in on Today', !(await r.getByText(/check-in is ready/).filter({ visible: true }).count()))
await r.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' })
ok('a new client sees when their first check-in is due', (await r.locator('.checkstate').innerText()).includes(`Your first check-in is due on ${long(dueDate(firstWeek, 4)).split(' ')[0]}`), await r.locator('.checkstate').innerText().catch(() => 'missing'))
ok('a new client sees nothing overdue and no form', !(await r.getByText(/overdue/i).filter({ visible: true }).count()) && !(await r.getByRole('button', { name: /Start check-in|Send to my coach/ }).count()))
ok('a new client can only skip weeks they are here for', !/last week/.test(await r.locator('main').textContent()))
await clean(r, 'new client check-in'); await shot(r, '0-new-client')
// With the coach for a while, so a check-in is expected this week.
await db.query("update public.client_profiles set created_at = now() - interval '40 days' where id = $1", [robin.id])

// 3. Check-ins > By day and the calendar put Robin on Thursday, and on Thursday only.
const monday = weekStart(today), thursday = addDays(monday, 3)
const status = thursday < today ? 'Overdue' : thursday === today ? 'Due' : 'Coming up'
const onDays = async (p) => {
  const out = []
  for (const s of await p.locator('.ckweek > section').all()) if (await s.getByRole('link', { name: 'Robin Example' }).count()) out.push((await s.locator('h2').innerText()).split(/\s/)[0] + ' ' + (await s.locator('li', { hasText: 'Robin Example' }).locator('.sbadge').innerText()))
  return out.join(', ')
}
await c.goto(`${B}/coach/${ws}/checkins`, { waitUntil: 'networkidle' })
await c.getByRole('navigation', { name: 'Check-in status' }).getByRole('link', { name: /By day/ }).click()
await c.locator('.ckweek').waitFor()
ok('headings sit at the top of each day', (await c.locator('.ckweek h2').first().evaluate((h) => getComputedStyle(h).marginTop)) === '0px')
ok('By day shows seven days', await c.locator('.ckweek > section').count() === 7)
ok('By day lists Robin on Thursday only', await onDays(c) === `Thursday ${status}`, await onDays(c))
await clean(c, 'By day'); await shot(c, '2-by-day')
await c.goto(`${B}/coach/${ws}/checkins?view=missing`, { waitUntil: 'networkidle' })
ok('Not in yet lists Robin only once Thursday comes', (await c.locator('#cklist').getByText('Robin Example').count() > 0) === (thursday <= today))
const calDays = async (p) => {
  const out = []
  for (const s of await p.locator('.calday').all()) if (await s.locator('.calitem.k-checkin', { hasText: 'Robin Example' }).count()) out.push(await s.getAttribute('aria-label'))
  return out.join(', ')
}
await c.goto(`${B}/coach/${ws}/calendar`, { waitUntil: 'networkidle' })
ok('the calendar shows Robin’s check-in on Thursday', await calDays(c) === long(thursday), await calDays(c))
await clean(c, 'calendar'); await shot(c, '3-calendar')

// 4. The client is told their day.
await r.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' })
ok('the client sees their check-in day', await r.locator('.cklead .wk').getByText(/Your check-in day is Thursday\./).isVisible())
await clean(r, 'client check-in'); await shot(r, '4-client-phone')

// 5. The coach changes it to Sunday on the Account tab; By day and the calendar follow.
await c.goto(`${B}/coach/${ws}/clients/${robin.id}`, { waitUntil: 'networkidle' })
await c.locator('.factstrip').getByRole('link', { name: 'Thursday' }).click()
await c.waitForURL(/tab=account/)
await c.getByLabel(LABEL, { exact: true }).selectOption('Sunday')
await c.getByText('Robin Example now checks in on Sundays').waitFor({ timeout: 10000 })
ok('the new day is saved', (await db.query('select checkin_day d from public.client_profiles where id = $1', [robin.id])).rows[0].d === 7)
await clean(c, 'Account tab'); await shot(c, '5-account')
await c.goto(`${B}/coach/${ws}/calendar`, { waitUntil: 'networkidle' })
ok('the calendar moves Robin to Sunday', await calDays(c) === long(addDays(monday, 6)), await calDays(c))
await c.goto(`${B}/coach/${ws}/checkins?view=days`, { waitUntil: 'networkidle' })
ok('By day moves Robin to Sunday', (await onDays(c)).startsWith('Sunday') && !(await onDays(c)).includes(','), await onDays(c))

// 6. The client answers; the coach sees it as sent on the day it was due.
const wk = openWeek(today, 7)
await r.reload({ waitUntil: 'networkidle' })
ok('the client sees the changed day', await r.locator('.cklead .wk').getByText(/Your check-in day is Sunday\./).isVisible())
await db.query('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start) values ($1, $2, app.active_form($1), $3)', [ws, robin.id, wk])
await r.reload({ waitUntil: 'networkidle' })
ok('once sent, the client sees when the next is due', await r.getByText(new RegExp(`The next one is due on ${long(dueDate(addDays(wk, 7), 7)).split(' ').slice(0, 2).join(',? ')}`)).isVisible())

// 7. Phone views for the coach.
const ph = await page('coach', PHONE)
for (const [path, name] of [['invite', '6-invite-phone'], ['checkins?view=days', '7-by-day-phone'], ['calendar', '8-calendar-phone'], [`clients/${robin.id}?tab=account`, '9-account-phone']]) {
  await ph.goto(`${B}/coach/${ws}/${path}`, { waitUntil: 'networkidle' })
  await clean(ph, name.slice(2)); await shot(ph, name)
}

ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
console.log(results.some((x) => x.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close(); await db.end()
