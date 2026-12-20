// Founder page and branded invite preview in a real browser. Run after reset.sh with the app on :3000.
// Optional SHOTS=/some/folder saves screenshots. People are invented.
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const SHOTS = process.env.SHOTS
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const q1 = async (sql, p) => (await db.query(sql, p)).rows[0]
const B = 'http://localhost:3000'
const errors = [], results = [], external = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const shot = async (p, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, name), fullPage: true }) } }
const browser = await chromium.launch()
async function as(who) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`))
  p.on('request', (r) => { const h = new URL(r.url()).hostname; if (h !== 'localhost' && h !== '127.0.0.1' && !r.url().startsWith('data:') && !r.url().startsWith('blob:') && !r.url().startsWith('about:')) external.push(r.url()) })
  return p
}
const coachId = (await q1("select user_id from public.memberships where workspace_id = $1 and role = 'owner'", [ws])).user_id

// 1. Not an admin yet: no founder page, no founder card in Settings.
const coach = await as('coach')
await coach.goto(`${B}/admin/coaches`, { waitUntil: 'networkidle' })
ok('a coach who is not an admin gets Not found', await coach.getByRole('heading', { name: /not found/i }).first().isVisible())
await coach.goto(`${B}/coach/${ws}/settings`, { waitUntil: 'networkidle' })
ok('no founder tools for a normal coach', (await coach.getByText('Founder tools').count()) === 0)

// 2. The branded invite preview is the real email in a sandboxed frame.
const frame = coach.locator('iframe.mailframe')
ok('invite preview frame shown', await frame.count() === 1)
ok('preview frame is sandboxed', (await frame.getAttribute('sandbox')) === '')
const doc = await frame.getAttribute('srcdoc')
ok('preview has the three steps and the button', (doc.match(/class="e-step"/g) ?? []).length === 3 && doc.includes('class="e-btn"'))
await frame.scrollIntoViewIfNeeded(); await shot(coach, 'f1-settings-preview.png')

// 3. Admin: founder page lists the workspace with its plan and places.
await db.query('insert into public.platform_admins (user_id) values ($1) on conflict do nothing', [coachId])
await coach.goto(`${B}/coach/${ws}/settings`, { waitUntil: 'networkidle' })
ok('founder tools card for an admin', await coach.getByText('Founder tools').isVisible())
await coach.getByRole('link', { name: /Coaches and plans/ }).click()
await coach.waitForURL(/\/admin\/coaches/)
await coach.getByRole('table').waitFor()
const biz = (await q1("select coalesce(nullif(business_name, ''), name) as b from public.workspaces where id = $1", [ws])).b
ok('workspace row listed', await coach.locator('.fctable tbody tr').filter({ hasText: biz }).first().isVisible(), biz)
ok('stats cards shown', (await coach.locator('.fcstats > *').count()) === 4)
await shot(coach, 'f2-founder.png')
await coach.goto(`${B}/admin/coaches?q=zzzz-nobody`, { waitUntil: 'networkidle' })
ok('search with no match shows no rows', (await coach.locator('.fctable tbody tr').filter({ hasText: biz }).count()) === 0)
await coach.goto(`${B}/admin/coaches?v=full`, { waitUntil: 'networkidle' })
ok('At limit view loads', await coach.getByRole('heading').first().isVisible())

// 4. A client never sees it.
const client = await as('avery')
await client.goto(`${B}/admin/coaches`, { waitUntil: 'networkidle' })
ok('a client gets Not found', await client.getByRole('heading', { name: /not found/i }).first().isVisible())

await db.query('delete from public.platform_admins where user_id = $1', [coachId])
ok('no page errors', errors.length === 0, errors.join(' | '))
ok('no outside requests', external.length === 0, external.join(' '))
console.log(results.join('\n'))
await browser.close(); await db.end()
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
