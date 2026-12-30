// Client directory, preview panel and client profile in a real browser, on a synthetic roster of 152
// clients: status tabs, search, filters, sorting, grouping, table and card views, pages of 50, keyboard,
// preview from the list and from Today, profile header, tabs and charts, phone layout, dark mode and load
// time. Run after reset.sh. Invented people and values only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
import { seedRoster } from './seed-roster.mjs'
import { openPart } from './phone.mjs'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const shots = '/mnt/project-files/coachmetric/redesign'
fs.mkdirSync(shots, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const { today } = await seedRoster(db, ws, 150)
const one = async (sql, p) => (await db.query(sql, p)).rows[0]
const n = async (sql, p) => Number(Object.values((await db.query(sql, p)).rows[0])[0])

const browser = await chromium.launch()
const session = async (vp, scheme = 'light') => {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, reducedMotion: 'reduce' })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.coach, domain: 'localhost', path: '/' }])
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
  return page
}
const q = await session({ width: 1440, height: 900 })
const go = (p, path) => p.goto(`${B}/coach/${ws}${path}`, { waitUntil: 'networkidle' })
const rows = () => q.locator('#dir tr[data-row]')
const tabCount = async (label) => Number(await q.locator('.stabs a', { hasText: label }).locator('.tcount').innerText())

// 1. Directory: counts agree with the database, pages of 50.
let t0 = Date.now()
await go(q, '/clients')
const loadMs = Date.now() - t0
const active = await n('select count(*) from public.client_profiles where workspace_id = $1 and archived_at is null', [ws])
ok('header and All active count every active client', (await q.locator('.pagehead p').innerText()).startsWith(`${active} active`) && (await tabCount('All clients')) === active)
const waitingClients = await n(`select count(distinct k.client_id) from public.weekly_checkins k join public.client_profiles cp on cp.id = k.client_id
  where k.workspace_id = $1 and cp.archived_at is null and not exists (select 1 from public.checkin_reviews r where r.checkin_id = k.id)`, [ws])
ok('Awaiting feedback counts clients with a check-in waiting', (await tabCount('Awaiting feedback')) === waitingClients, `${await tabCount('Awaiting feedback')} vs ${waitingClients}`)
const sum = (await Promise.all(['Awaiting feedback', 'Needs attention', 'New', 'On track'].map(tabCount))).reduce((a, b) => a + b, 0)
ok('every active client has exactly one status', sum === active, `${sum} vs ${active}`)
ok('first page shows 50 rows and says how many', (await rows().count()) === 50 && (await q.locator('.pager').innerText()).includes(`1–50 of ${active}`))
await q.screenshot({ path: `${shots}/56-clients-table.png` })
await q.locator('.pager').getByRole('link', { name: /Next/ }).click(); await q.waitForURL('**page=2'); await q.waitForLoadState('networkidle')
ok('next page shows the next 50', (await rows().count()) === 50 && (await q.locator('.pager').innerText()).includes(`51–100 of ${active}`))
await go(q, '/clients?page=4')
ok('last page holds the remainder', (await rows().count()) === active - 150)

// 2. Search, filters, sort, group.
await go(q, '/clients')
await q.locator('#cl-q').fill('corin'); await q.locator('#cl-q').press('Enter'); await q.waitForURL('**q=corin**'); await q.waitForLoadState('networkidle')
const names = await rows().locator('strong').allInnerTexts()
const corins = await n("select count(*) from public.client_profiles where workspace_id = $1 and archived_at is null and display_name ilike '%corin%'", [ws])
ok('search matches part of a name, any case', corins > 1 && names.length === corins && names.every((x) => x.startsWith('Corin')), names.join(', '))
ok('filter summary offers to clear', (await q.locator('.filtersum').innerText()).includes(`${corins} of ${active} clients match`) && (await q.locator('.filtersum').getByRole('link', { name: 'Clear filters' }).count()) === 1)
await go(q, '/clients?goal=lose')
const losing = await n(`select count(*) from public.client_phases ph join public.client_profiles cp on cp.id = ph.client_id where cp.workspace_id = $1 and cp.archived_at is null and ph.ends_on is null and ph.goal = 'lose'`, [ws])
ok('goal filter uses the current phase', (await tabCount('All clients')) === losing && (await rows().locator('.who .small').allInnerTexts()).every((x) => x === 'Losing weight'))
await go(q, '/clients?programme=none')
ok('programme filter finds clients without one', (await rows().count()) > 0 && (await rows().locator('td[data-label=Programme]').allInnerTexts()).every((x) => x === 'None'))
await go(q, '/clients?sort=logged')
const logged = (await rows().locator('td[data-label="Logged, 7 days"]').allInnerTexts()).map((x) => Number(x.split('/')[0]))
ok('least logged first', logged.every((v, i) => i === 0 || logged[i - 1] <= v) && logged[0] < logged[logged.length - 1])
await q.locator('#cl-group').selectOption('status'); await q.waitForURL('**group=status**'); await q.waitForLoadState('networkidle')
const groups = await q.locator('.grouprow th').allInnerTexts()
const inFirst = (await q.locator('#dir tbody').first().locator('tr[data-row] td[data-label="Logged, 7 days"]').allInnerTexts()).map((x) => Number(x.split('/')[0]))
ok('grouping by status puts Awaiting feedback first, with its full count, sorted inside', groups[0].startsWith('Awaiting feedback') && groups[0].endsWith(String(await tabCount('Awaiting feedback')))
  && inFirst.every((v, i) => i === 0 || inFirst[i - 1] <= v), groups.join(' | '))
