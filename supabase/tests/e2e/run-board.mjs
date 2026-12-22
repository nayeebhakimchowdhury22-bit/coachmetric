// CM17 noticeboard in a real browser. Run after reset.sh. Invented people and text only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
import { createRequire } from 'node:module'
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const shots = '/mnt/project-files/coachmetric/redesign'
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 150)) } }
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0]
const avery = (await one("select id from public.client_profiles where display_name = 'Avery Example'")).id
const blake = (await one("select id from public.client_profiles where display_name = 'Blake Example'")).id
const today = (await one('select app.local_today($1)::text t', [ws])).t
// A Saturday 1 to 2 weeks ahead, 09:00 local.
const sat = (() => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 7 + ((6 - d.getUTCDay() + 7) % 7)); return d.toISOString().slice(0, 10) })()

const browser = await chromium.launch()
const page = async (who, viewport, scale = 1) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); return p
}
// Serious or critical WCAG 2.2 AA problems on the open page.
const axe = async (p) => {
  await p.addScriptTag({ path: AXE })
  return p.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const out = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })
    return out.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((x) => x.target.join(' ')).join(' | ')}`)
  })
}
const item = (title) => one('select * from public.board_items where workspace_id = $1 and title = $2', [ws, title])
const newItem = async (q, kind) => {
  await q.goto(`${B}/coach/${ws}/board`, { waitUntil: 'networkidle' })
  await q.locator('details.newmenu > summary').first().click()
  await q.locator('.newmenupop').first().getByRole('link', { name: new RegExp(`^${kind}`) }).click()
  await q.waitForURL(/\/board\/new\?kind=/)
  await q.waitForLoadState('networkidle')
}
const publish = async (q) => { await q.getByRole('button', { name: 'Publish' }).click(); await q.waitForURL(/\/board\/[0-9a-f-]{36}$/); await q.waitForLoadState('networkidle') }

// 1. Empty board, then a guide for everyone with a live preview.
const q = await page('coach', { width: 1280, height: 900 }, 2)
await q.goto(`${B}/coach/${ws}/board`, { waitUntil: 'networkidle' })
ok('Noticeboard is in the coach sidebar', (await q.getByRole('navigation', { name: /main|primary|sections/i }).or(q.locator('nav.nav')).first().getByRole('link', { name: 'Noticeboard' }).count()) >= 1)
ok('empty board explains what it is for', (await q.getByRole('heading', { name: 'Nothing on the board yet' }).count()) === 1)
await newItem(q, 'Guide')
await q.fill('#b-title', 'How to log a workout')
await q.fill('#b-body', 'Open Train.\nTap today\'s session.\nEnter each set as you go.')
await q.fill('#b-link', 'https://video.example.com/log-a-workout')
const pv = q.getByLabel('Preview')
const pvt = await pv.innerText()
ok('preview shows the guide as a client sees it', pvt.includes('How to log a workout') && pvt.includes('Watch the video') && pvt.includes('video.example.com'), pvt.replace(/\s+/g, ' '))
await q.screenshot({ path: `${shots}/80-board-editor-guide.png` })
await publish(q)
const guide = await item('How to log a workout')
ok('guide published for everyone', guide?.status === 'published' && guide.audience === 'everyone' && guide.kind === 'guide' && guide.body.includes('\n'))

// 2. An event for Avery only.
await newItem(q, 'Event')
await q.fill('#b-title', 'Saturday park session')
await q.fill('#b-starts', `${sat}T09:00`)
await q.fill('#b-ends', `${sat}T10:00`)
await q.fill('#b-place', 'Victoria Park, main gate')
await q.fill('#b-body', 'Bring water and a mat.')
await q.getByRole('radio', { name: /Chosen clients/ }).check()
await q.getByRole('checkbox', { name: 'Avery Example' }).check()
const evPrev = await pv.innerText()
ok('event preview shows date, place and the reply buttons', evPrev.includes('09:00 to 10:00') && evPrev.includes('Victoria Park') && evPrev.includes('Can you come?'), evPrev.replace(/\s+/g, ' '))
await q.screenshot({ path: `${shots}/81-board-editor-event.png` })
await publish(q)
const event = await item('Saturday park session')
const recips = (await db.query('select client_id from public.board_recipients where item_id = $1', [event.id])).rows.map((r) => r.client_id)
ok('event saved for Avery only, in the workspace time zone', event?.status === 'published' && event.audience === 'selected' && recips.length === 1 && recips[0] === avery && event.time_zone === 'Europe/London')

// 3. A poll, and a post left as a draft.
await newItem(q, 'Poll')
await q.fill('#b-title', 'Which evening suits a group session?')
await q.fill('#b-opt-0', 'Tuesday')
await q.fill('#b-opt-1', 'Wednesday')
await q.getByRole('button', { name: 'Add an option' }).click()
await q.fill('#b-opt-2', 'Thursday')
await publish(q)
const poll = await item('Which evening suits a group session?')
const opts = (await db.query('select id, label from public.board_poll_options where item_id = $1 order by position', [poll.id])).rows
ok('poll published with three options', poll?.status === 'published' && opts.map((o) => o.label).join() === 'Tuesday,Wednesday,Thursday')
await newItem(q, 'Update')
await q.fill('#b-title', 'Gym closed on Monday')
await q.fill('#b-body', 'The studio is shut for a deep clean.')
await q.getByRole('button', { name: 'Save draft' }).click()
await q.waitForURL(/\/board\/[0-9a-f-]{36}$/)
const draft = await item('Gym closed on Monday')
ok('update saved as a draft', draft?.status === 'draft')

// 4. The coach list.
await q.goto(`${B}/coach/${ws}/board`, { waitUntil: 'networkidle' })
const table = q.locator('table.boardtable')
const tt = await table.innerText()
ok('live list shows three items with type and audience', (await table.locator('tbody tr').count()) === 3 && tt.includes('Guide') && tt.includes('1 client') && tt.includes('Everyone') && tt.includes('No votes yet'), tt.replace(/\s+/g, ' ').slice(0, 300))
const tabs = await q.getByRole('navigation', { name: 'Noticeboard status' }).innerText()
ok('status tabs count live, drafts and archived', /Live\s*3/.test(tabs) && /Drafts\s*1/.test(tabs) && /Archived\s*0/.test(tabs), tabs.replace(/\s+/g, ' '))
await q.screenshot({ path: `${shots}/82-board-coach-list.png` })

// 5. Preview as a new client: Everyone items only, no drafts, no chosen-client items.
await q.getByRole('link', { name: 'Preview as a new client' }).click()
await q.waitForURL(/\/board\/preview$/); await q.waitForLoadState('networkidle')
const prev = await q.getByLabel('Client view').innerText()
ok('preview shows the guide and poll but not the event or the draft', prev.includes('How to log a workout') && prev.includes('Which evening') && !prev.includes('Saturday park') && !prev.includes('Gym closed'), prev.replace(/\s+/g, ' ').slice(0, 300))
// Coach pages stream behind a loading state, so the not-found page arrives with the page rather than as a 404 status.
await q.goto(`${B}/coach/${ws}/board/preview/${event.id}`, { waitUntil: 'networkidle' })
ok('the preview will not open a chosen-client item', (await q.getByRole('heading', { name: 'Not found' }).count()) === 1 && !(await q.locator('main').innerText()).includes('Saturday park'))

// 6. Avery, on a phone: the board, the event reply and a vote changed twice.
const a = await page('avery', { width: 390, height: 844 }, 2)
await a.goto(`${B}/c/${ws}/board`, { waitUntil: 'networkidle' })
const at = await a.locator('main').innerText()
ok('Avery sees the guide, the event and the poll', at.includes('How to log a workout') && at.includes('Saturday park session') && at.includes('Which evening') && !at.includes('Gym closed'), at.replace(/\s+/g, ' ').slice(0, 300))
ok('event is under Coming up with a Reply badge, poll says Vote now', (await a.getByRole('region', { name: 'Coming up' }).innerText()).includes('Reply') && at.includes('Vote now'))
await a.screenshot({ path: `${shots}/83-board-client-list-phone.png` })
let ax = await axe(a)
ok('client board list passes the accessibility scan', !ax.length, ax.join('; '))
await a.getByRole('link', { name: 'Saturday park session' }).click()
await a.waitForURL(new RegExp(`/c/${ws}/board/${event.id}$`)); await a.waitForLoadState('networkidle')
await a.getByRole('button', { name: 'Going' }).click()
await a.getByText("Thanks, you're down as going.").waitFor()
await a.getByRole('button', { name: "Can't make it" }).click()
await a.getByText("Thanks, your coach knows you can't make it.").waitFor()
const r1 = await until(async () => { const r = (await db.query('select response from public.board_rsvps where item_id = $1', [event.id])).rows; return r.length === 1 && r[0].response === 'not_going' ? r : null })
ok('changing the reply updates it in place', !!r1)
await a.reload({ waitUntil: 'networkidle' })
ok('the chosen reply shows as pressed after a reload', (await a.getByRole('button', { name: "Can't make it" }).getAttribute('aria-pressed')) === 'true')
await a.screenshot({ path: `${shots}/84-board-client-event-phone.png` })
ax = await axe(a)
ok('client event page passes the accessibility scan', !ax.length, ax.join('; '))

await a.goto(`${B}/c/${ws}/board/${poll.id}`, { waitUntil: 'networkidle' })
await a.getByRole('radio', { name: 'Tuesday' }).check()
await a.getByRole('button', { name: 'Vote' }).click()
await a.getByText('Thanks for voting.').waitFor()
for (const pick of ['Wednesday', 'Thursday']) {
  await a.getByRole('button', { name: 'Change my vote' }).click()
  await a.getByRole('radio', { name: pick }).check()
  await a.getByRole('button', { name: 'Change vote' }).click()
  await a.getByText('Vote changed.').waitFor()
}
const v = await until(async () => { const r = (await db.query('select o.label from public.board_votes v join public.board_poll_options o on o.id = v.option_id where v.item_id = $1', [poll.id])).rows; return r.length === 1 && r[0].label === 'Thursday' ? r : null })
ok('a vote changed twice counts as one response', !!v)
await a.waitForLoadState('networkidle')
const res = await a.locator('.bresults').innerText()
ok('results show 100% for Thursday with Your vote', /Thursday\s*Your vote\s*100%/.test(res), res.replace(/\s+/g, ' '))
await a.screenshot({ path: `${shots}/85-board-client-poll-phone.png` })
ax = await axe(a)
ok('client poll results pass the accessibility scan', !ax.length, ax.join('; '))

// Client pages stream behind a loading screen, so a missing item answers 200 with the Not found page: wait for the heading.
const notFound = async (pg, resp) => resp?.status() === 404 || await pg.getByRole('heading', { name: 'Not found' }).waitFor({ timeout: 8000 }).then(() => true, () => false)
// 7. Blake: no event, and the old event link is not found. Blake votes; no names reach clients.
const b = await page('blake', { width: 1280, height: 900 })
await b.goto(`${B}/c/${ws}/board`, { waitUntil: 'networkidle' })
const bt = await b.locator('main').innerText()
ok('Blake sees Everyone items only', bt.includes('How to log a workout') && bt.includes('Which evening') && !bt.includes('Saturday park'))
let resp = await b.goto(`${B}/c/${ws}/board/${event.id}`)
ok('Blake gets not found for the event link', await notFound(b, resp) && !(await b.locator('main').innerText()).includes('Saturday park'))
await b.goto(`${B}/c/${ws}/board/${poll.id}`, { waitUntil: 'networkidle' })
await b.getByRole('radio', { name: 'Thursday' }).check()
await b.getByRole('button', { name: 'Vote' }).click()
await b.getByText('Thanks for voting.').waitFor()
await b.waitForLoadState('networkidle')
const bres = await b.locator('main').innerText()
ok('Blake sees totals and no other names', bres.includes('2 votes') && !bres.includes('Avery'), bres.replace(/\s+/g, ' ').slice(0, 300))

// 8. Coach sees named answers.
await q.goto(`${B}/coach/${ws}/board/${poll.id}`, { waitUntil: 'networkidle' })
const pans = await q.getByRole('region', { name: 'Answers' }).innerText()
ok('coach sees who voted for what', /Thursday[\s\S]*2 · 100%[\s\S]*Avery Example, Blake Example/.test(pans), pans.replace(/\s+/g, ' '))
ok('poll options are fixed once people have voted', await q.locator('#b-opt-0').isDisabled())
await q.screenshot({ path: `${shots}/86-board-coach-poll-answers.png` })

// 9. Revoke Avery from the event and add Blake: Avery's old link stops working.
await q.goto(`${B}/coach/${ws}/board/${event.id}`, { waitUntil: 'networkidle' })
const eans = await q.getByRole('region', { name: 'Answers' }).innerText()
ok('event answers name Avery under can\'t make it', /Can't make it\s*1\s*Avery Example/.test(eans), eans.replace(/\s+/g, ' '))
await q.getByRole('checkbox', { name: 'Avery Example' }).uncheck()
await q.getByRole('checkbox', { name: 'Blake Example' }).check()
await q.getByRole('button', { name: 'Save changes' }).click()
const moved = await until(async () => { const r = (await db.query('select client_id from public.board_recipients where item_id = $1', [event.id])).rows; return r.length === 1 && r[0].client_id === blake })
ok('event list changed to Blake', !!moved)
resp = await a.goto(`${B}/c/${ws}/board/${event.id}`)
ok('Avery retrying the old event link gets not found', await notFound(a, resp) && !(await a.locator('main').innerText()).includes('Saturday park'))
await b.goto(`${B}/c/${ws}/board`, { waitUntil: 'networkidle' })
ok('Blake now sees the event', (await b.locator('main').innerText()).includes('Saturday park session'))
const bAlert = await one("select count(*)::int n from public.notifications where kind = 'board_posted' and subject_id = $1 and client_id = $2", [event.id, blake])
ok('Blake got one alert when added', bAlert.n === 1)

// 10. Alerts open the item; another workspace sees nothing.
await a.goto(`${B}/c/${ws}/alerts`, { waitUntil: 'networkidle' })
ok('Avery has a board alert with the title', (await a.locator('main').innerText()).includes('New on the board: How to log a workout'))
const o = await page('other', { width: 1280, height: 900 })
resp = await o.goto(`${B}/coach/${ws}/board`)
ok('another coach cannot open this board', resp?.status() === 404)
resp = await o.goto(`${B}/coach/${ws}/board/${guide.id}`)
ok('or one of its items', resp?.status() === 404)

// 11. Archive the guide; delete the draft.
await q.goto(`${B}/coach/${ws}/board/${guide.id}`, { waitUntil: 'networkidle' })
await q.getByRole('button', { name: 'Archive' }).click()
await until(async () => (await item('How to log a workout')).status === 'archived')
resp = await a.goto(`${B}/c/${ws}/board/${guide.id}`)
ok('an archived guide is gone for clients', await notFound(a, resp) && !(await a.locator('main').innerText()).includes('How to log a workout'))
await q.goto(`${B}/coach/${ws}/board/${draft.id}`, { waitUntil: 'networkidle' })
await q.getByRole('button', { name: 'Delete draft' }).click()
await q.getByRole('button', { name: 'Delete for good' }).click()
await q.waitForURL(/\/board\?view=drafts$/)
ok('draft deleted', !(await item('Gym closed on Monday')))

console.log(results.join('\n'))
console.log(errors.length ? `ERRORS\n${errors.join('\n')}` : 'no page errors')
await browser.close(); await db.end()
process.exit(results.some((r) => r.startsWith('FAIL')) || errors.length ? 1 : 0)
