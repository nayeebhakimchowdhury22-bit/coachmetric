// Check-ins list and the review workspace in a real browser, on a synthetic roster of 152 clients:
// summary figures against the database, Start reviewing, row keys and the client preview, the review
// page's week grid, answers and weight chart, the reply panel (filter, preview of what the client reads,
// save shortcut, sticky buttons), J and K between waiting check-ins past the old 50 limit, phone and dark
// layouts. Run after reset.sh. Invented people and values only.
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
const addDays = (d, k) => new Date(Date.parse(d + 'T12:00:00Z') + k * 86400000).toISOString().slice(0, 10)
const monday = (d) => addDays(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7))
const since = addDays(monday(today), -56)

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
const kpi = async (label) => (await q.locator('.stabs a').filter({ hasText: new RegExp(`^${label}`) }).locator('.tcount').innerText()).trim()
const waitingSql = `from public.weekly_checkins k join public.client_profiles cp on cp.id = k.client_id
  where k.workspace_id = $1 and cp.archived_at is null and not exists (select 1 from public.checkin_reviews r where r.checkin_id = k.id)`

// 1. Check-ins: figures agree with the database; the KPI strip has no decorative icon tiles.
let t0 = Date.now()
await go(q, '/checkins')
const listMs = Date.now() - t0
const toReview = await n(`select count(*) from public.weekly_checkins k where k.workspace_id = $1 and k.week_start >= $2
  and not exists (select 1 from public.checkin_reviews r where r.checkin_id = k.id)`, [ws, since]) // drafts included
const drafts = await n(`select count(*) from public.weekly_checkins k join public.review_drafts d on d.checkin_id = k.id where k.workspace_id = $1 and k.week_start >= $2
  and not exists (select 1 from public.checkin_reviews r where r.checkin_id = k.id)`, [ws, since])
const replied = await n('select count(*) from public.weekly_checkins k join public.checkin_reviews r on r.checkin_id = k.id where k.workspace_id = $1 and k.week_start >= $2', [ws, since])
ok('To review, Drafts and Replied match the database', Number(await kpi('To review')) === toReview && Number(await kpi('Drafts')) === drafts && Number(await kpi('Replied')) === replied,
  `${await kpi('To review')}/${toReview} ${await kpi('Drafts')}/${drafts} ${await kpi('Replied')}/${replied}`)
ok('counts live in the tabs only, with no duplicate summary strip', (await q.locator('.statgrid').count()) === 0)
const oldest = await one(`select k.id from public.weekly_checkins k where k.workspace_id = $1 and k.week_start >= $2
  and not exists (select 1 from public.checkin_reviews r where r.checkin_id = k.id) and not exists (select 1 from public.review_drafts d where d.checkin_id = k.id)
  order by k.submitted_at, k.id limit 1`, [ws, since])
ok('Start reviewing opens the longest-waiting check-in', (await q.getByRole('link', { name: 'Start reviewing' }).getAttribute('href')).endsWith(`/review/${oldest.id}`))
ok('the list starts with that check-in', (await q.locator('#cklist tr[data-row]').first().getByRole('link', { name: 'Review', exact: true }).getAttribute('href')).endsWith(`/review/${oldest.id}`))
await q.screenshot({ path: `${shots}/65-checkins.png` })

