// App shell and Today command centre in a real browser: compact sidebar, command palette, keyboard
// shortcuts, notification centre, account menu and theme, New menu, phone navigation, Today's attention
// queue, KPI links and range, overflow and dark mode. Run after reset.sh. Invented people only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const shots = '/mnt/project-files/coachmetric/redesign'
fs.mkdirSync(shots, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)

// Synthetic data: one check-in waiting three days (overdue) for Blake and one fresh for Avery.
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const today = (await db.query('select app.local_today($1)::text d', [ws])).rows[0].d
const wk = addDays(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7))
const form = (await db.query("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
const ids = Object.fromEntries((await db.query('select display_name, id from public.client_profiles where workspace_id = $1', [ws])).rows.map((r) => [r.display_name, r.id]))
const ck = async (name, hoursAgo) => (await db.query('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start, submitted_at) values ($1, $2, $3, $4, now() - make_interval(hours => $5)) returning id',
  [ws, ids[name], form, addDays(wk, -7), hoursAgo])).rows[0].id
const blakeCk = await ck('Blake Example', 72)
await ck('Avery Example', 5)

const browser = await chromium.launch()
// Reduced motion: the app then skips its transitions, so measurements don't catch an animation halfway.
const session = async (vp, scheme = 'light', motion = 'reduce') => {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, reducedMotion: motion })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.coach, domain: 'localhost', path: '/' }])
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
  return page
}
const q = await session({ width: 1440, height: 900 })
const go = (p, path) => p.goto(`${B}/coach/${ws}${path}`, { waitUntil: 'networkidle' })
const sideWidth = () => q.evaluate(() => Math.round(document.querySelector('.side').getBoundingClientRect().width))

// 1. Today: attention queue, KPIs, range.
await go(q, '')
const first = q.locator('.attn li').first()
ok('attention queue puts the overdue check-in first', (await first.locator('.attnname').innerText()) === 'Blake Example' && (await first.innerText()).includes('Check-in waiting 3 days'))
ok('a waiting check-in offers Review straight away', (await first.getByRole('link', { name: /^Review / }).getAttribute('href')).endsWith(`/review/${blakeCk}`))
ok('the headline is the work waiting, with the overdue part', /^Today: 2 check-ins waiting, 1 overdue$/.test((await q.locator('main h1').textContent()).trim()), await q.locator('main h1').textContent())
ok('the queue comes before the numbers', await q.evaluate(() => { const a = document.querySelector('.attn').getBoundingClientRect(), b = document.querySelector('.today .statgrid').getBoundingClientRect(); return a.right <= b.left }))
ok('Awaiting feedback figure matches the queue', (await q.locator('.statcard', { hasText: 'Awaiting feedback' }).locator('.statval').innerText()) === '2')
ok('every figure states its period', (await q.locator('.statcard .statsub').allInnerTexts()).every((t) => /days|Week of|places|Today|overdue|waiting/i.test(t)))
ok('Start reviewing opens the longest-waiting check-in', (await q.getByRole('link', { name: 'Start reviewing' }).getAttribute('href')).endsWith(blakeCk))
ok('no gradient banner; one quiet welcome banner', !(await q.locator('.hero').count()) && (await q.locator('.welcome').count()) === 1)
await q.locator('.segl').getByRole('link', { name: '4w' }).click(); await q.waitForURL('**?range=4')
ok('chart range switches to 4 weeks', (await q.locator('.segl a[aria-current=page]').innerText()) === '4w' && (await q.getByText('Last 4 full weeks').count()) === 1)
ok('recent activity lists the new check-ins', (await q.locator('.timeline').innerText()).includes('Blake Example sent their check-in'))
await q.screenshot({ path: `${shots}/51-today-desktop.png` })

// 2. Sidebar: collapse to icons, tooltip names, persists, [ toggles back.
ok('desktop sidebar starts full width', (await sideWidth()) >= 230)
await q.getByRole('button', { name: 'Collapse sidebar' }).click()
await q.waitForFunction(() => document.querySelector('.side').getBoundingClientRect().width < 70)
ok('sidebar collapses to icons', (await sideWidth()) <= 61)
ok('compact links keep their names for screen readers', (await q.getByRole('link', { name: 'Programmes' }).count()) === 1)
await q.getByRole('link', { name: 'Programmes' }).hover()
ok('hovering an icon shows its name', await q.waitForFunction(() => { const a = [...document.querySelectorAll('.nav a')].find((x) => x.dataset.tip === 'Programmes'); const st = getComputedStyle(a, '::after'); return st.opacity === '1' && st.content.includes('Programmes') }, null, { timeout: 3000 }).then(() => true, () => false))
await q.reload({ waitUntil: 'networkidle' })
ok('compact sidebar stays after reload', (await sideWidth()) <= 61)
await q.locator('main h1').click(); await q.keyboard.press('[')
await q.waitForFunction(() => document.querySelector('.side').getBoundingClientRect().width > 200)
ok('[ expands the sidebar again', (await sideWidth()) >= 230)

