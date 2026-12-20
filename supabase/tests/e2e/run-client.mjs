// Client portal on a phone: the coach's frame in its client form (tab bar + More sheet, no search or shortcuts),
// the daily check-in on Today (day strip, big fields, 1-5 buttons, live count), the Check-in page's daily status,
// Train, Progress cards and periods, and every client page at 360 px in light and dark without sideways scrolling.
// Run after reset.sh. Invented people only. SHOTS=<dir> saves screenshots there.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)

const browser = await chromium.launch()
const page = async (who, vp = { width: 390, height: 844 }, scheme = 'light') => {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: vp.width < 768 })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
  return p
}
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
const shot = async (p, name, full = true) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full }) }
const go = (p, path) => p.goto(`${B}/c/${ws}${path}`, { waitUntil: 'networkidle' })

// Three weeks of history for Avery (every fifth day left empty) so the strip and charts have something to show.
const avery = (await db.query("select id from public.client_profiles where display_name = 'Avery Example'")).rows[0].id
const c = await db.connect()
try {
  await c.query('set session_replication_role = replica')
  await c.query(`insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value)
    select $1, $2, k, (current_date - g)::date,
      case k when 'steps' then 6000 + ((g * 1371) % 6000) when 'sleep_hours' then 6 + ((g * 7) % 20) / 10.0 when 'energy' then 2 + (g % 4) else 1 + (g % 5) end
    from generate_series(1, 27) g, unnest(array['steps', 'sleep_hours', 'energy', 'hunger']) k where g % 5 <> 0
    on conflict do nothing`, [ws, avery])
} finally { await c.query('set session_replication_role = origin'); c.release() }

// 1. The frame on a phone.
const p = await page('avery')
await go(p, '')
const tabs = await p.locator('nav[aria-label=Main] a.m').evaluateAll((as) => as.filter((a) => a.getClientRects().length).map((a) => a.textContent.trim()))
ok('phone tab bar: Today, Train, Check-in, Progress, then More', JSON.stringify(tabs) === JSON.stringify(['Today', 'Train', 'Check-in', 'Progress']) && await p.locator('.navmore').isVisible(), tabs.join(', '))
ok('no search or keyboard shortcuts for clients', !(await p.locator('.tsearch:visible, .tb-keys, .tb-phone[aria-label=Search]').count()))
await p.locator('.navmore').click()
const more = await p.locator('#cm-more .mitem').allInnerTexts()
ok('More sheet holds Board, Alerts, Settings and Help', ['Board', 'Alerts', 'Settings', 'Help'].every((t) => more.some((m) => m.includes(t))), more.join(' | '))
await shot(p, 'c1-more-sheet', false)
await p.keyboard.press('Escape')
await p.locator('.tb-phone[popovertarget=cm-account]').click()
ok('account menu offers light and dark', await p.locator('#cm-account').getByRole('button', { name: 'Dark' }).isVisible())
await p.keyboard.press('Escape')

// 2. Daily log on Today.
ok('Today opens with a quiet date control and one main action', await p.locator('header.hdate h1').innerText() === 'Today' && (await p.locator('.hero .btn, .hero a.btn').count()) === 1)
ok('the daily log is on Today', await p.getByRole('heading', { name: 'Log today' }).isVisible())
const strip = p.locator('nav.daypick a')
ok('seven days in the strip, today chosen', (await strip.count()) === 7 && (await strip.last().getAttribute('aria-current')) === 'date')
ok('a fully logged day says so', /everything logged/.test(await strip.nth(5).getAttribute('aria-label')))
const sizes = await p.locator('.scalebtns span, .numfield input, .taskrow, nav.daypick a').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))
ok('tap targets are at least 44 px tall', sizes.every((h) => h >= 44), `smallest ${Math.min(...sizes).toFixed(0)}`)
const before = await p.locator('.dcicount b').innerText()
await p.locator('fieldset', { hasText: 'Energy' }).getByText('3', { exact: true }).click()
await p.getByText('Saved').first().waitFor()
await p.fill('#m-steps', '8421'); await p.locator('#m-steps').blur(); await p.waitForFunction(() => document.querySelectorAll('.dmetric .status span').length && [...document.querySelectorAll('.dmetric .status span')].filter((s) => s.textContent === 'Saved').length >= 2)
ok('the count goes up as fields save', Number(await p.locator('.dcicount b').innerText()) === Number(before) + 2, `${before} -> ${await p.locator('.dcicount b').innerText()}`)
const saved = (await db.query("select metric_key, value from public.metric_observations where client_id = $1 and local_date = current_date order by metric_key", [avery])).rows
ok('both entries are stored for today', saved.length === 2 && saved.some((r) => r.metric_key === 'steps' && Number(r.value) === 8421))
await shot(p, 'c2-today')
await strip.nth(4).click(); await p.waitForURL(/date=/); await p.waitForLoadState('networkidle')
ok('tapping a day opens that day', (await p.locator('nav.daypick a[aria-current=date]').count()) === 1 && (await p.inputValue('#m-steps')) !== '' && await p.getByText(/You can fill in or fix the last 30 days/).isVisible())
ok('Today has no sideways scroll', await noOverflow(p))