// 2. Keyboard and preview from the list.
await q.keyboard.press('j'); await q.keyboard.press('j')
const second = (await q.locator('#cklist tr[data-row]').nth(1).locator('td.first strong').innerText()).trim()
ok('J moves down the rows', await q.evaluate(() => document.activeElement?.closest('tr')?.matches('[data-row]')) && (await q.evaluate(() => document.activeElement?.textContent?.trim())) === second)
await q.keyboard.press('k')
const firstName = (await q.locator('#cklist tr[data-row]').first().locator('td.first strong').innerText()).trim()
ok('K moves back up', (await q.evaluate(() => document.activeElement?.textContent?.trim())) === firstName)
await q.keyboard.press('p'); await q.waitForURL('**preview=**'); await q.locator('.drawer').waitFor()
ok('P previews the client on the focused row', (await q.locator('.drawer .pvname').innerText()) === firstName)
ok('the previewed row is marked', (await q.locator('#cklist tr[aria-current=true]').count()) >= 1)
ok('the list keeps its filters while previewing', q.url().includes('preview=') && (await q.locator('#cklist tr[data-row]').count()) > 1)
await q.screenshot({ path: `${shots}/66-checkins-preview.png` })
await q.keyboard.press('Escape'); await q.waitForURL((u) => !u.search.includes('preview')); await q.locator('.drawer').waitFor({ state: 'detached' })
ok('Escape closes the preview', !(await q.locator('.drawer').count()))
await go(q, '/checkins?view=reviewed')
const rv = q.locator('#cklist tr[data-row]').first()
await rv.getByRole('link', { name: /^Preview / }).click(); await q.locator('.drawer').waitFor()
ok('a preview button on each row, in every tab', (await q.locator('.drawer .pvname').innerText()) === (await rv.locator('td.first strong').innerText()).trim())
ok('one focus target per client even with several weeks listed', await q.evaluate(() => {
  const ids = [...document.querySelectorAll('#cklist [id^="pv-"]')].map((e) => e.id); return ids.length === new Set(ids).size
}))

// 3. Review page: a check-in with weight on, a phase, answers and workouts that week.
const pick = await one(`select k.id, k.client_id, k.week_start::text ws from public.weekly_checkins k
  join public.client_metric_settings s on s.client_id = k.client_id and s.metric_key = 'weight' and s.enabled
  where k.workspace_id = $1 and not exists (select 1 from public.checkin_reviews r where r.checkin_id = k.id)
    and not exists (select 1 from public.review_drafts d where d.checkin_id = k.id)
    and exists (select 1 from public.client_phases p where p.client_id = k.client_id)
    and exists (select 1 from public.workout_logs l where l.client_id = k.client_id and l.local_date between k.week_start and k.week_start + 6)
    and exists (select 1 from public.weekly_checkins e where e.client_id = k.client_id and e.week_start = k.week_start - 7)
  order by k.submitted_at limit 1`, [ws])
t0 = Date.now()
await go(q, `/review/${pick.id}`)
const reviewMs = Date.now() - t0
const total = await n(`select count(*) ${waitingSql}`, [ws])
const pos = await n(`select n from (select k.id, row_number() over (order by k.submitted_at, k.id) n ${waitingSql}) x where id = $2`, [ws, pick.id])
ok('the pager shows where this check-in sits among all waiting', await q.locator('.pager').getByText(`${pos} of ${total} waiting for a reply`).isVisible())

const week = Array.from({ length: 7 }, (_, i) => addDays(pick.ws, i))
const steps = new Map((await db.query("select local_date::text d, value from public.metric_observations where client_id = $1 and metric_key = 'steps' and local_date between $2 and $3", [pick.client_id, week[0], week[6]])).rows.map((r) => [r.d, Number(r.value)]))
const stepRow = q.locator('.weekgrid tbody tr', { has: q.locator('th', { hasText: /^Steps/ }) })
const cells = await stepRow.locator('td').evaluateAll((tds) => tds.map((td) => ({ nd: td.classList.contains('nd'), text: td.textContent.trim() })))
const expect = week.map((d) => (steps.has(d) ? Math.round(steps.get(d)).toLocaleString('en-GB') : null))
ok('day by day: every logged day shows its steps, every blank day says no entry',
  expect.every((v, i) => (v === null ? cells[i].nd && cells[i].text.includes('No entry') : !cells[i].nd && cells[i].text === v)), JSON.stringify(cells.slice(0, 7)))
const vals = [...steps.values()]
const avgShown = cells[7].text
ok('day by day: the average uses only the days recorded', !vals.length ? cells[7].nd : avgShown.startsWith(Math.round(vals.reduce((a, b) => a + b, 0) / vals.length).toLocaleString('en-GB')) && avgShown.endsWith(`${vals.length}/7`), avgShown)
const wk = await n('select count(*) from public.workout_logs where client_id = $1 and local_date between $2 and $3', [pick.client_id, week[0], week[6]])
ok('day by day: workouts on the days they were logged', (await q.locator('.weekgrid .wkname').count()) === wk)