await go(q, '/clients?status=archived')
ok('archived tab has its own empty state', (await q.getByRole('heading', { name: 'No archived clients' }).count()) === 1)
await go(q, '/clients?archived=1')
ok('old archived link still opens the Archived tab', (await q.locator('.stabs a[aria-current=page]').innerText()).startsWith('Archived'))

// 3. Cards, preview, keyboard.
await go(q, '/clients?view=cards')
ok('card view shows the same page as cards', (await q.locator('.clientcard').count()) === 50)
await q.screenshot({ path: `${shots}/57-clients-cards.png` })
await go(q, '/clients')
const firstName = await rows().first().locator('strong').innerText()
await rows().first().getByRole('link', { name: `Preview ${firstName}` }).click()
await q.waitForURL('**preview=**'); await q.locator('.drawer').waitFor()
ok('preview opens beside the list', (await q.locator('.drawer .pvname').innerText()) === firstName && (await rows().count()) === 50)
ok('preview names its own region', (await q.getByRole('complementary', { name: `Preview of ${firstName}` }).count()) === 1)
await q.screenshot({ path: `${shots}/58-client-preview.png` })
await q.keyboard.press('Escape'); await q.waitForURL((u) => !u.search.includes('preview')); await q.locator('.drawer').waitFor({ state: 'detached' })
await q.waitForFunction((nm) => document.activeElement?.getAttribute('aria-label') === `Preview ${nm}`, firstName, { timeout: 3000 }).catch(() => {})
ok('Escape closes it and focus goes back to the button', await q.evaluate((nm) => document.activeElement?.getAttribute('aria-label') === `Preview ${nm}`, firstName))
await q.locator('main h1').click(); await q.keyboard.press('j'); await q.keyboard.press('j')
const second = await rows().nth(1).locator('strong').innerText()
ok('J moves down the list', await q.evaluate(() => document.activeElement?.matches('[data-primary]')) && (await q.evaluate(() => document.activeElement?.textContent)).startsWith(second))
await q.keyboard.press('p'); await q.waitForURL('**preview=**'); await q.locator('.drawer').waitFor()
ok('P previews the focused row', (await q.locator('.drawer .pvname').innerText()) === second)
await q.locator('.drawer').getByRole('link', { name: 'Close preview' }).click(); await q.locator('.drawer').waitFor({ state: 'detached' })
const waitRow = rows().filter({ has: q.getByRole('link', { name: 'Review', exact: true }) }).first()
const wName = await waitRow.locator('strong').innerText()
const wId = (await one(`select k.id from public.weekly_checkins k join public.client_profiles cp on cp.id = k.client_id where cp.display_name = $1 and cp.workspace_id = $2
  and not exists (select 1 from public.checkin_reviews r where r.checkin_id = k.id) order by k.submitted_at limit 1`, [wName, ws])).id
await waitRow.getByRole('link', { name: 'Review', exact: true }).click(); await q.waitForURL('**preview=**'); await q.locator('.drawer .composer').waitFor()
ok('Review opens the preview with that client’s oldest waiting check-in and the reply composer', (await q.locator('.drawer .pvname').innerText()) === wName
  && (await q.locator('.drawer').getByRole('link', { name: 'Full review' }).getAttribute('href')).endsWith(`/review/${wId}`))
