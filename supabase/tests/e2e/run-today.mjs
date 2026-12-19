// Coach Today, search and invitations (CM01-CM03) in a real browser. Run after reset.sh. Invented people only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const browser = await chromium.launch()
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.coach, domain: 'localhost', path: '/' }])
const q = await ctx.newPage(); q.on('pageerror', (e) => errors.push(e.message))

// Today lists the new to-dos: starting answers missing for both seeded clients.
await q.goto(`${B}/coach/${ws}`, { waitUntil: 'networkidle' })
ok('Today shows missing starting answers', await q.getByText('Starting answers missing').isVisible())

// Search from the top bar: the last option lists every matching client.
await q.getByRole('button', { name: 'Search clients, pages and actions' }).click()
await q.locator('dialog[open] input[role=combobox]').fill('blake')
await q.getByRole('option', { name: 'Blake Example' }).waitFor()
await q.keyboard.press('End'); await q.keyboard.press('Enter'); await q.waitForURL('**/clients?q=blake')
ok('search finds Blake only', await q.getByText('Blake Example').isVisible() && !(await q.getByText('Avery Example').count()))
await q.goto(`${B}/coach/${ws}/clients?q=${encodeURIComponent('%')}`, { waitUntil: 'networkidle' })
ok('a % in the search matches literally', await q.getByText('No clients match').isVisible())

// Invitation history: an expired invitation offers "Send again", which fills in the form.
const inviter = (await db.query("select id from public.memberships where workspace_id = $1 and role = 'owner'", [ws])).rows[0].id
await db.query("insert into public.invitations (workspace_id, email, token_digest, invited_by, expires_at, created_at) values ($1, 'late-joiner@example.com', sha256('x'::bytea), $2, now() - interval '1 day', now() - interval '8 days')", [ws, inviter])
await q.goto(`${B}/coach/${ws}/invite`, { waitUntil: 'networkidle' })
ok('expired invitation is listed', await q.getByText('late-joiner@example.com').isVisible() && await q.getByText('Expired', { exact: true }).isVisible())
await q.getByRole('link', { name: 'Send again' }).click(); await q.waitForURL('**/invite?email=*')
ok('send again fills in the email without sending', (await q.inputValue('#invite-email')) === 'late-joiner@example.com')
fs.mkdirSync('/tmp/e2e', { recursive: true }); await q.screenshot({ path: '/tmp/e2e/16-coach-invites.png', fullPage: true })

console.log(results.join('\n'))
console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
await browser.close(); await db.end()
