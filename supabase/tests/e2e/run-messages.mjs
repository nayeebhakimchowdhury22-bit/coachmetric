// Direct messages (CM16) in a real browser: off until the coach turns it on, then the coach and a client
// write to each other on a phone and a desktop, new messages arrive without reloading, alerts and badges
// clear when read, text is never treated as markup, hours show at the top, and turning it off stops new
// messages while keeping the old ones. Run after reset.sh. Invented people only. SHOTS=<dir> saves screenshots.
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
const page = async (who, vp = { width: 390, height: 844 }, scheme = 'light') => {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: vp.width < 768, bypassCSP: true })
  if (who) await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('dialog', (d) => { errors.push(`dialog: ${d.message()}`); d.dismiss() })
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(`console: ${m.text()}`) })
  return p
}
const shot = async (p, name, full = false) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full }) }
const axe = async (p) => {
  await p.addScriptTag({ path: AXE })
  return p.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const out = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })
    return out.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`)
  })
}
const avery = (await db.query("select id from public.client_profiles where display_name = 'Avery Example'")).rows[0].id

// 1. Off by default: the client sees a plain note and no messages button.
const a = await page('avery')
await a.goto(`${B}/c/${ws}/messages`, { waitUntil: 'networkidle' })
ok('off until the coach turns it on', await a.getByRole('heading', { name: "Messages aren't on yet" }).isVisible())
ok('no messages button in the top bar while off', (await a.locator('.topbar .tb-msg').count()) === 0)

// 2. The coach turns it on for one client and writes first.
const c = await page('coach', { width: 1280, height: 900 })
await c.goto(`${B}/coach/${ws}/messages`, { waitUntil: 'networkidle' })
ok('coach Messages page lists no conversations yet', await c.getByRole('heading', { name: 'No conversations yet' }).isVisible())
ok('Messages sits in the coach sidebar', await c.locator(`nav a[href="/coach/${ws}/messages"]`).first().isVisible())
await c.locator('#cm-start').selectOption(avery)
await c.getByRole('button', { name: 'Turn on and open' }).click()
await c.waitForURL(`**/coach/${ws}/messages/${avery}`)
await c.locator('#cm-msg').waitFor()
ok('turning on opens the conversation with a message box', await c.getByLabel('Message to Avery Example').isVisible())
await c.locator('#cm-msg').fill('Hi Avery, how did the week go? The plan is at https://example.com/plan.')
await c.getByRole('button', { name: 'Send' }).click()
await c.locator('.bubble.mine').first().waitFor({ timeout: 10000 })
ok('the coach sees their message straight away', (await c.locator('.bubble.mine').count()) === 1 && (await c.locator('#cm-msg').inputValue()) === '')
const link = c.locator('.bubble a').first()
ok('web links become safe links', (await link.getAttribute('href')) === 'https://example.com/plan' && /noopener/.test(await link.getAttribute('rel')) && (await link.getAttribute('target')) === '_blank')
const stored = (await db.query('select from_coach, body from public.messages where client_id = $1', [avery])).rows
ok('stored once, from the coach', stored.length === 1 && stored[0].from_coach)
const audit = (await db.query("select count(*)::int n from public.audit_log where workspace_id = $1 and action = 'messaging_on'", [ws])).rows[0].n
ok('turning on is recorded in the audit log', audit >= 1)

// 3. The client is told: Today, the top bar and an alert.
await a.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
ok('Today says there is a new message', await a.getByRole('link', { name: /New message from your coach/ }).isVisible())
ok('top bar shows Messages with 1 new', await a.locator('.topbar .tb-msg').filter({ hasText: 'Messages, 1 new' }).isVisible())
const alert = (await db.query("select count(*)::int n from public.notifications where kind = 'message_received' and client_id = $1 and read_at is null", [avery])).rows[0].n
ok('one alert for the client', alert === 1)
await a.locator('.topbar .tb-msg').click()
await a.waitForURL(`**/c/${ws}/messages`)
await a.locator('.bubble').first().waitFor()
ok('the client reads it', (await a.locator('.bubble:not(.mine)').count()) === 1)
const alertAfter = (await db.query("select count(*)::int n from public.notifications where kind = 'message_received' and client_id = $1 and read_at is null", [avery])).rows[0].n
ok('opening the conversation clears the alert', alertAfter === 0)
const box = await a.locator('#cm-msg').boundingBox(), send = await a.locator('.sendbtn').boundingBox()
ok('message box and send button are easy to tap', box.height >= 44 && send.height >= 44 && send.width >= 44, `${box.height} / ${send.width}x${send.height}`)
ok('message box text is 16px, so phones do not zoom', (await a.locator('#cm-msg').evaluate((e) => getComputedStyle(e).fontSize)) === '16px')

// 4. The client replies, including text that looks like markup; the open coach page picks it up by itself.
await a.locator('#cm-msg').fill('Good week! <img src=x onerror=alert(1)> javascript:alert(1)\nSecond line')
await a.getByRole('button', { name: 'Send' }).click()
await a.locator('.bubble.mine').first().waitFor({ timeout: 10000 })
ok('markup is shown as text', (await a.locator('.bubble img').count()) === 0 && (await a.locator('.bubble.mine p').innerText()).includes('<img src=x onerror=alert(1)>'))
ok('only http(s) addresses are linked', (await a.locator('.bubble.mine a').count()) === 0)
await shot(a, 'm1-client-chat')
await c.waitForFunction(() => document.querySelectorAll('.bubble:not(.mine)').length === 1, null, { timeout: 25000 })
ok('the coach sees the reply without reloading', true)
await c.waitForTimeout(500)
const coachRead = (await db.query('select coach_read_at >= last_message_at ok from public.message_threads where client_id = $1', [avery])).rows[0].ok
ok('a reply that arrives on screen counts as read', coachRead)
await shot(c, 'm2-coach-chat')

// 5. Coach list and badge.
await db.query("update public.message_threads set coach_read_at = now() - interval '1 hour' where client_id = $1", [avery])
await c.goto(`${B}/coach/${ws}/messages`, { waitUntil: 'networkidle' })
ok('the list shows the client with the latest message', await c.locator('.thread.unread').filter({ hasText: 'Avery Example' }).filter({ hasText: 'Good week!' }).isVisible())
ok('the sidebar shows an unread badge', await c.locator(`nav a[href="/coach/${ws}/messages"] .badge`).first().isVisible())
await c.goto(`${B}/coach/${ws}/messages?view=unread`, { waitUntil: 'networkidle' })
ok('Unread filter shows it', (await c.locator('.thread').count()) === 1)
await c.locator('.thread').first().click()
await c.waitForURL(`**/messages/${avery}`)
await c.goto(`${B}/coach/${ws}/messages?view=unread`, { waitUntil: 'networkidle' })
ok('opening it clears unread', await c.getByRole('heading', { name: 'All caught up' }).isVisible())

// 6. Another client sees nothing of it.
const b = await page('blake')
await b.goto(`${B}/c/${ws}/messages`, { waitUntil: 'networkidle' })
ok("another client can't see the conversation", (await b.locator('.bubble').count()) === 0 && await b.getByRole('heading', { name: "Messages aren't on yet" }).isVisible())
const other = await page('other', { width: 1280, height: 900 })
const r = await other.goto(`${B}/coach/${ws}/messages/${avery}`)
ok("another workspace's coach can't open it", r.status() === 404 || await other.getByRole('heading', { name: /not found/i }).isVisible())

// 7. Hours and reply time show on the client's side.
await c.goto(`${B}/coach/${ws}/settings`, { waitUntil: 'networkidle' })
await c.locator('#msg-hours').fill('Weekdays 9am to 5pm')
await c.locator('#msg-reply').selectOption('24')
await c.getByRole('button', { name: 'Save message settings' }).click()
await c.getByText('Message settings saved.').waitFor()
await a.goto(`${B}/c/${ws}/messages`, { waitUntil: 'networkidle' })
ok('client sees the coach hours and reply time', (await a.locator('.chathours').innerText()).includes('Weekdays 9am to 5pm') && (await a.locator('.chathours').innerText()).includes('Usually replies within a day'))
const ax = await axe(a)
ok('client conversation: no serious accessibility problems', !ax.length, ax.join(' ; '))
await shot(a, 'm3-client-hours')
const dark = await page('avery', { width: 360, height: 780 }, 'dark')
await dark.goto(`${B}/c/${ws}/messages`, { waitUntil: 'networkidle' })
const axd = await axe(dark)
ok('dark phone: no serious accessibility problems', !axd.length, axd.join(' ; '))
ok('no sideways scrolling at 360px', await dark.evaluate(() => document.documentElement.scrollWidth <= 361))
await shot(dark, 'm4-client-dark')

// 8. Turning it off stops new messages and keeps the old ones.
await c.goto(`${B}/coach/${ws}/clients/${avery}?tab=account`, { waitUntil: 'networkidle' })
await c.getByRole('switch', { name: 'Messages with Avery Example' }).uncheck()
await c.waitForFunction(() => !document.querySelector('[role=switch]').checked && !document.querySelector('[role=switch]').disabled)
await c.waitForTimeout(400)
const enabled = (await db.query('select enabled from public.message_threads where client_id = $1', [avery])).rows[0].enabled
ok('the switch on the profile turns it off', enabled === false)
await a.goto(`${B}/c/${ws}/messages`, { waitUntil: 'networkidle' })
ok('client keeps the history but has no message box', (await a.locator('.bubble').count()) === 2 && (await a.locator('#cm-msg').count()) === 0 && await a.locator('.chatclosed').isVisible())
const sendOff = await db.query('select count(*)::int n from public.messages where client_id = $1', [avery])
ok('nothing new was written', sendOff.rows[0].n === 2)

// 9. Their data download includes the messages.
const ex = await c.request.get(`${B}/coach/${ws}/clients/${avery}/export`)
const data = JSON.parse(await ex.text())
const msgs = data.messages ?? data.data?.messages ?? []
ok('data download includes the messages', Array.isArray(msgs) && msgs.length === 2 && msgs[0].from === 'coach' && msgs[1].from === 'you', JSON.stringify(Object.keys(data)).slice(0, 120))

ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
console.log(results.some((x) => x.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close(); await db.end()