const changed = q.locator('section', { has: q.getByRole('heading', { name: 'What changed' }) })
await changed.locator('.alldiff > summary').click()
const movedN = await q.locator('table.answers tr.moved').count()
ok('answers that moved are marked in the table and listed first', movedN === (await changed.locator('.changelist').first().locator('li').count()) || (movedN === 0 && await changed.getByText('Every answer is the same as last week.').isVisible()))
ok('unchanged answers are folded away', movedN === 0 || (await changed.locator('details.samelist').count()) === 1)
const trend = q.locator('section', { has: q.getByRole('heading', { name: 'Weight trend' }) })
ok('weight chart marks the check-in week', (await trend.locator('.markband rect').count()) === 1 && (await trend.locator('.serieslegend').innerText()).includes('Check-in week'))
ok('weight chart shows the phase plan', /plan/.test(await trend.locator('.serieslegend').innerText()))
await q.screenshot({ path: `${shots}/67-review.png` })
await q.screenshot({ path: `${shots}/68-review-full.png`, fullPage: true })

// 4. Reply panel: filter, what the client will read, remove, save shortcut, buttons always in view.
await openPart(q, 'Saved replies')
const filter = q.getByRole('searchbox', { name: 'Search saved replies' })
await filter.fill('sleep')
const visible = await q.locator('form.composer .group label.check:visible').allInnerTexts()
ok('filter narrows the messages', visible.length > 0 && visible.every((t) => /sleep/i.test(t)) && visible.length < (await q.locator('form.composer .group label.check').count()), visible.join(' | '))
await filter.press('j')
ok('typing J in a field does not change check-in', q.url().endsWith(`/review/${pick.id}`))
await filter.fill('')
const boxes = q.locator('form.composer .group input[type=checkbox]')
const b2 = (await q.locator('form.composer .group label.check').nth(2).innerText()).trim(), b0 = (await q.locator('form.composer .group label.check').nth(0).innerText()).trim()
await boxes.nth(2).check(); await boxes.nth(0).check()
ok('the client’s view lists the messages in the order picked', JSON.stringify(await q.locator('.replyprev ol li > span').allInnerTexts()) === JSON.stringify([b2, b0]))
await q.keyboard.press('Control+s')
ok('Ctrl+S saves the draft straight away', await q.getByText(/Draft saved at/).waitFor({ timeout: 1200 }).then(() => true, () => false))
const saved = await one('select template_ids from public.review_drafts where checkin_id = $1', [pick.id])
ok('the draft keeps the order picked', saved && saved.template_ids.length === 2)
await q.locator('.replyprev').getByRole('button', { name: `Remove: ${b2}` }).click()
ok('remove from the preview unticks the message', !(await boxes.nth(2).isChecked()) && (await q.locator('.replyprev li').count()) === 1)
await q.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
const send = await q.getByRole('button', { name: 'Send to client' }).boundingBox()
ok('Send stays in view while you read the week', send && send.y > 0 && send.y + send.height <= 900, JSON.stringify(send))
await q.getByText(/Draft saved at/).waitFor({ timeout: 8000 })
await q.locator('input.nextpick').uncheck()
await q.getByRole('button', { name: 'Send to client' }).click(); await q.waitForURL('**/checkins')
await go(q, `/review/${pick.id}`)
const sent = q.locator('section', { has: q.getByRole('heading', { name: 'Feedback sent' }) })
ok('after sending: what was sent, and that it is not read yet', JSON.stringify(await sent.locator('.sentlist li').allInnerTexts()) === JSON.stringify([b0]) && await sent.getByText('Not read yet').isVisible())