await q.keyboard.press('Escape'); await q.locator('.drawer').waitFor({ state: 'detached' })

// 4. Today: preview from the attention queue.
await go(q, '')
const attnName = await q.locator('.attn li').first().locator('.attnname').innerText()
await q.locator('.attn li').first().getByRole('link', { name: `Preview ${attnName}` }).click()
await q.locator('.drawer').waitFor()
ok('Today can preview a client without leaving the page', (await q.locator('.drawer .pvname').innerText()) === attnName && new URL(q.url()).pathname.endsWith(ws))
await q.keyboard.press('Escape'); await q.locator('.drawer').waitFor({ state: 'detached' })

// 5. Profile: header agrees with the list; tabs keep every control.
const pick = await one(`select cp.id, cp.display_name from public.client_profiles cp
  join public.client_phases ph on ph.client_id = cp.id and ph.ends_on is null and ph.goal = 'lose'
  join public.client_metric_settings s on s.client_id = cp.id and s.metric_key = 'weight' and s.enabled
  join public.programme_assignments pa on pa.client_id = cp.id and pa.ends_on is null
  where cp.workspace_id = $1 and cp.created_at < now() - interval '90 days' and exists (select 1 from public.client_targets t where t.client_id = cp.id and t.metric_key = 'steps')
  order by cp.display_name limit 1`, [ws])
await go(q, `/clients?q=${encodeURIComponent(pick.display_name)}`)
const listStatus = await rows().first().locator('.sbadge').innerText()
await go(q, `/clients/${pick.id}`)
ok('profile header shows the same status as the list', (await q.locator('.pagetitle .sbadge').innerText()) === listStatus)
ok('header names the phase goal and programme', /^Losing weight · .+ · With you since/.test(await q.locator('.profhead p').innerText()))
ok('at-a-glance strip has seven facts, check-in day included', (await q.locator('.factstrip > div').count()) === 7 && (await q.locator('.factstrip').innerText()).includes('Check-in day'))
const blank = []
for (const width of [360, 768, 1024, 1200, 1440]) {
  await q.setViewportSize({ width, height: 900 })
  // A last row that is not full must look like the cards, not like a grey block.
  if (!await q.locator('.factstrip').evaluate((s) => getComputedStyle(s).backgroundColor === getComputedStyle(s.firstElementChild).backgroundColor
    || s.lastElementChild.getBoundingClientRect().right >= s.getBoundingClientRect().right - 2)) blank.push(width)
}
await q.setViewportSize({ width: 1440, height: 900 })
ok('at-a-glance strip has no grey empty block at any width', !blank.length, blank.join(', '))
ok('overview has the logging calendar and weight trend', (await q.locator('.daygrid').count()) === 1 && (await q.getByRole('heading', { name: 'Body weight' }).count()) === 1)
await q.screenshot({ path: `${shots}/59-profile-overview.png`, fullPage: true })

await q.locator('.proftabs').getByRole('link', { name: 'Progress' }).click(); await q.waitForURL('**tab=progress'); await q.waitForLoadState('networkidle')
const steps = q.locator('.panel', { has: q.getByRole('heading', { name: 'Steps', exact: true }) })
const missing = await n(`select count(*) from generate_series($1::date - 83, $1::date, interval '1 day') g(d) where not exists (select 1 from public.metric_observations o where o.client_id = $2 and o.metric_key = 'steps' and o.local_date = d::date)`, [today, pick.id])
ok('a day without steps is drawn as a gap marker, not a zero bar', (await steps.locator('line.nodata').count()) === missing, `${await steps.locator('line.nodata').count()} vs ${missing}`)
ok('steps chart shows the target line', (await steps.locator('.serieslegend').innerText()).includes('Target'))
const recorded = await n(`select count(*) from public.metric_observations where client_id = $1 and metric_key = 'steps' and local_date > $2::date - 84`, [pick.id, today])
ok('headline states how many days were recorded', (await steps.locator('.seriesfig').innerText()).includes(`${recorded} of 84 days recorded`))
await steps.getByRole('button', { name: 'Weekly' }).click()
ok('weekly view rolls days into weeks', (await steps.getByRole('button', { name: 'Weekly' }).getAttribute('aria-pressed')) === 'true' && (await steps.locator('svg path[fill="var(--s1)"]').count()) <= 13)
await steps.getByRole('button', { name: 'Compare' }).click()
ok('compare adds the period before', (await steps.locator('.serieslegend').innerText()).includes('Period before'))
await steps.locator('svg').focus(); await q.keyboard.press('End')
ok('arrow keys read a point', (await steps.locator('.tip').innerText()).includes('Steps, average') && (await steps.locator('.tip').innerText()).includes('Days recorded'))
const weight = q.locator('.panel', { has: q.getByRole('heading', { name: 'Body weight' }) })
ok('weight headline is the latest 7-day average', /7-day average to \d+ \w+/.test(await weight.locator('.seriesfig').innerText()))
ok('weight shows the phase plan', (await weight.locator('.serieslegend').innerText()).includes('Phase plan'))
await q.locator('.segl').getByRole('link', { name: '4 weeks' }).click(); await q.waitForURL('**range=4'); await q.waitForLoadState('networkidle')
ok('range switches to 4 weeks', (await steps.locator('.seriesfig').innerText()).includes('of 28 days'))
await steps.getByRole('button', { name: 'Daily' }).click()
await steps.locator('details.tableview summary').click()
ok('the table view lists every day', (await steps.locator('details.tableview tbody tr').count()) === 28)
await go(q, `/clients/${pick.id}?tab=progress`)
await q.screenshot({ path: `${shots}/60-profile-progress.png`, fullPage: true })

