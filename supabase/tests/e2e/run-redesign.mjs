// Coach portal redesign in a real browser: sidebar, Settings area, Check-ins filters and table,
// review previous / next, empty states, and layouts at phone, tablet and desktop widths.
// Run after reset.sh. Invented people only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const shots = '/mnt/project-files/coachmetric/redesign'
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)

// ---- synthetic data: six clients, check-ins in every state ----
const today = (await db.query('select app.local_today($1)::text d', [ws])).rows[0].d
const wk = addDays(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7))
const owner = (await db.query("select id from public.memberships where workspace_id = $1 and role = 'owner'", [ws])).rows[0].id
const form = (await db.query("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
const ids = Object.fromEntries((await db.query('select display_name, id from public.client_profiles where workspace_id = $1', [ws])).rows.map((r) => [r.display_name, r.id]))
for (const n of ['Casey Example', 'Devon Example', 'Eden Example', 'Finley Example']) {
  const u = (await db.query('insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), $1, now()) returning id', [`${n.split(' ')[0].toLowerCase()}@example.com`])).rows[0].id
  const m = (await db.query("insert into public.memberships (workspace_id, user_id, role) values ($1, $2, 'client') returning id", [ws, u])).rows[0].id
  ids[n] = (await db.query('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1, $2, $3, now()) returning id', [ws, m, n])).rows[0].id
}
const ck = async (name, weeksAgo, hoursAgo, state) => {
  const id = (await db.query('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start, submitted_at) values ($1, $2, $3, $4, now() - make_interval(hours => $5)) returning id',
    [ws, ids[name], form, addDays(wk, -7 * weeksAgo), hoursAgo])).rows[0].id
  for (const k of (await db.query('select key from public.questionnaire_questions where questionnaire_id = $1', [form])).rows.map((r) => r.key)) {
    const o = (await db.query('select key from public.questionnaire_options where questionnaire_id = $1 and question_key = $2 order by position limit 1', [form, k])).rows[0]?.key
    if (o) await db.query('insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_key) values ($1, $2, $3, $4, $5)', [ws, id, form, k, o])
  }
  if (state === 'draft') await db.query("insert into public.review_drafts (checkin_id, workspace_id, updated_by, updated_at) values ($1, $2, $3, now() - interval '3 hours')", [id, ws, owner])
  if (state === 'read' || state === 'sent') await db.query('insert into public.checkin_reviews (checkin_id, workspace_id, reviewer_id, reviewed_at, acknowledged_at) values ($1, $2, $3, now() - make_interval(hours => $4), $5)',
    [id, ws, owner, hoursAgo - 9, state === 'read' ? new Date().toISOString() : null])
  return id
}
const C = {}
C.avery = await ck('Avery Example', 1, 6, 'pending')
C.casey = await ck('Casey Example', 1, 20, 'pending')
C.blake = await ck('Blake Example', 1, 70, 'pending') // over two days: overdue
C.devon = await ck('Devon Example', 1, 30, 'draft')
await ck('Avery Example', 2, 170, 'read')
await ck('Blake Example', 2, 180, 'sent')
await ck('Eden Example', 2, 175, 'read')
await ck('Casey Example', 2, 190, 'read')

const browser = await chromium.launch()
const session = async (vp, who = 'coach', scheme = 'light') => {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${who} console: ${m.text()}`) })
  return page
}
const q = await session({ width: 1440, height: 900 })
const go = (path) => q.goto(`${B}/coach/${ws}${path}`, { waitUntil: 'networkidle' })
const text = async (loc) => (await loc.textContent())?.replace(/\s+/g, ' ').trim() ?? ''
const rowNames = async () => (await q.locator('.dtable tbody tr td.first strong').allTextContents())

// 1. Sidebar: short, admin pages moved, counters, folding that persists.
await go('/checkins')
const navText = await text(q.locator('.side nav'))
ok('sidebar has no Billing or Data requests items', !navText.includes('Billing') && !navText.includes('Data requests'))
ok('Check-ins counter counts check-ins without a reply', (await text(q.locator('.nav a', { hasText: 'Check-ins' }).locator('.badge'))) === '4')
ok('account area is pinned at the bottom of the sidebar', await q.evaluate(() => {
  const me = document.querySelector('.side .me').getBoundingClientRect(); return Math.abs(me.bottom - window.innerHeight) < 2
}))
const coaching = q.locator('.navtitle', { hasText: 'Coaching' })
await coaching.click()
ok('folding a section hides its pages', (await coaching.getAttribute('aria-expanded')) === 'false' && !(await q.locator('.nav a', { hasText: 'Programmes' }).isVisible()))
await q.reload({ waitUntil: 'networkidle' })
ok('a folded section stays folded after reload', (await q.locator('.navtitle', { hasText: 'Coaching' }).getAttribute('aria-expanded')) === 'false')
await go('/exercises')
ok('a folded section still shows the page you are on', await q.locator('.nav a', { hasText: 'Exercises' }).isVisible() && !(await q.locator('.nav a', { hasText: 'Habits' }).isVisible()))
await q.locator('.navtitle', { hasText: 'Workspace' }).click()
ok('a folded section shows its total counter', /^\d+$/.test(await text(q.locator('.navtitle', { hasText: 'Workspace' }).locator('.badge'))))
await q.locator('.navtitle', { hasText: 'Workspace' }).click(); await q.locator('.navtitle', { hasText: 'Coaching' }).click()
ok('unfolding brings the pages back', await q.locator('.nav a', { hasText: 'Habits' }).isVisible() && await q.locator('.nav a', { hasText: 'Today' }).isVisible())
const activeBg = await q.locator('.nav a[aria-current=page]').evaluate((a) => [getComputedStyle(a).backgroundColor, getComputedStyle(a).outlineStyle])
ok('the current page has a soft background and no outline', activeBg[0] !== 'rgba(0, 0, 0, 0)' && activeBg[1] === 'none', activeBg.join(' '))

// 2. Settings area: admin pages under one heading with tabs.
await go('/billing')
ok('Billing sits inside Settings', (await q.locator('.nav a[aria-current=page]').textContent()).includes('Settings') && (await text(q.locator('.subnav a[aria-current=page]'))) === 'Billing')
await q.locator('.subnav a', { hasText: 'Data requests' }).click(); await q.waitForURL('**/requests')
ok('Data requests reachable from the Settings tabs', await q.getByText('No open requests').isVisible())
await q.locator('.subnav a', { hasText: 'General' }).click(); await q.waitForURL('**/settings')
ok('missed check-in emails moved to Settings', await q.getByText('Missed check-in alerts').isVisible())
await go('')
ok('Today no longer carries the email setting', !(await q.getByText('Missed check-in alerts').count()))

// 3. Check-ins: summary cards, tabs, table, badges.
await go('/checkins')
// One row of tabs carries the counts (no separate summary cards); To review includes drafts, Overdue is a flag inside it.
const stat = async (t) => text(q.locator('.stabs a').filter({ hasText: new RegExp(`^${t}`) }).locator('.tcount'))
ok('no duplicate summary cards', (await q.locator('.statcard').count()) === 0)
ok('tabs count each state', (await stat('To review')) === '4' && (await stat('Drafts')) === '1' && (await stat('Replied')) === '4' && (await stat('Not in yet')) === '2'
  && (await q.locator('#cklist .sbadge', { hasText: 'Overdue' }).count()) === 1 && (await q.locator('.stabs a', { hasText: 'Overdue' }).count()) === 0,
  [await stat('To review'), await stat('Drafts'), await stat('Replied'), await stat('Not in yet')].join(','))
ok('to review lists the longest wait first, drafts included', JSON.stringify(await rowNames()) === JSON.stringify(['Blake Example', 'Devon Example', 'Casey Example', 'Avery Example']), (await rowNames()).join(','))
ok('status badges say overdue and pending', (await text(q.locator('tr', { hasText: 'Blake Example' }).locator('.sbadge'))) === 'Overdue' && (await text(q.locator('tr', { hasText: 'Avery Example' }).locator('.sbadge'))) === 'Pending')
await q.screenshot({ path: `${shots}/47-coach-checkins.png` })
await q.selectOption('#ck-order', 'newest'); await q.waitForURL('**order=newest')
ok('order changes on its own when picked', (await rowNames())[0] === 'Avery Example')
await q.fill('#ck-q', 'cas'); await q.press('#ck-q', 'Enter'); await q.waitForURL('**q=cas**')
ok('search narrows the table and the cards', JSON.stringify(await rowNames()) === '["Casey Example"]' && (await stat('To review')) === '1')
await q.locator('.stabs a', { hasText: 'Replied' }).click(); await q.waitForURL('**view=reviewed**')
ok('tabs keep the search', q.url().includes('q=cas') && JSON.stringify(await rowNames()) === '["Casey Example"]')
await q.getByRole('link', { name: 'Clear filters' }).click(); await q.waitForURL((u) => !u.search.includes('q='))
ok('clear filters keeps the tab', q.url().includes('view=reviewed') && (await rowNames()).length === 4 && await q.getByText('Read by client').first().isVisible())
await go('/checkins?view=overdue')
ok('overdue tab', JSON.stringify(await rowNames()) === '["Blake Example"]')
await go('/checkins?view=drafts')
ok('drafts tab offers Resume', JSON.stringify(await rowNames()) === '["Devon Example"]' && await q.getByRole('link', { name: 'Resume' }).isVisible())
await go('/checkins?view=all&range=1')
ok("last week's range shows only that week", (await rowNames()).length === 4)
await go('/checkins?view=all')
ok('eight weeks shows everything', (await rowNames()).length === 8)
await go('/checkins?view=missing')
ok('not in yet lists who has not sent', JSON.stringify(await rowNames()) === '["Eden Example","Finley Example"]')
await go('/checkins?view=skips')
ok('skip requests: explained empty state', await q.getByRole('heading', { name: 'No skip requests' }).isVisible())
await go('/checkins?q=zz')
ok('no match: explained empty state with a way out', await q.getByText('No check-ins match').isVisible() && await q.getByRole('link', { name: 'Clear search' }).isVisible())

// 4. Review: previous / next through everything still waiting, oldest first (drafts included).
await go(`/review/${C.blake}`)
ok('review shows where you are in the queue', await q.getByText('1 of 4 waiting for a reply').isVisible())
ok('no previous on the first one', (await q.locator('.pager [aria-disabled=true]', { hasText: 'Previous' }).count()) === 1)
await q.locator('.pager a', { hasText: 'Next' }).click(); await q.waitForURL(`**/review/${C.devon}`)
ok('next opens the next waiting check-in', await q.getByText('2 of 4 waiting for a reply').isVisible())
await q.locator('.pager a', { hasText: 'Previous' }).click(); await q.waitForURL(`**/review/${C.blake}`)
ok('previous goes back', true)
await q.screenshot({ path: `${shots}/48-coach-review.png`, fullPage: true })
await q.locator('form.composer .group input[type=checkbox]').first().check()
await q.getByText(/Draft saved at/).waitFor({ timeout: 8000 })
ok('send-and-next is ticked by default', await q.locator('input.nextpick').isChecked())
await q.getByRole('button', { name: 'Send to client' }).click(); await q.waitForURL((u) => u.pathname.includes('/review/') && !u.pathname.endsWith(C.blake))
const sentBlake = (await db.query('select count(*)::int n from public.checkin_reviews where checkin_id = $1', [C.blake])).rows[0].n
ok('sending opens the next waiting check-in', sentBlake === 1 && q.url().endsWith(C.devon))
await go(`/review/${C.blake}`)
ok('a replied check-in offers the next waiting one', await q.getByRole('link', { name: /Next waiting check-in/ }).isVisible())

// 5. Empty states for a workspace with no clients.
const o = await session({ width: 1440, height: 900 }, 'other')
const otherWs = (await db.query("select w.id from public.workspaces w where w.name = 'Other Coaching Co'")).rows[0].id
await o.goto(`${B}/coach/${otherWs}/checkins`, { waitUntil: 'networkidle' })
ok('no clients: check-ins explains and offers an invite', await o.getByRole('heading', { name: 'No clients yet' }).isVisible() && await o.getByRole('link', { name: /Invite a client/ }).isVisible()
  && await o.getByText('standard questions').isVisible())
await o.goto(`${B}/coach/${otherWs}/clients`, { waitUntil: 'networkidle' })
ok('no clients: client list offers the first invite', await o.getByRole('link', { name: /Invite your first client/ }).isVisible())

// 6. Layouts: no sideways scrolling, the right navigation at each width, dark theme.
for (const [name, vp] of [['phone', { width: 390, height: 844 }], ['tablet', { width: 820, height: 1180 }], ['desktop', { width: 1440, height: 900 }]]) {
  const p = await session(vp)
  const bad = []
  for (const path of ['', '/checkins', '/checkins?view=reviewed', `/review/${C.casey}`, '/clients', '/settings', '/billing', '/calendar', '/exercises', '/invite', '/programmes', '/forms', '/habits', '/alerts']) {
    await p.goto(`${B}/coach/${ws}${path}`, { waitUntil: 'networkidle' })
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    if (wide > 1) bad.push(`${path || '/'} +${wide}px`)
  }
  ok(`${name}: no page scrolls sideways`, !bad.length, bad.join(', '))
  await p.goto(`${B}/coach/${ws}/checkins`, { waitUntil: 'networkidle' })
  const side = await p.locator('.side').evaluate((e) => getComputedStyle(e).position)
  ok(`${name}: ${name === 'phone' ? 'bottom bar' : 'sidebar'} navigation`, name === 'phone' ? side !== 'sticky' && await p.locator('.nav a', { hasText: 'Check-ins' }).isVisible() : side === 'sticky')
  await p.screenshot({ path: `${shots}/49-coach-checkins-${name}.png`, fullPage: true })
  await p.context().close()
}
const dark = await session({ width: 1440, height: 900 }, 'coach', 'dark')
await dark.goto(`${B}/coach/${ws}/checkins`, { waitUntil: 'networkidle' })
const lum = await dark.locator('.tablecard').evaluate((e) => { const m = getComputedStyle(e).backgroundColor.match(/\d+/g).map(Number); return (m[0] + m[1] + m[2]) / 3 })
ok('dark theme: cards are dark', lum < 60, String(lum))
await dark.screenshot({ path: `${shots}/50-coach-checkins-dark.png` })

console.log(results.join('\n'))
console.log(errors.length ? 'ERRORS: ' + errors.join('\n') : 'ERRORS: none')
await browser.close(); await db.end()
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