// 3. Command palette.
await q.keyboard.press('Control+k')
const dlg = q.locator('dialog[open]')
await dlg.waitFor(); await q.waitForFunction(() => document.activeElement?.getAttribute('role') === 'combobox')
ok('Ctrl+K opens the command palette', await dlg.locator('input[role=combobox]').evaluate((e) => e === document.activeElement))
ok('empty palette offers actions and pages', await dlg.getByRole('option', { name: 'Invite a client' }).isVisible() && await dlg.getByRole('option', { name: 'Calendar' }).isVisible())
await q.keyboard.type('blak')
await dlg.getByRole('option', { name: 'Blake Example' }).waitFor()
ok('typing finds a client by part of their name', (await dlg.getByRole('option', { name: 'Blake Example' }).getAttribute('aria-selected')) === 'true')
await q.keyboard.press('Enter'); await q.waitForURL(`**/clients/${ids['Blake Example']}`); await q.waitForLoadState('networkidle')
ok('Enter opens the client', q.url().endsWith(ids['Blake Example']))
await q.keyboard.press('/'); await dlg.waitFor(); await q.waitForFunction(() => document.activeElement?.getAttribute('role') === 'combobox')
await q.keyboard.type('habi'); await dlg.getByRole('option', { name: 'Habits' }).waitFor({ timeout: 4000 }).catch(async () => { console.log('DEBUG', await dlg.locator('input').inputValue(), '|', await dlg.locator('.pallist').innerText(), '|', await q.locator('dialog').count()); throw new Error('x') })
await q.keyboard.press('ArrowDown'); await q.keyboard.press('ArrowUp')
ok('arrow keys move the highlight', (await dlg.locator('[aria-selected=true]').innerText()).includes('Habits'))
await q.keyboard.press('Escape')
ok('Escape closes the palette', !(await q.locator('dialog[open]').count()))
await q.keyboard.press('/'); await dlg.waitFor(); await q.waitForFunction(() => document.activeElement?.getAttribute('role') === 'combobox'); await q.keyboard.type('zzqx')
await dlg.getByRole('option', { name: /Show all clients matching/ }).waitFor()
ok('no match still offers a full client search', (await dlg.getByRole('option').count()) === 1, await dlg.locator('.pallist').innerText())
await q.keyboard.press('Escape')

// 4. Shortcuts: G then a letter, and ? lists them.
await q.keyboard.press('g'); await q.keyboard.press('c'); await q.waitForURL(`**/coach/${ws}/clients`)
ok('G then C goes to Clients', q.url().endsWith('/clients'))
await q.keyboard.press('Shift+?')
await q.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor()
ok('? lists the keyboard shortcuts', (await q.getByRole('dialog', { name: 'Keyboard shortcuts' }).innerText()).includes('Collapse or expand the sidebar'))
await q.keyboard.press('Escape')
ok('typing in a field does not trigger shortcuts', await (async () => {
  await go(q, '/clients'); const box = q.locator('main input[type=search], main input[name=q]').first()
  await box.click(); await q.keyboard.type('gc'); return (await box.inputValue()) === 'gc' && q.url().endsWith('/clients')
})())

// 5. Notification centre.
await go(q, '')
const bell = q.locator('.topbar').getByRole('button', { name: /^Notifications/ })
const unreadBefore = Number(((await bell.getAttribute('aria-label')).match(/(\d+) new/) ?? [0, 0])[1])
ok('bell shows the unread count', unreadBefore >= 2, String(unreadBefore))
await bell.click()
const notes = q.locator('#cm-notes')
await notes.locator('.noteitem').first().waitFor()
ok('notification panel lists the latest alerts', (await notes.innerText()).includes('Avery Example sent their check-in'))
ok('panel is placed under the bell', await q.evaluate(() => {
  const b = [...document.querySelectorAll('[popovertarget=cm-notes]')].find((x) => x.offsetParent).getBoundingClientRect()
  const p = document.getElementById('cm-notes').getBoundingClientRect(); return p.top >= b.bottom && Math.abs(p.right - b.right) < 2
}))
await notes.getByRole('button', { name: 'Mark all read' }).click()
await q.getByRole('status').getByText('All alerts marked as read').waitFor()
ok('mark all read clears the count and confirms', (await bell.getAttribute('aria-label')) === 'Notifications')
await q.keyboard.press('Escape')
ok('Escape closes the panel', await notes.waitFor({ state: 'hidden', timeout: 3000 }).then(() => true, () => false))

