// Emails about new messages (migration 0044), through the real app: a message emails the other person at the
// next every-minute job run (called here by hand) once 25 seconds have passed, both ways, but not while they have the conversation open; and each person can switch them off.
// The app and this script need CRON_SECRET; the app also needs RESEND_API_KEY=re_anything and EMAIL_FROM, and must be started with
// NODE_OPTIONS="--import <a script that appends api.resend.com request bodies to /tmp/sent.jsonl>", so nothing is
// really sent; job_tokens needs the digest of CRON_SECRET. Run after reset.sh. Takes about 90 seconds.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000', wait = (ms) => new Promise((r) => setTimeout(r, ms))
const results = [], ok = (n, c, x = '') => results.push(`${c ? 'PASS' : 'FAIL'} ${n}${x ? ' — ' + x : ''}`)
// 25 seconds held in the database, then the scheduled job, as Vercel Cron calls it.
const job = async () => { await wait(26000); const r = await fetch(`${B}/api/jobs/email?run=waiting`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } }); if (!r.ok) throw new Error(`job ${r.status}`) }
const sent = () => fs.existsSync('/tmp/sent.jsonl') ? fs.readFileSync('/tmp/sent.jsonl', 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
const browser = await chromium.launch()
const page = async (who) => { const c = await browser.newContext(); await c.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }]); return c.newPage() }
const { id, email } = (await db.query("select cp.id, u.email from public.client_profiles cp join public.memberships m on m.id = cp.membership_id join auth.users u on u.id = m.user_id where cp.display_name = 'Avery Example'")).rows[0]
await db.query('insert into public.message_threads (client_id, workspace_id, enabled) values ($1, $2, true) on conflict (client_id) do update set enabled = true', [id, ws])
const say = async (p, text) => { await p.locator('textarea').fill(text); await p.locator('textarea').press('Control+Enter'); const b = p.getByRole('button', { name: 'Send', exact: true }); if (await b.isEnabled().catch(() => false)) await b.click(); await p.getByText(text).first().waitFor() }

const coach = await page('coach'), avery = await page('avery')
await coach.goto(`${B}/coach/${ws}/messages/${id}`)
await say(coach, 'Secret plan one')
await job()
let m = sent()
ok('the client is emailed once', m.length === 1 && m[0].to[0] === email, JSON.stringify(m.map((x) => [x.to, x.subject])))
ok('branded, and without the message', !!m[0]?.html.includes('/icons/icon-192.png') && !JSON.stringify(m).includes('Secret plan'))
await avery.goto(new URL(m[0].text.match(/http\S+/)[0]).href)
ok('its link opens the conversation', await avery.getByText('Secret plan one').first().waitFor({ timeout: 10000 }).then(() => true, () => false))
await say(coach, 'Seen live')
await job()
ok('no email while the conversation is open', sent().length === 1)
await coach.goto(`${B}/coach/${ws}/settings`)
await avery.goto(`${B}/c/${ws}/settings`)
await avery.getByLabel('Messages, check-in replies and the noticeboard').uncheck()
await avery.getByText('Saved.').first().waitFor()
await avery.goto(`${B}/c/${ws}/messages`)
await say(avery, 'A reply')
await avery.goto(`${B}/c/${ws}/settings`)
ok('the switch is remembered', !(await avery.getByLabel('Messages, check-in replies and the noticeboard').isChecked()))
await job()
m = sent()
ok('the coach is emailed about a reply, with no client name', m.length === 2 && m[1].subject === 'A client sent you a message on CoachMetric' && !JSON.stringify(m[1]).includes('Avery'), m.at(-1)?.subject)
// Unsubscribing from the email, signed out: opening the link asks first, the button does it, and so does the mail app's own button.
const updates = async () => (await db.query("select p.updates from public.email_preferences p join public.memberships m on m.user_id = p.user_id where m.role = 'owner' and m.workspace_id = $1", [ws])).rows[0]?.updates ?? true
const link = m[1].text.match(/Unsubscribe from these emails: (\S+)/)?.[1] ?? '', oneClick = (m[1].headers?.['List-Unsubscribe'] ?? '').slice(1, -1)
const out = await (await browser.newContext()).newPage()
await out.goto(link)
ok('opening the unsubscribe link changes nothing yet', await updates() === true && await out.getByRole('heading', { name: 'Unsubscribe?' }).isVisible())
await out.getByRole('button', { name: 'Unsubscribe' }).click()
ok('its button switches the emails off without signing in', await out.getByRole('heading', { name: 'You’re unsubscribed' }).waitFor({ timeout: 10000 }).then(() => true, () => false) && await updates() === false)
await db.query('update public.email_preferences set updates = true')
await fetch(oneClick)
ok('a link checker opening the one-click address changes nothing', await updates() === true)
const post = (u) => fetch(u, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' })
ok('a changed link is refused', (await post(oneClick.replace('.updates.', '.reminders.'))).status === 400 && await updates() === true)
ok('the mail app button works', (await post(oneClick)).status === 200 && await updates() === false)
const q = (await db.query("select count(*)::int n from public.email_outbox where status = 'accepted' and kind = 'message_received'")).rows[0].n
ok('both recorded as accepted', q === 2, String(q))
console.log(results.join('\n'))
await browser.close(); await db.end()
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
