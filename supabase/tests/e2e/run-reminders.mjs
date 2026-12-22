// Per-client reminder emails in a real browser: the coach picks daily and weekly reminders on the invite
// form, the choice carries over when the client joins, and the coach changes them on the client's Account
// tab, which also says when the client has switched reminder emails off themselves. Run after reset.sh.
// Invented people only. SHOTS=<dir> saves screenshots.
import { chromium } from 'playwright'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import pg from 'pg'
const require = createRequire(import.meta.url)
const AXE = require.resolve('axe-core/axe.min.js')
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const browser = await chromium.launch()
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
await db.query('update public.app_controls set email = false')
const DAILY = /each evening/, WEEKLY = /on their check-in day/

// 1. Invite form: weekly on and daily off by default; the coach picks daily only.
const c = await page('coach')
await c.goto(`${B}/coach/${ws}/invite`, { waitUntil: 'networkidle' })
ok('invite form shows both reminder choices', await c.getByRole('switch', { name: DAILY }).isVisible() && await c.getByRole('switch', { name: WEEKLY }).isVisible())
ok('defaults: daily off, weekly on', !(await c.getByRole('switch', { name: DAILY }).isChecked()) && await c.getByRole('switch', { name: WEEKLY }).isChecked())
ok('invite page has no serious accessibility issues', !(await axe(c)).length)
await c.getByRole('switch', { name: DAILY }).check()
await c.getByRole('switch', { name: WEEKLY }).uncheck()
await shot(c, 'reminders-invite')
await c.fill('#invite-email', 'rm-e2e-robin@example.com')
await c.getByRole('button', { name: 'Create invitation' }).click()
await c.locator('code').first().waitFor()
const link = (await c.locator('code').first().textContent()).trim().replace(/^https?:\/\/[^/]+/, B)
const inv = (await db.query("select remind_daily, remind_weekly from public.invitations where email = 'rm-e2e-robin@example.com'")).rows[0]
ok('invitation stores the choice', inv?.remind_daily === true && inv?.remind_weekly === false, JSON.stringify(inv))

// 2. Robin joins on a phone; the choice carries over.
const r = await page(null, { width: 390, height: 844 })
await r.goto(link, { waitUntil: 'networkidle' })
await r.fill('#email', 'rm-e2e-robin@example.com'); await r.getByRole('button', { name: 'Email me a code' }).click()
await r.fill('#code', '123456'); await r.getByRole('button', { name: 'Continue' }).click()
await r.fill('#new-password', 'kettle river lamp'); await r.getByRole('button', { name: 'Save and continue' }).click()
await r.fill('#name', 'Robin Example'); await r.check('#adult'); await r.check('#notice')
await r.getByRole('button', { name: 'Join' }).click()
await r.waitForURL(`**/c/${ws}`)
const robin = (await db.query("select id from public.client_profiles where display_name = 'Robin Example' and workspace_id = $1", [ws])).rows[0]?.id
const row = (await db.query('select daily, weekly from public.client_reminders where client_id = $1', [robin])).rows[0]
ok('joined client gets the reminders chosen on the invite', row?.daily === true && row?.weekly === false, JSON.stringify(row))

// 3. Account tab shows them and saves changes straight away.
await c.goto(`${B}/coach/${ws}/clients/${robin}?tab=account`, { waitUntil: 'networkidle' })
ok('Account tab has a Reminder emails panel', await c.getByRole('heading', { name: 'Reminder emails' }).isVisible())
ok('it shows the current choice', await c.getByRole('switch', { name: DAILY }).isChecked() && !(await c.getByRole('switch', { name: WEEKLY }).isChecked()))
await c.getByRole('switch', { name: WEEKLY }).check()
await c.getByText('Reminders saved for Robin Example').waitFor({ timeout: 10000 })
const row2 = (await db.query('select daily, weekly from public.client_reminders where client_id = $1', [robin])).rows[0]
ok('turning weekly on is saved', row2.daily === true && row2.weekly === true)
await c.getByRole('switch', { name: DAILY }).uncheck()
await new Promise((res) => setTimeout(res, 1500))
const row3 = (await db.query('select daily, weekly from public.client_reminders where client_id = $1', [robin])).rows[0]
ok('turning daily off is saved', row3.daily === false && row3.weekly === true)
const audit = (await db.query("select count(*)::int n from public.audit_log where workspace_id = $1 and action = 'reminders_set'", [ws])).rows[0].n
ok('changes are recorded in the audit log', audit >= 2, String(audit))
ok('no opt-out note while the client gets emails', (await c.getByText(/switched reminder emails off/).count()) === 0)

// 4. The client turns reminders off themselves: the coach is told, and their choice still wins.
const uid = (await db.query("select m.user_id from public.client_profiles cp join public.memberships m on m.id = cp.membership_id where cp.id = $1", [robin])).rows[0].user_id
await db.query('insert into public.email_preferences (user_id, reminders) values ($1, false) on conflict (user_id) do update set reminders = false', [uid])
await c.reload({ waitUntil: 'networkidle' })
ok('coach sees that the client opted out', await c.getByText('Robin Example has switched reminder emails off in their own settings').isVisible())
ok('Account tab has no serious accessibility issues', !(await axe(c)).length)
await shot(c, 'reminders-account')

// 5. Phone view of the coach's Account tab: boxes are easy to tap.
const cp = await page('coach', { width: 390, height: 844 })
await cp.goto(`${B}/coach/${ws}/clients/${robin}?tab=account`, { waitUntil: 'networkidle' })
const lab = await cp.locator('.reminderset .check').first().boundingBox()
ok('reminder choices fit on a phone', lab && lab.width <= 390 && lab.height >= 24, JSON.stringify(lab))
await shot(cp, 'reminders-account-phone')

// 6. Repeated saves update one row.
const other = (await db.query("select count(*)::int n from public.client_reminders where client_id = $1", [robin])).rows[0].n
ok('one settings row per client', other === 1)

ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
console.log(results.some((x) => x.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close(); await db.end()
