// Phase 1 acceptance gate, end to end in real browsers against the local stack. Run after reset.sh.
// An invited client joins, answers intake, sends a check-in; the coach drafts, leaves, resumes and
// sends once; the client sees feedback and dated actions; another business sees none of it.
// Invented people only. Email sending is off, so the invitation link is read from the page.
import { chromium } from 'playwright'
import fs from 'node:fs'
import { startCheckin, openPart } from './phone.mjs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const browser = await chromium.launch()
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const shot = (p, n) => p.screenshot({ path: `/tmp/e2e/${n}.png`, fullPage: true })
fs.mkdirSync('/tmp/e2e', { recursive: true })
async function ctxFor(who, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } })
  if (who) await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${who ?? 'dana'}: ${e.message}`)); return p
}
await db.query('update public.app_controls set email = false')

// 1. The coach invites Dana.
const q = await ctxFor('coach', 1280)
await q.goto(`${B}/coach/${ws}/invite`, { waitUntil: 'networkidle' })
await q.fill('#invite-email', 'gate-dana@example.com')
await q.getByRole('button', { name: 'Create invitation' }).click()
const link = (await q.locator('code').first().textContent()).trim().replace(/^https?:\/\/[^/]+/, B)
ok('invitation created with a one-time link', /\/join#[0-9a-f]{64}$/.test(link))

// 2. Dana opens the link on a phone, signs in with the emailed code and joins.
const d = await ctxFor(null, 390)
await d.goto(link, { waitUntil: 'networkidle' })
await d.fill('#email', 'gate-dana@example.com'); await d.getByRole('button', { name: 'Email me a code' }).click()
await d.fill('#code', '123456'); await d.getByRole('button', { name: 'Continue' }).click()
await d.fill('#new-password', 'kettle river lamp'); await d.getByRole('button', { name: 'Save and continue' }).click()
// The words around the privacy link must read as one paragraph, not as narrow columns beside each other.
await d.locator('#notice').waitFor()
ok('privacy notice tick-box text reads as one paragraph on a phone', await d.locator('label:has(#notice)').evaluate((l) => {
  const link = l.querySelector('a'), left = (n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect().left }
  return Math.abs(left(link.nextSibling) - left(link.previousSibling)) < 2
}))
await d.fill('#name', 'Dana Example'); await d.check('#adult'); await d.check('#notice')
await d.getByRole('button', { name: 'Join' }).click()
await d.waitForURL(`**/c/${ws}`)
ok('client joined and lands on Today', true)

// 3. Intake.
await d.getByText('Tell your coach about you.').click(); await d.waitForURL('**/intake')
const f = d.locator('form fieldset')
for (const i of [0, 1, 3, 4]) await f.nth(i).locator('label').first().click()
await f.nth(2).locator('input[type=number]').fill('3')
await f.nth(6).locator('.scalerow label').nth(2).click()
await d.getByRole('button', { name: 'Send my answers' }).click(); await d.waitForURL('**?intake=done')
ok('intake completed', (await db.query("select count(*)::int n from public.intake_submissions s join public.client_profiles c on c.id = s.client_id where c.display_name = 'Dana Example'")).rows[0].n === 1)

// 4. Weekly check-in. Dana joined in an earlier week, so last week's is open (someone who joined today owes nothing yet).
await db.query("update public.client_profiles set created_at = now() - interval '10 days' where display_name = 'Dana Example'")
await d.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' })
await startCheckin(d)
const cf = d.locator('form', { has: d.getByRole('button', { name: 'Send to my coach' }) }).locator('fieldset')
for (let i = 0, n = await cf.count(); i < n; i++) await cf.nth(i).locator('label').first().click()
await d.getByRole('button', { name: 'Send to my coach' }).click()
await d.getByText(/Your check-in is with your coach|check-in (for the week of .*)?is done/).first().waitFor().catch(async (e) => { await d.screenshot({ path: '/tmp/gate-fail.png', fullPage: true }); throw e })
const cid = (await db.query("select k.id from public.weekly_checkins k join public.client_profiles c on c.id = k.client_id where c.display_name = 'Dana Example'")).rows[0]?.id
ok('check-in submitted', !!cid)

// 5. The coach reviews: drafts, leaves, comes back, sends with a double click.
await q.goto(`${B}/coach/${ws}/checkins`, { waitUntil: 'networkidle' })
await q.getByRole('link', { name: /Dana Example/ }).first().click(); await q.waitForURL(`**/review/${cid}`)
await openPart(q, 'Saved replies'); await q.locator('form.composer .group input[type=checkbox]').first().check()
await openPart(q, 'Weekly actions'); await q.locator('.actpick input[type=checkbox]').nth(1).check()
await q.getByText(/Draft saved at/).waitFor({ timeout: 8000 })
await q.goto(`${B}/coach/${ws}`, { waitUntil: 'networkidle' })
await q.goto(`${B}/coach/${ws}/checkins?view=drafts`, { waitUntil: 'networkidle' })
ok('draft listed under Drafts', await q.getByText('Dana Example').isVisible())
await q.getByRole('link', { name: /Dana Example/ }).first().click(); await q.waitForURL(`**/review/${cid}`); await q.locator('form.composer').waitFor()
ok('draft resumes with the choices kept', (await q.locator('form.composer input[type=checkbox]:checked:not(.nextpick)').count()) === 2)
await q.getByRole('button', { name: 'Send to client' }).dblclick(); await q.waitForURL((u) => u.pathname.endsWith('/checkins') || (u.pathname.includes('/review/') && !u.pathname.endsWith(cid)))
const sent = (await db.query('select (select count(*) from public.checkin_reviews where checkin_id = $1)::int r, (select count(*) from public.checkin_review_items where checkin_id = $1)::int i, (select count(*) from public.client_actions where checkin_id = $1)::int a, (select count(*) from public.notifications n join public.client_profiles c on c.membership_id = n.recipient_id where c.display_name = $2 and n.kind = $3)::int note', [cid, 'Dana Example', 'feedback_sent'])).rows[0]
ok('sent exactly once, with one message, one action and one notification', sent.r === 1 && sent.i === 1 && sent.a === 1 && sent.note === 1, JSON.stringify(sent))

// 6. Dana sees the feedback and the dated action.
await d.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' })
ok('client sees feedback with a dated action', await d.getByRole('button', { name: 'Got it' }).isVisible() && await d.getByText(/^Due /).first().isVisible())
const from = await d.locator('.feedfrom').first().innerText().catch(() => '')
ok('feedback names the coach who wrote it (CM19)', /^From \S/.test(from) && !from.includes('Your coach'), from)
await d.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
ok('client Today lists the action', await d.getByRole('heading', { name: 'Actions from your coach' }).isVisible())
await shot(d, '17-gate-client-today')

// 7. Another business sees none of it.
const o = await ctxFor('other', 1280)
const otherWs = (await db.query("select w.id from public.workspaces w where w.name = 'Other Coaching Co'")).rows[0].id
await o.goto(`${B}/coach/${ws}/review/${cid}`, { waitUntil: 'networkidle' })
ok('other coach cannot open the review', await o.getByRole('heading', { name: 'Not found' }).isVisible())
await o.goto(`${B}/coach/${otherWs}/checkins?view=reviewed`, { waitUntil: 'networkidle' })
ok('other coach\'s own queue has no Dana', !(await o.getByText('Dana Example').count()))
await o.goto(`${B}/coach/${otherWs}/clients?q=Dana`, { waitUntil: 'networkidle' })
ok('other coach\'s search finds no Dana', !(await o.getByText('Dana Example').count()) && await o.locator('.emptystate').first().isVisible())

console.log(results.join('\n'))
console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
await browser.close(); await db.end()