// 6. New menu and account menu (theme).
await q.locator('.topbar').getByRole('button', { name: 'New' }).click()
await q.locator('#cm-new').getByRole('link', { name: 'New programme' }).click(); await q.waitForURL('**/programmes/new')
ok('New menu creates a programme', q.url().endsWith('/programmes/new'))
await q.locator('.side').getByRole('button', { name: /^e2e-coach/ }).click()
const acct = q.locator('#cm-account')
ok('account menu shows who is signed in and their business', (await acct.innerText()).includes('e2e-coach') && (await acct.innerText()).includes('Coach, owner'))
ok('account menu has no workspace switcher with one workspace', !(await acct.getByText('Switch workspace').count()))
await acct.getByRole('button', { name: 'Dark' }).click()
ok('choosing Dark switches the page at once', await q.evaluate(() => document.documentElement.style.colorScheme === 'dark'))
await q.reload({ waitUntil: 'networkidle' })
const kept = await q.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor].join(' '))
ok('dark theme is kept after reload', kept === 'dark rgb(9, 9, 11)', kept)
await q.screenshot({ path: `${shots}/52-programme-new-dark.png` })
await q.locator('.side').getByRole('button', { name: /^e2e-coach/ }).click()
await acct.getByRole('button', { name: 'Device' }).click()
ok('Device follows the system again', await q.evaluate(() => !document.documentElement.dataset.theme && document.cookie.includes('cm-theme=system')))
await q.keyboard.press('Escape')

// 7. Tablet starts compact; phone has bottom tabs and a More sheet.
const t = await session({ width: 820, height: 1180 })
await go(t, '')
ok('tablet starts with the compact sidebar', await t.evaluate(() => document.querySelector('.side').getBoundingClientRect().width <= 61))
ok('tablet Today fits the screen', await t.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
await t.screenshot({ path: `${shots}/53-today-tablet.png`, fullPage: true })
const ph = await session({ width: 390, height: 844 })
await go(ph, '')
const tabsText = await ph.locator('.nav').innerText()
ok('phone bottom bar: Today, Check-ins, Clients, Messages, More', ['Today', 'Check-ins', 'Clients', 'Messages', 'More'].every((x) => tabsText.includes(x)))
await ph.locator('.nav').getByRole('button', { name: /More/ }).click()
const more = ph.locator('#cm-more')
ok('More sheet rises from the bottom', await more.evaluate((m) => Math.abs(m.getBoundingClientRect().bottom - window.innerHeight) < 2))
await more.getByRole('link', { name: 'Programmes' }).click(); await ph.waitForURL('**/programmes')
ok('More sheet links work and close the sheet', ph.url().endsWith('/programmes') && await more.waitFor({ state: 'hidden', timeout: 3000 }).then(() => true, () => false))
await go(ph, '')
ok('phone Today fits the screen', await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
await ph.screenshot({ path: `${shots}/54-today-phone.png`, fullPage: true })

// 8. Dark mode Today and overflow on the main pages.
const dk = await session({ width: 1440, height: 900 }, 'dark', 'no-preference')
await go(dk, '')
ok('dark Today uses the deep surface', await dk.evaluate(() => getComputedStyle(document.body).backgroundColor === 'rgb(9, 9, 11)'))
await dk.screenshot({ path: `${shots}/55-today-dark.png` })
for (const [p, w] of [[q, 1440], [t, 820], [ph, 390]]) {
  for (const path of ['', '/checkins', '/clients', '/alerts', '/settings', '/programmes']) {
    await go(p, path)
    const fits = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    if (!fits) ok(`no sideways scroll at ${w}px on ${path || '/'}`, false)
  }
}
ok('no sideways scroll on six pages at three widths', true)

await browser.close(); await db.end()
console.log(results.join('\n')); console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
process.exit(results.some((x) => x.startsWith('FAIL')) || errors.length ? 1 : 0)
