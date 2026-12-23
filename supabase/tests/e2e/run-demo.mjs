// Booking a demo from the website, signed out: from the homepage, through the details and the calendar, to the two emails
// and the diary links. Also a time that goes while someone is choosing, a visitor abroad, the keyboard, widths and axe.
// Same setup as run-emails.mjs (CRON_SECRET, a mocked api.resend.com writing /tmp/sent.jsonl). Run after reset.sh.
import { chromium } from 'playwright'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import pg from 'pg'
const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000', T = process.env.CRON_SECRET, SHOTS = process.env.SHOTS
const results = [], errors = [], ok = (n, c, x = '') => results.push(`${c ? 'PASS' : 'FAIL'} ${n}${x ? ' — ' + x : ''}`)
await db.query("insert into public.job_tokens (name, digest) values ('email_job', sha256(convert_to($1, 'UTF8'))) on conflict (name) do update set digest = excluded.digest", [T])
await db.query('delete from public.demo_bookings')
fs.rmSync('/tmp/sent.jsonl', { force: true })
const sent = () => fs.existsSync('/tmp/sent.jsonl') ? fs.readFileSync('/tmp/sent.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []
const browser = await chromium.launch()
const open = async (o = {}) => {
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Europe/London', ...o }), p = await c.newPage()
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  return p
}
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }) }
const violations = async (p) => { await p.evaluate(fs.readFileSync(axe, 'utf8')); return p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id}: ${v.nodes[0].target}`)) }
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
const details = async (p, name, email, best) => { await p.getByLabel('Name').fill(name); await p.getByLabel('Email address').fill(email); await p.getByText(best, { exact: true }).click(); await p.getByRole('button', { name: 'See available times' }).click(); await p.getByRole('heading', { name: 'Pick a day and time' }).waitFor() }
const days = (p) => p.locator('.dm-cal button'), times = (p) => p.locator('.dm-slots button')

const p = await open()
await p.goto(B + '/'); await p.locator('.mk-hero').getByRole('link', { name: 'Book a 15 minute demo' }).click()
await p.getByRole('heading', { name: 'Book a 15 minute demo' }).waitFor()
await p.getByRole('button', { name: 'See available times' }).click()
ok('empty details are explained, and the first one is focused', await p.locator('.dm-err').count() === 3 && await p.evaluate(() => document.activeElement.id === 'dm-name'))
await shot(p, '0-errors'); ok('axe: details', !(await violations(p)).length, (await violations(p)).join('; '))
await details(p, 'Jordan Hale', 'jordan@example.com', 'Evenings')
await shot(p, '2-calendar')
ok('axe: calendar', !(await violations(p)).length, (await violations(p)).join('; '))
ok('the open day has an evening time', await p.getByText('Evening · suits you best').isVisible())
// Every offered time is inside the founder's hours, and no day shows more than 40%.
const seen = {}
for (let i = 0; i < await days(p).count(); i++) { await days(p).nth(i).click(); seen[(await p.locator('.dm-times h3').innerText())] = await times(p).allInnerTexts() }
const mins = (t) => { const [, h, m, a] = /^(\d+):(\d\d)(am|pm)$/.exec(t); return (h % 12 + (a === 'pm' ? 12 : 0)) * 60 + +m }
ok('no Sundays; hours and the 40% hold on every day', Object.entries(seen).every(([d, t]) => { const sat = d.startsWith('Saturday'); return !d.startsWith('Sunday') && t.length <= (sat ? 10 : 16) && t.every((x) => mins(x) >= (sat ? 720 : 600) && mins(x) <= (sat ? 1065 : 1185)) }), `${Object.keys(seen).length} days`)
await p.reload(); await details(p, 'Jordan Hale', 'jordan@example.com', 'Evenings')
await days(p).nth(3).click()
const label = await p.locator('.dm-times h3').innerText(), again = await times(p).allInnerTexts()
ok('reloading offers the same times', again.join() === seen[label].join())
// Someone else takes the time first.
await times(p).nth(2).click()
const rival = await open()
await rival.goto(B + '/demo'); await details(rival, 'Sam Early', 'sam@example.com', 'I’m flexible'); await days(rival).nth(3).click(); await times(rival).nth(2).click()
await rival.getByRole('button', { name: 'Book this time' }).click(); await rival.getByRole('heading', { name: 'You’re booked in' }).waitFor()
await p.getByRole('button', { name: 'Book this time' }).click()
ok('a time that has just gone is explained and disappears', await p.getByText('that time has just gone').waitFor().then(() => true, () => false) && await times(p).count() === again.length - 1)
// The keyboard alone.
await times(p).last().focus(); await p.keyboard.press('Enter'); const chosen = await p.locator('.dm-chosen').innerText()
await p.getByRole('button', { name: 'Book this time' }).focus(); await p.keyboard.press('Enter')
await p.getByRole('heading', { name: 'You’re booked in' }).waitFor()
ok('booked, and the heading is focused', await p.evaluate(() => document.activeElement.id === 'dm-h') && (await p.locator('.dm-when').innerText()) === chosen, chosen)
await shot(p, '3-booked'); ok('axe: booked', !(await violations(p)).length, (await violations(p)).join('; '))
const run = async () => { const r = await fetch(`${B}/api/jobs/email?run=waiting`, { headers: { Authorization: `Bearer ${T}` } }); if (!r.ok) throw new Error('job ' + r.status) }
await run(); await run()
const m = sent().filter((x) => JSON.stringify(x).includes('Jordan')), guest = m.find((x) => x.to[0] === 'jordan@example.com'), host = m.find((x) => x.to[0] === 'info@coachmetric.app')
ok('one confirmation and one notice, however often the job runs', m.length === 2 && !!guest && !!host && sent().length === 4)
ok('the notice has the name, the address and when suits them', ['Jordan Hale', 'jordan@example.com', 'Evenings', chosen].every((s) => host.text.includes(s)) && host.reply_to === 'jordan@example.com', host.subject)
ok('both carry a calendar file', m.every((x) => Buffer.from(x.attachments[0].content, 'base64').toString().startsWith('BEGIN:VCALENDAR')))
if (SHOTS) for (const [n, x] of [['email-guest', guest], ['email-host', host]]) { const e = await open({ viewport: { width: 700, height: 900 }, deviceScaleFactor: 2 }); await e.route('**/icons/*', (r) => r.fulfill({ path: 'public/icons/icon-192.png' })); await e.setContent(x.html); await e.waitForTimeout(300); await shot(e, n) }
const link = guest.text.match(/Add to your diary: (\S+)/)[1]
const d = await open(); await d.goto(link)
ok('the email’s button opens the diary page', await d.getByRole('heading', { name: 'Add your demo to your diary' }).isVisible() && await d.getByText(chosen).isVisible())
const file = await d.request.get(B + await d.getByRole('link', { name: 'Apple or other calendar' }).getAttribute('href'))
ok('its calendar file downloads', file.status() === 200 && file.headers()['content-type'].startsWith('text/calendar') && (await file.text()).includes('SUMMARY:CoachMetric demo'))
await shot(d, '4-diary')
await d.goto(link.replace(/t=\d/, 't=9')).catch(() => {}); ok('a changed link is refused', await d.getByText('This link doesn’t work').isVisible())
// Abroad, on a phone.
const s = await open({ timezoneId: 'Australia/Sydney', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await s.goto(B + '/demo'); await shot(s, '5-phone-details'); await details(s, 'Kit Away', 'kit@example.com', 'Mornings')
ok('a visitor abroad sees their own time zone with UK time beside it', await s.getByText('Sydney', { exact: true }).isVisible() && / UK$/.test(await times(s).first().innerText()))
await times(s).first().click(); await shot(s, '6-phone-calendar')
ok('axe: phone', !(await violations(s)).length, (await violations(s)).join('; '))
await s.getByRole('button', { name: 'Book this time' }).click(); await s.getByRole('heading', { name: 'You’re booked in' }).waitFor()
ok('the booking keeps both times', /UK time \(.*Sydney time\)/.test(await s.locator('.dm-when').innerText()), await s.locator('.dm-when').innerText())
// A robot fills the hidden box.
const bot = await open(); await bot.goto(B + '/demo'); await bot.evaluate(() => { const i = document.querySelector('#dm-website'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'x'); i.dispatchEvent(new Event('input', { bubbles: true })) })
await details(bot, 'Robot', 'bot@example.com', 'I’m flexible'); await times(bot).first().click(); await bot.getByRole('button', { name: 'Book this time' }).click(); await bot.getByText('couldn’t book that').waitFor()
ok('nothing is booked for a robot', (await db.query('select count(*)::int n from public.demo_bookings')).rows[0].n === 3)
for (const w of [320, 360, 768, 1080, 1440]) { const x = await open({ viewport: { width: w, height: 800 } }); await x.goto(B + '/demo'); const a = await fits(x); await details(x, 'Wide', 'w@example.com', 'Afternoons'); ok(`fits ${w}px`, a && await fits(x)); await x.context().close() }
ok('no page or console errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
await browser.close(); await db.end()
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
