// Client list import (P08) in a real browser against the local stack. Run after reset.sh. Invented people only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const browser = await chromium.launch()
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
fs.mkdirSync('/tmp/e2e', { recursive: true })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true })
await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.coach, domain: 'localhost', path: '/' }])
const q = await ctx.newPage()
q.on('pageerror', (e) => errors.push(e.message))

await db.query('update public.app_controls set imports = false')
await q.goto(`${B}/coach/${ws}/import`, { waitUntil: 'networkidle' })
ok('switched off by default', await q.getByText('Importing is switched off').isVisible())
await q.goto(`${B}/coach/${ws}/invite`, { waitUntil: 'networkidle' })
ok('no import link while off', !(await q.getByText('Import a client list').count()))

await db.query('update public.app_controls set imports = true')
await q.goto(`${B}/coach/${ws}/import`, { waitUntil: 'networkidle' })
const [tpl] = await Promise.all([q.waitForEvent('download'), q.getByRole('link', { name: 'Download a template' }).click()])
ok('template has only name and email', fs.readFileSync(await tpl.path(), 'utf8').startsWith('name,email\r\n'))

// A wrong file is refused before anything is staged.
await q.setInputFiles('#import-file', { name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('name,email,weight\nA,a@example.com,80\n') })
await q.getByRole('button', { name: 'Check file' }).click()
ok('extra columns refused', await q.getByText('Only two columns are allowed').waitFor({ timeout: 5000 }).then(() => true, () => false))

const csv = 'Name,Email\r\n"Park, Jo",jo.import@example.com\r\nNo Email,nope\r\n"=HYPERLINK(""x"")",formula@example.com\r\nJo Again,JO.IMPORT@example.com\r\n'
await q.setInputFiles('#import-file', { name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
await q.getByRole('button', { name: 'Check file' }).click()
await q.waitForURL('**/import?job=*')
ok('preview counts', await q.getByText('4 rows in the file').isVisible() && await q.getByText('2 will be added').isVisible())
ok('row reasons shown', await q.getByText('Email address not valid').isVisible() && await q.getByText('Same email appears earlier in the file').isVisible())
await q.screenshot({ path: '/tmp/e2e/import-preview.png', fullPage: true })
const before = (await db.query('select count(*)::int n from public.planned_clients')).rows[0].n
ok('nothing written before confirming', before === 0)
await q.getByRole('button', { name: 'Add 2 people to my planned list' }).click()
await q.waitForURL('**/invite')
ok('planned clients listed on Invite', await q.getByText('Park, Jo').first().waitFor({ timeout: 8000 }).then(() => true, () => false))
await q.screenshot({ path: '/tmp/e2e/import-planned.png', fullPage: true })
const inv0 = (await db.query("select count(*)::int n from public.invitations where email = 'jo.import@example.com'")).rows[0].n
ok('import sent no invitations', inv0 === 0)
await q.locator('li', { hasText: 'Park, Jo' }).getByRole('button', { name: 'Invite' }).click()
ok('inviting shows the link', await q.locator('code').waitFor({ timeout: 8000 }).then(() => true, () => false))
const inv1 = (await db.query("select count(*)::int n from public.invitations where email = 'jo.import@example.com' and revoked_at is null")).rows[0].n
ok('invitation created and planned row gone', inv1 === 1 && (await db.query("select count(*)::int n from public.planned_clients where email = 'jo.import@example.com'")).rows[0].n === 0)

await q.goto(`${B}/coach/${ws}/import`, { waitUntil: 'networkidle' })
await q.getByRole('button', { name: 'Undo' }).waitFor({ timeout: 15000 }); await q.getByRole('button', { name: 'Undo' }).click()
// The "Undone." note goes as soon as the refreshed list drops the Undo button, so wait for the button to go.
await q.getByRole('button', { name: 'Undo' }).waitFor({ state: 'detached' })
const left = (await db.query('select count(*)::int n from public.planned_clients')).rows[0].n
ok('undo removed the remaining planned person, kept the invitation', left === 0 &&
  (await db.query("select count(*)::int n from public.invitations where email = 'jo.import@example.com' and revoked_at is null")).rows[0].n === 1)

// Another coach cannot see this preview or the planned list.
const o = await browser.newContext()
await o.addCookies([{ name: 'sb-127-auth-token', value: cookies.other, domain: 'localhost', path: '/' }])
const op = await o.newPage()
const r = await op.goto(`${B}/coach/${ws}/import`)
ok('other coach gets not found', r.status() === 404)

await db.query('update public.app_controls set imports = false')
console.log(results.join('\n'))
if (errors.length) console.log('ERRORS:', errors.join('\n'))
await browser.close(); await db.end()
process.exit(results.some((x) => x.startsWith('FAIL')) ? 1 : 0)