// 3. Check-in page shows today's daily status above the weekly form.
await go(p, '/checkin')
ok('Check-in shows the daily status', await p.locator('.taskrow', { hasText: 'Daily log' }).getByText('2 of 4 logged today').isVisible())
ok('the weekly form is still here', await p.getByRole('button', { name: 'Send to my coach' }).isVisible())
await shot(p, 'c3-checkin')

// 4. Progress: one card per measure, a period switch, the weekly tables kept underneath.
await go(p, '/progress')
const cards = await p.locator('.pgrid .pcard').allInnerTexts()
ok('progress cards for steps, sleep, energy and hunger', ['Steps', 'Sleep', 'Energy', 'Hunger'].every((t) => cards.some((c) => c.startsWith(t))), cards.map((c) => c.split('\n')[0]).join(', '))
ok('cards show a figure and a sparkline', (await p.locator('.pgrid .pcard svg').count()) >= 4)
await p.getByRole('link', { name: 'last 90 days' }).click(); await p.waitForURL(/p=90/); await p.waitForLoadState('networkidle')
ok('period switch', (await p.getByRole('link', { name: 'last 90 days' }).getAttribute('aria-current')) === 'page')
ok('the old range links still work', (await (await p.goto(`${B}/c/${ws}/progress?range=12`)).status()) === 200)
await p.locator('details.weeksum summary').click()
ok('weekly table kept underneath', await p.getByRole('heading', { name: 'Weekly averages' }).isVisible())
await shot(p, 'c4-progress')

// 5. Every page at 360 px, light and dark: no sideways scroll, one h1.
for (const scheme of ['light', 'dark']) {
  const q = await page('blake', { width: 360, height: 760 }, scheme)
  const bad = []
  for (const path of ['', '/train', '/checkin', '/progress', '/board', '/alerts', '/settings', '/help']) {
    await go(q, path)
    if (!(await noOverflow(q))) bad.push(`${path || '/'} overflows`)
    if ((await q.locator('main h1').count()) !== 1) bad.push(`${path || '/'} h1s`)
  }
  ok(`all client pages fit a 360 px phone (${scheme})`, !bad.length, bad.join(', '))
  if (scheme === 'dark') { await go(q, ''); await shot(q, 'c5-today-dark') }
  await go(q, '/train')
  if (scheme === 'light') { ok('empty Train shows an empty state', await q.locator('.emptystate').first().isVisible()); await shot(q, 'c6-train-empty') }
}

// 6. Desktop keeps the sidebar and a readable column.
const d = await page('avery', { width: 1280, height: 860 })
await go(d, '')
ok('desktop shows the sidebar with every page', await d.locator('aside.side').isVisible() && await d.locator('aside.side').getByRole('link', { name: 'Board' }).isVisible())
const w = await d.locator('main').evaluate((m) => m.getBoundingClientRect().width)
// Same full-width frame as the coach portal; Today splits into two columns instead of one narrow strip.
ok('desktop content uses the full width, like the coach portal', w >= 960, `${Math.round(w)} px`)
ok('desktop Today has two columns', await d.locator('.cside').evaluate((e) => getComputedStyle(e).display === 'grid'))
await shot(d, 'c7-today-desktop', false)

ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
console.log(results.some((r) => r.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close(); await db.end()