for (const [tab, check] of [['checkins', async () => (await q.locator('.dtable tbody tr').count()) > 0 && (await q.getByRole('heading', { name: 'Starting answers' }).count()) === 1],
  ['training', async () => (await q.getByRole('heading', { name: 'Workouts each week' }).count()) === 1 && (await q.getByRole('button', { name: 'Assign' }).count()) === 1 && (await q.getByRole('heading', { name: 'Weekly plan' }).count()) === 1],
  ['habits', async () => (await q.getByRole('heading', { name: 'Assign a habit' }).count()) === 1],
  ['goals', async () => (await q.getByRole('heading', { name: 'Phase' }).count()) === 1 && (await q.getByRole('heading', { name: 'Daily targets' }).count()) === 1],
  ['account', async () => (await q.getByRole('link', { name: 'Download their data' }).count()) === 1 && (await q.getByRole('button', { name: /Archive/ }).count()) === 1]]) {
  await go(q, `/clients/${pick.id}?tab=${tab}`)
  ok(`${tab} tab keeps its controls`, await check())
}
await go(q, `/clients/${pick.id}?tab=training`)
await q.screenshot({ path: `${shots}/61-profile-training.png`, fullPage: true })

// 6. Phone, dark mode, load time.
const ph = await session({ width: 390, height: 844 })
await go(ph, '/clients')
const over = async (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
ok('directory fits a phone', (await over(ph)) <= 0)
await ph.screenshot({ path: `${shots}/62-clients-phone.png` })
await go(ph, `/clients/${pick.id}`)
ok('profile fits a phone', (await over(ph)) <= 0)
await ph.screenshot({ path: `${shots}/63-profile-phone.png`, fullPage: true })
await go(ph, `/clients?preview=${pick.id}`)
ok('preview takes the full screen on a phone', await ph.locator('.drawer').evaluate((e) => { const r = e.getBoundingClientRect(); return r.top === 0 && r.bottom >= innerHeight - 1 && r.left === 0 }))
const dk = await session({ width: 1440, height: 900 }, 'dark')
await go(dk, `/clients/${pick.id}?tab=progress`)
await dk.screenshot({ path: `${shots}/64-profile-dark.png` })
t0 = Date.now(); await go(q, '/clients'); const again = Date.now() - t0
t0 = Date.now(); await go(q, ''); const todayMs = Date.now() - t0
ok('directory with 152 clients loads in under 4 s', Math.min(loadMs, again) < 4000, `${loadMs} / ${again} ms`)
ok('Today with 152 clients loads in under 4 s', todayMs < 4000, `${todayMs} ms`)

// 7. Attio-style flow: Today count -> Awaiting feedback view -> preview -> last two check-ins -> reply -> next client.
const im = '/mnt/project-files/coachmetric/redesign/immersive'
fs.mkdirSync(im, { recursive: true })
await go(q, '')
const kpiVal = Number(await q.locator('.statcard', { hasText: 'Awaiting feedback' }).locator('.statval').innerText())
await q.screenshot({ path: `${im}/cl-01-today.png` })
await q.locator('.statcard', { hasText: 'Awaiting feedback' }).click()
await q.waitForURL('**view=feedback**'); await q.waitForLoadState('networkidle')
const N = await tabCount('Awaiting feedback')
ok('Today’s Awaiting feedback count opens the matching view with the same count', kpiVal === N && N === waitingClients, `${kpiVal} / ${N} / ${waitingClients}`)
ok('the view says it came from Today and offers the way back', (await q.locator('.fromtoday').innerText()).includes('Awaiting feedback') && (await q.locator('.fromtoday').getByRole('link', { name: 'Back to Today' }).count()) === 1
  && (await q.locator('.stabs a[aria-current=page]').innerText()).startsWith('Awaiting feedback'))
const listNames = await rows().locator('strong').allInnerTexts()
const waitingBy = new Map((await db.query(`select cp.display_name n, count(*)::int c from public.weekly_checkins k join public.client_profiles cp on cp.id = k.client_id
  where k.workspace_id = $1 and cp.archived_at is null and not exists (select 1 from public.checkin_reviews r where r.checkin_id = k.id) group by 1`, [ws])).rows.map((r) => [r.n, r.c]))
const ai = listNames.findIndex((nm, i) => waitingBy.get(nm) === 1 && i < listNames.length - 1)
const A = listNames[ai], Bn = listNames[ai + 1]
await rows().nth(ai).getByRole('link', { name: `Preview ${A}` }).click()
await q.waitForURL('**preview=**'); await q.locator('.drawer .composer').waitFor()
ok('preview shows its place in the filtered list', (await q.locator('.pvnav').innerText()).includes(`${ai + 1} of ${N} · Awaiting feedback`))
const cis = await q.locator('.drawer .pvci').count()
ok('preview shows the last two check-ins', cis >= 1 && cis <= 2 && (await q.locator('.drawer .pvci').first().locator('.pvanswers div').count()) > 0)
ok('the list stays visible beside the preview on desktop', (await rows().first().isVisible()) && (await q.locator('.drawerscrim').isVisible()) === false)
await q.screenshot({ path: `${im}/cl-02-feedback-preview.png` })
await q.locator('main h1').click({ position: { x: 1, y: 1 } }).catch(() => {})
await q.keyboard.press('j'); await q.waitForFunction((nm) => document.querySelector('.drawer .pvname')?.textContent === nm, Bn)
ok('J moves the preview to the next client in the view', (await q.locator('.pvnav').innerText()).includes(`${ai + 2} of ${N}`))
await q.keyboard.press('k'); await q.waitForFunction((nm) => document.querySelector('.drawer .pvname')?.textContent === nm, A)
ok('K moves it back', (await q.locator('.drawer .pvname').innerText()) === A)
await q.locator('.drawer .composer').waitFor()
// Inline edit of a permitted field: saving, saved, failed.
const aId = (await one('select id from public.client_profiles where workspace_id = $1 and display_name = $2', [ws, A])).id
await q.locator('.drawer').getByRole('button', { name: 'Edit steps target' }).click()
await q.locator('#it-steps').fill('50'); await q.locator('#it-steps').press('Enter')
ok('an out-of-range target fails clearly and keeps what was typed', (await q.locator('#it-steps').getAttribute('aria-invalid')) === 'true' && (await q.locator('#it-steps').inputValue()) === '50'
  && (await q.locator('#it-steps-msg').innerText()).includes('1,000'))
await q.locator('#it-steps').fill('9500'); await q.locator('#it-steps').press('Enter')
await q.locator('#it-steps-msg', { hasText: 'Saved' }).waitFor()
ok('inline target saves and says so', Number((await one(`select target from public.client_targets where client_id = $1 and metric_key = 'steps' and ends_on is null`, [aId]))?.target) === 9500
  && (await q.locator('.drawer .inlineval', { hasText: '9,500 steps' }).count()) === 1)
// Reply in place and move on.
const aCheckin = (await one(`select k.id from public.weekly_checkins k where k.client_id = $1 and not exists (select 1 from public.checkin_reviews r where r.checkin_id = k.id)`, [aId])).id
await openPart(q, 'Saved replies'); await q.locator('.drawer .composer .group input[type=checkbox]').first().check()
ok('composer offers to go on to the next client in the view', (await q.locator('.drawer .nextpick').isChecked()) && (await q.locator('.drawer .composerfoot').innerText()).includes(`next client (${Bn})`))
await q.locator('.drawer').getByRole('button', { name: 'Send to client' }).click()
await q.waitForFunction((nm) => document.querySelector('.drawer .pvname')?.textContent === nm, Bn, { timeout: 15000 })
await q.waitForLoadState('networkidle')
const replied = await n('select count(*) from public.checkin_reviews where checkin_id = $1', [aCheckin])
const after = await rows().locator('strong').allInnerTexts()
ok('reply is stored and the next client opens, not skipped', replied === 1 && (await q.locator('.drawer .pvname').innerText()) === Bn)
ok('count and list update together', (await tabCount('Awaiting feedback')) === N - 1 && !after.includes(A) && after.length === Math.min(50, N - 1), `${await tabCount('Awaiting feedback')} vs ${N - 1}`)
ok('the view, its origin and its place survive the reply', q.url().includes('view=feedback') && q.url().includes('from=today') && (await q.locator('.pvnav').innerText()).includes(`${ai + 1} of ${N - 1}`))
await q.screenshot({ path: `${im}/cl-03-after-reply.png` })
await q.keyboard.press('Escape'); await q.locator('.drawer').waitFor({ state: 'detached' })
ok('closing the preview keeps the view', q.url().includes('view=feedback') && !q.url().includes('preview='))

// Columns: show, order and size, saved per coach and workspace.
await go(q, '/clients')
await q.getByRole('button', { name: 'Columns' }).click()
await q.locator('#colmenu').getByRole('checkbox', { name: 'Programme' }).uncheck()
await q.locator('#colmenu').getByRole('button', { name: 'Move Next check-in earlier' }).click()
await q.locator('#colmenu').getByRole('checkbox', { name: 'Coaching since' }).check()
await q.screenshot({ path: `${im}/cl-04-columns.png` })
await q.keyboard.press('Escape')
const heads = async () => (await q.locator('#dir thead th').allInnerTexts()).map((x) => x.trim()).filter(Boolean)
const h1 = await heads()
ok('hiding, adding and reordering columns applies at once', !h1.includes('Programme') && h1.includes('Coaching since') && h1.indexOf('Next check-in') < h1.indexOf('Last logged'), h1.join(','))
const sep = q.getByRole('separator', { name: 'Resize Status column' })
const w0 = Number(await sep.getAttribute('aria-valuenow'))
await sep.focus(); await q.keyboard.press('ArrowRight'); await q.keyboard.press('ArrowRight')
ok('a column can be resized from the keyboard', Number(await sep.getAttribute('aria-valuenow')) === w0 + 32)
await go(q, '/clients')
await q.waitForFunction(() => ![...document.querySelectorAll('#dir thead th')].some((t) => t.textContent.trim() === 'Programme'))
ok('column choices are kept after a reload', JSON.stringify(await heads()) === JSON.stringify(h1) && Number(await q.getByRole('separator', { name: 'Resize Status column' }).getAttribute('aria-valuenow')) === w0 + 32)
const tab = await session({ width: 1024, height: 800 })
await go(tab, '/clients')
await tab.locator('.dtscroll').evaluate((e) => { e.scrollLeft = 400 })
const stuck = await tab.evaluate(() => { const c = document.querySelector('.dtscroll').getBoundingClientRect(); const td = document.querySelector('#dir td.first').getBoundingClientRect(); return Math.abs(td.left - c.left) < 2 })
ok('the name column stays put while the table scrolls sideways', stuck)
await tab.screenshot({ path: `${im}/cl-05-tablet-scrolled.png` })
await q.getByRole('button', { name: 'Columns' }).click(); await q.locator('#colmenu').getByRole('button', { name: 'Reset columns' }).click()
ok('reset brings back the default columns', (await heads()).includes('Programme') && !(await heads()).includes('Coaching since'))
const phv = await session({ width: 390, height: 844 })
await go(phv, `/clients?view=feedback&preview=${(await one('select id from public.client_profiles where workspace_id = $1 and display_name = $2', [ws, Bn])).id}`)
await phv.screenshot({ path: `${im}/cl-06-phone-preview.png` })
const dkv = await session({ width: 1440, height: 900 }, 'dark')
await go(dkv, `/clients?view=feedback&preview=${(await one('select id from public.client_profiles where workspace_id = $1 and display_name = $2', [ws, Bn])).id}`)
await dkv.screenshot({ path: `${im}/cl-07-dark-preview.png` })

await browser.close(); await db.end()
console.log(results.join('\n'))
console.log('ERRORS', errors.length ? errors.slice(0, 8).join('\n') : 'none')
