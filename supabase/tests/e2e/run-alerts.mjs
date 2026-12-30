// CM18 in-app alerts in a real browser. Run after reset.sh. Invented people only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import { startCheckin, openPart } from './phone.mjs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const B = 'http://localhost:3000'
const shots = '/mnt/project-files/coachmetric/redesign'
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e', max: 2 })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const browser = await chromium.launch()
const open = async (who, width, scale = 1) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: scale })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); return p
}
const unreadFor = async (name) => (await db.query("select count(*)::int n from public.notifications n join public.memberships m on m.id = n.recipient_id join auth.users u on u.id = m.user_id where u.email = $1 and n.read_at is null", [name])).rows[0].n
const alertTexts = async (p) => (await p.locator('ul.alerts').first().locator('.alerttext > span').allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim())

// 1. Joining clients already alerted the coach; the list is newest first and the bell's badge matches.
const q = await open('coach', 1280, 2)
await q.goto(`${B}/coach/${ws}/alerts`, { waitUntil: 'networkidle' })
const first = await alertTexts(q)
const joined = (await db.query("select cp.display_name from public.notifications n join public.client_profiles cp on cp.id = n.client_id where n.workspace_id = $1 and n.kind = 'client_joined' order by n.created_at, n.id", [ws])).rows.map((r) => `Unread: ${r.display_name} accepted your invitation`)
const joinedShown = first.filter((t) => t.endsWith('accepted your invitation'))
ok('invitation acceptances listed newest first', joinedShown.length >= 2 && joinedShown.join('|') === [...joined].reverse().join('|'), joinedShown.slice(0, 3).join(' / '))
ok('alerts are not repeated in the sidebar', (await q.locator('.nav a', { hasText: 'Alerts' }).count()) === 0)
const bellBadge = () => q.getByRole('button', { name: /^Notifications/ }).locator('.badge')
const badge = await bellBadge().innerText()
ok('bell badge shows the unread count', Number(badge) === await unreadFor('e2e-coach@example.com'), badge)

// 2. Avery sends a check-in on a phone; the coach gets one alert for it, at the end of the unread list.
const c = await open('avery', 390, 2)
await c.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' })
await startCheckin(c)
const cf = c.locator('form', { has: c.getByRole('button', { name: 'Send to my coach' }) }).locator('fieldset')
for (let i = 0, n = await cf.count(); i < n; i++) await cf.nth(i).locator('label').first().click()
await c.getByRole('button', { name: 'Send to my coach' }).click()
await c.getByText(/Your check-in is with your coach|check-in (for .+ )?is done/).first().waitFor()
const cid = (await db.query("select k.id, k.week_start::text w from public.weekly_checkins k join public.client_profiles c on c.id = k.client_id where c.display_name = 'Avery Example' order by k.submitted_at desc limit 1")).rows[0]
const n = (await db.query("select count(*)::int n from public.notifications where kind = 'checkin_submitted' and subject_id = $1", [cid.id])).rows[0].n
ok('one alert per check-in, even though the older function also tried to write one', n === 1, String(n))
await q.reload({ waitUntil: 'networkidle' })
const after = await alertTexts(q)
ok('new check-in alert is first in the newest-first list', /^Unread: Avery Example sent their check-in for the week of /.test(after[0] ?? ''), after[0])
await q.screenshot({ path: `${shots}/45-coach-alerts.png` })

// 3. Opening goes to the review and marks it read; the check-in stays in the queue.
await q.getByRole('button', { name: /^Open: Avery Example sent their check-in/ }).click()
await q.waitForURL(`**/review/${cid.id}`)
ok('Open lands on that review', q.url().endsWith(`/review/${cid.id}`))
const st = (await db.query("select read_at is not null r from public.notifications where kind = 'checkin_submitted' and subject_id = $1", [cid.id])).rows[0].r
ok('opening marks the alert read', st === true)
await q.goto(`${B}/coach/${ws}/checkins`, { waitUntil: 'networkidle' })
ok('the check-in is still waiting for a reply', await q.getByRole('link', { name: /Avery Example/ }).first().isVisible())

