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

// 10. New message: the coach starts a conversation with a client whose messages are off, from the page or the New menu.
const blake = (await db.query("select id from public.client_profiles where display_name = 'Blake Example'")).rows[0].id
const people = (await db.query('select count(*)::int n from public.client_profiles where workspace_id = $1 and archived_at is null', [ws])).rows[0].n
await c.goto(`${B}/coach/${ws}/messages`, { waitUntil: 'networkidle' })
await shot(c, 'm5-coach-messages')
await c.locator('.pagehead').getByRole('link', { name: 'New message' }).click()
await c.waitForURL('**/messages/new')
await c.locator('#nm-search').waitFor()
ok('New message lists every active client', (await c.locator('.newmsgpick .thread').count()) === Math.min(people, 50), String(people))
const axp = await axe(c)
ok('client picker: no serious accessibility problems', !axp.length, axp.join(' ; '))
await shot(c, 'm6-new-message-pick')
await c.locator('#nm-search').fill('zzz')
ok('a name nobody has says so', await c.getByText('No active client matches').isVisible())
await c.locator('#nm-search').fill('example bla')
ok('searching narrows the list', (await c.locator('.newmsgpick .thread').count()) === 1)
await c.keyboard.press('Enter')
await c.locator('#nm-text').waitFor()
await c.waitForFunction(() => document.activeElement?.id === 'nm-text')
ok('it says sending turns messages on', await c.getByText('Sending turns messages on for Blake Example').isVisible())
ok('nothing is turned on until it is sent', !(await db.query('select 1 from public.message_threads where client_id = $1 and enabled', [blake])).rows.length)
ok('an empty message cannot be sent', await c.getByRole('button', { name: 'Send message' }).isDisabled())
await c.locator('#nm-text').fill('Hi Blake, welcome aboard.')
await c.getByRole('button', { name: 'Change client' }).click()
await c.locator('#nm-search').fill('blake')
await c.locator('.newmsgpick .thread').click()
ok('changing the client keeps what was typed', (await c.locator('#nm-text').inputValue()) === 'Hi Blake, welcome aboard.')
const axf = await axe(c)
ok('new message form: no serious accessibility problems', !axf.length, axf.join(' ; '))
await shot(c, 'm7-new-message-write')
await c.getByRole('button', { name: 'Send message' }).click()
await c.waitForURL(`**/messages/${blake}`)
await c.locator('.bubble.mine').first().waitFor()
ok('sending opens the conversation with the message in it', (await c.locator('.bubble.mine').count()) === 1 && await c.locator('#cm-msg').isVisible())
await b.goto(`${B}/c/${ws}/messages`, { waitUntil: 'networkidle' })
ok('the client gets it and can reply', (await b.locator('.bubble').innerText()).includes('welcome aboard') && await b.locator('#cm-msg').isVisible())
await shot(b, 'm8-client-received')

await c.locator('.topbar .tb-new').click()
await c.locator('#cm-new').getByRole('link', { name: 'New message' }).click()
await c.waitForURL('**/messages/new')
ok('the New menu has New message too', true)

// 11. A message that can't be sent (here: the hourly limit) leaves messages off, and keeps the text.
await db.query('update public.message_threads set enabled = false where client_id = $1', [blake])
await db.query(`create function public.e2e_block() returns trigger language plpgsql as $$ begin raise exception 'rate_limited' using errcode = 'P0001'; end $$`)
await db.query('create trigger e2e_block before insert on public.messages for each row execute function public.e2e_block()')
const m = await page('coach')
await m.goto(`${B}/coach/${ws}/messages`, { waitUntil: 'networkidle' })
await m.locator('.pagehead').getByRole('link', { name: 'New message' }).tap()
await m.waitForURL('**/messages/new')
ok('New message opens on a phone, with no sideways scrolling', await m.evaluate(() => document.documentElement.scrollWidth <= 391))
await m.locator('#nm-search').waitFor()
await shot(m, 'm9-phone-pick')
await m.locator('.newmsgpick .thread').filter({ hasText: 'Blake Example' }).click()
await m.locator('#nm-text').fill('Second try')
await shot(m, 'm10-phone-write')
await m.getByRole('button', { name: 'Send message' }).click()
await m.locator('.newmsgform .error').waitFor()
const offAgain = (await db.query('select enabled from public.message_threads where client_id = $1', [blake])).rows[0].enabled
ok('a failed send leaves messages off and keeps the text', offAgain === false && (await m.locator('#nm-text').inputValue()) === 'Second try')
await db.query('drop trigger e2e_block on public.messages')
await db.query('drop function public.e2e_block()')