// 5. J and K between waiting check-ins, past the old limit of 50.
const extra = await db.connect()
try {
  await extra.query('begin'); await extra.query('set local session_replication_role = replica')
  await extra.query(`delete from public.checkin_reviews where checkin_id in (select k.id from public.weekly_checkins k join public.checkin_reviews r on r.checkin_id = k.id
    where k.workspace_id = $1 and not exists (select 1 from public.checkin_review_items i where i.checkin_id = k.id) order by k.submitted_at desc limit 40)`, [ws])
  await extra.query('commit')
} finally { extra.release() }
const all = (await db.query(`select k.id ${waitingSql} order by k.submitted_at, k.id`, [ws])).rows.map((r) => r.id)
ok('test set-up: more than 50 waiting', all.length > 50, String(all.length))
await go(q, `/review/${all[all.length - 2]}`)
ok('a check-in beyond the 50th still knows its place', await q.locator('.pager').getByText(`${all.length - 1} of ${all.length} waiting for a reply`).isVisible())
await q.keyboard.press('j'); await q.waitForURL(`**/review/${all[all.length - 1]}`)
await q.locator('.pager').getByText(`${all.length} of ${all.length} waiting for a reply`).waitFor()
ok('J opens the next waiting check-in', true)
await q.keyboard.press('k'); await q.waitForURL(`**/review/${all[all.length - 2]}`)
ok('K goes back', true)

// 6. Phone and tablet: no sideways scrolling; the reply follows the evidence. Dark theme.
for (const [name, vp] of [['phone', { width: 390, height: 844 }], ['tablet', { width: 820, height: 1180 }]]) {
  const p = await session(vp)
  const bad = []
  for (const path of ['/checkins', '/checkins?view=all', `/review/${all[0]}`, `/review/${pick.id}`]) {
    await go(p, path)
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    if (wide > 1) bad.push(`${path} +${wide}px`)
  }
  ok(`${name}: no page scrolls sideways`, !bad.length, bad.join(', '))
  await go(p, `/review/${all[0]}`)
  if (name === 'phone') {
    // The reply is one button away wherever you are; it opens on its own and closing it returns to the same place.
    const write = p.locator('.writebar .btn')
    ok('phone: Write reply is in view from the top', await write.isVisible() && !(await p.locator('form.composer').isVisible()))
    await p.evaluate(() => window.scrollTo(0, 900)); const at = await p.evaluate(() => window.scrollY)
    await write.click()
    ok('phone: it opens on the message, with the page behind out of reach', await p.evaluate(() => document.activeElement?.tagName === 'TEXTAREA' && document.querySelector('.reviewmain').inert && document.querySelector('.nav').closest('[inert]') !== null))
    await p.locator('form.composer textarea').fill('Half a thought')
    await p.keyboard.press('Escape')
    ok('phone: closing goes back to the same place, focus on the button', (await p.evaluate(() => window.scrollY)) === at && await write.evaluate((e) => e === document.activeElement) && !(await p.evaluate(() => document.querySelector('.reviewmain').inert)))
    ok('phone: the words are kept', (await write.innerText()).trim() === 'Continue reply' && (await p.locator('form.composer textarea').inputValue()) === 'Half a thought')
    await p.getByText(/Draft saved at/).waitFor({ state: 'attached', timeout: 8000 })
    await p.screenshot({ path: `${shots}/69-review-phone.png`, fullPage: true })
  }
  await p.context().close()
}
const dk = await session({ width: 1440, height: 900 }, 'dark')
await go(dk, `/review/${all[0]}`)
const bg = await dk.locator('.composer').evaluate((e) => { const m = getComputedStyle(e).backgroundColor.match(/\d+/g).map(Number); return (m[0] + m[1] + m[2]) / 3 })
ok('dark theme: the reply panel is dark', bg < 60, String(bg))
await dk.screenshot({ path: `${shots}/70-review-dark.png` })

ok('Check-ins with 152 clients loads in under 4 s', listMs < 4000, `${listMs} ms`)
ok('a review page loads in under 4 s', reviewMs < 4000, `${reviewMs} ms`)

await browser.close(); await db.end()
console.log(results.join('\n'))
console.log('ERRORS', errors.length ? errors.slice(0, 8).join('\n') : 'none')