// 4. Feedback reaches Avery as an alert with a bell count on the phone.
await q.getByRole('link', { name: /Avery Example/ }).first().click(); await q.waitForURL(`**/review/${cid.id}`)
await openPart(q, 'Saved replies'); await q.locator('form.composer .group input[type=checkbox]').first().check()
await q.getByText(/Draft saved at/).waitFor({ timeout: 8000 })
await q.getByRole('button', { name: 'Send to client' }).click(); await q.waitForURL((u) => u.pathname.endsWith('/checkins') || (u.pathname.includes('/review/') && !u.pathname.endsWith(cid.id)))
await c.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
ok('client bell shows a new alert', (await c.locator('.topbar [popovertarget=cm-notes]').getAttribute('aria-label')) === 'Notifications, 1 new')
await c.goto(`${B}/c/${ws}/alerts`, { waitUntil: 'networkidle' })
ok('client sees the feedback alert', (await alertTexts(c)).some((t) => t.startsWith('Unread: Your coach sent feedback on your check-in for the week of')))
await c.screenshot({ path: `${shots}/46-client-alerts-phone.png` })
await c.getByRole('button', { name: /^Open: Your coach sent feedback/ }).click(); await c.waitForURL(`**/c/${ws}/checkin`)
ok('feedback alert opens the check-in page', c.url().endsWith('/checkin'))
await c.waitForFunction(() => document.querySelector('.topbar [popovertarget=cm-notes]')?.getAttribute('aria-label') === 'Notifications', null, { timeout: 5000 }).catch(() => {})
ok('client bell clears after reading', (await c.locator('.topbar [popovertarget=cm-notes]').getAttribute('aria-label')) === 'Notifications')

// 5. Mark all as read.
await q.goto(`${B}/coach/${ws}/alerts`, { waitUntil: 'networkidle' })
await q.getByRole('button', { name: 'Mark all as read' }).click()
await q.getByText("You're up to date.").waitFor({ timeout: 8000 }).catch(() => {})
ok('mark all clears the badge', await unreadFor('e2e-coach@example.com') === 0 && (await bellBadge().count()) === 0)
ok('read alerts move to Earlier', (await q.getByRole('heading', { name: 'Earlier' }).count()) === 1 && await q.getByText("You're up to date.").isVisible())

// 6. Muting skip requests stops new ones for the coach only.
await q.getByText('Choose which alerts appear').click()
await q.getByLabel('A client asks to skip a check-in').uncheck()
await q.getByText(/^Saved: a client asks to skip a check-in won't show an alert\./).waitFor()
const blake = (await db.query("select id from public.client_profiles where display_name = 'Blake Example'")).rows[0].id
await db.query("insert into public.checkin_skip_requests (workspace_id, client_id, week_start, reason) values ($1, $2, date_trunc('week', now())::date, 'travel')", [ws, blake])
ok('muted kind makes no alert', (await db.query("select count(*)::int n from public.notifications where kind = 'skip_requested' and workspace_id = $1", [ws])).rows[0].n === 0)
await q.reload({ waitUntil: 'networkidle' }); await q.getByText('Choose which alerts appear').click()
ok('mute choice is kept after reload', !(await q.getByLabel('A client asks to skip a check-in').isChecked()) && await q.getByLabel('A client sends a check-in').isChecked())

// 7. A second business sees an empty, explained page and nothing of this one.
const o = await open('other', 1280)
const otherWs = (await db.query("select id from public.workspaces where name = 'Other Coaching Co'")).rows[0].id
await o.goto(`${B}/coach/${otherWs}/alerts`, { waitUntil: 'networkidle' })
ok('empty state explains what will appear', await o.getByText('No alerts yet.').isVisible() && await o.getByText(/a check-in stays there until you send feedback/).isVisible())
await o.goto(`${B}/coach/${ws}/alerts`, { waitUntil: 'networkidle' })
ok('other coach cannot open these alerts', await o.getByRole('heading', { name: 'Not found' }).isVisible())

// 8. Revoked access: the old alert link and the alerts page open nothing.
const avMember = (await db.query("select m.id from public.memberships m join auth.users u on u.id = m.user_id where u.email = 'e2e-avery@example.com'")).rows[0].id
await db.query("update public.memberships set status = 'removed', removed_at = now() where id = $1", [avMember])
await c.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' })
const blocked = await c.getByRole('heading', { name: 'Not found' }).isVisible() || !c.url().includes(`/c/${ws}/checkin`)
await c.goto(`${B}/c/${ws}/alerts`, { waitUntil: 'networkidle' })
const blocked2 = await c.getByRole('heading', { name: 'Not found' }).isVisible() || !c.url().includes(`/c/${ws}/alerts`)
ok('after removal the old link and the alerts page open nothing', blocked && blocked2, c.url())
await db.query("update public.memberships set status = 'active', removed_at = null where id = $1", [avMember])

// 9. Phone: coach bell in the top bar.
const ph = await open('coach', 390, 2)
await ph.goto(`${B}/coach/${ws}`, { waitUntil: 'networkidle' })
ok('coach phone top bar has the bell', await ph.locator('.topbar').getByRole('button', { name: /^Notifications/ }).isVisible())
ok('alerts page fits a phone', await (async () => { await ph.goto(`${B}/coach/${ws}/alerts`, { waitUntil: 'networkidle' }); return ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth) })())

await browser.close(); await db.end()
console.log(results.join('\n')); console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
process.exit(results.some((x) => x.startsWith('FAIL')) || errors.length ? 1 : 0)