// 12. A long conversation on a phone: it opens at the newest message with the message box above the tab bar, a swipe
// over the messages scrolls the page, and sending keeps both in view.
await db.query('update public.message_threads set enabled = true where client_id = $1', [avery])
await db.query(`insert into public.messages (workspace_id, client_id, from_coach, sender_id, body, created_at)
  select $1, $2, i % 2 = 0, (select sender_id from public.messages where client_id = $2 and from_coach limit 1), 'Earlier message ' || i, now() - (31 - i) * interval '5 hours' from generate_series(1, 30) i`, [ws, avery])
for (const who of ['coach', 'avery']) for (const vp of [{ width: 440, height: 720 }, { width: 375, height: 560 }]) {
  const at = `${who === 'coach' ? 'coach' : 'client'} ${vp.width}x${vp.height}`
  const p = await page(who, vp)
  const place = () => p.evaluate(() => {
    const r = (s) => [...document.querySelectorAll(s)].at(-1).getBoundingClientRect()
    const nav = r('.nav').top, box = r('.chat .composer'), last = r('.bubble')
    const send = r('.sendbtn'), hit = document.elementFromPoint(send.x + send.width / 2, send.y + send.height / 2)
    return { ok: box.bottom <= nav + 1 && last.bottom <= box.top + 1 && last.top >= 0 && !!hit?.closest('.sendbtn'), y: scrollY, boxUp: box.bottom <= nav + 1, text: JSON.stringify({ nav, box: [box.top, box.bottom], last: [last.top, last.bottom] }) }
  })
  if (who === 'coach') { // arrive the way a person does, from the list
    await p.goto(`${B}/coach/${ws}/messages`, { waitUntil: 'networkidle' })
    await p.locator('.thread').filter({ hasText: 'Avery Example' }).tap()
    await p.waitForURL(`**/messages/${avery}`)
  } else await p.goto(`${B}/c/${ws}/messages`, { waitUntil: 'networkidle' })
  await p.locator('#cm-msg').waitFor(); await p.waitForTimeout(500)
  const open = await place()
  ok(`${at}: opens at the newest message with the message box in reach`, open.ok, open.text)
  await shot(p, `m12-${at.replace(' ', '-')}`)
  const touch = await p.context().newCDPSession(p)
  const swipe = async (dy) => {
    const x = Math.round(vp.width / 2), from = Math.round(vp.height * (dy > 0 ? .3 : .75)), steps = 10
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from }] })
    for (let i = 1; i <= steps; i++) { await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: from + dy * i / steps }] }); await p.waitForTimeout(16) }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await swipe(220); await p.waitForTimeout(300)
  const up = await place()
  ok(`${at}: swiping over the messages scrolls the page, message box stays`, up.y < open.y - 100 && up.boxUp, `${open.y} to ${up.y}`)
  for (let i = 0; i < 4; i++) await swipe(-220)
  await p.waitForTimeout(300)
  const bottom = await p.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 2)
  ok(`${at}: a swipe reaches the bottom of the page`, bottom)
  await p.locator('#cm-msg').fill('Sent from a phone')
  await p.locator('.sendbtn').tap()
  await p.waitForFunction(() => document.querySelector('#cm-msg').value === ''); await p.waitForTimeout(900)
  const sent = await place()
  ok(`${at}: after sending, the new message and the message box are both in view`, sent.ok, sent.text)
  await p.context().close()
}

ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
console.log(results.some((x) => x.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close(); await db.end()
