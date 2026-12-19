// Privacy screens (P07) in a real browser against the local stack. Run after reset.sh. Invented people only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const browser = await chromium.launch()
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
async function persona(k) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[k], domain: 'localhost', path: '/' }])
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${k}: ${e.message}`))
  return { ctx, page }
}
fs.mkdirSync('/tmp/e2e', { recursive: true })
const shot = (p, n) => p.screenshot({ path: `/tmp/e2e/${n}.png`, fullPage: true })
const id = async (name) => (await db.query('select id from public.client_profiles where display_name = $1', [name])).rows[0]?.id
const blakeId = await id('Blake Example'), averyId = await id('Avery Example')

// ---- client Blake: download and ask ----
const b = await persona('blake'); let p = b.page
await p.goto(`${B}/c/${ws}/settings`, { waitUntil: 'networkidle' })
ok('client settings show Your data', await p.getByRole('heading', { name: 'Your data' }).isVisible())
const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('link', { name: 'Download my data' }).click()])
const mine = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'))
ok('client download is their own data', mine.profile.display_name === 'Blake Example' && !JSON.stringify(mine).includes('Avery'), dl.suggestedFilename())
const head = await p.request.get(`${B}/c/${ws}/export`)
ok('export is not cached', head.headers()['cache-control']?.includes('no-store') && head.headers()['content-disposition']?.startsWith('attachment'))
await p.getByRole('button', { name: 'Ask my coach to delete my data' }).click()
await p.getByText('Sent. Your coach will reply within one month.').waitFor()
ok('erasure request sent and listed', await p.getByText('Delete my data', { exact: true }).waitFor({ timeout: 5000 }).then(() => true, () => false))
await shot(p, 'privacy-client-settings')

// ---- coach: queue, download, archive, erase ----
const c = await persona('coach'); let q = c.page
await q.goto(`${B}/coach/${ws}`, { waitUntil: 'networkidle' })
ok('coach Today shows the open request', await q.getByText('1 data request').isVisible())
await q.getByRole('link', { name: 'See requests' }).click(); await q.waitForURL('**/requests')
ok('request page lists Blake', await q.getByText('Blake Example').first().waitFor({ timeout: 8000 }).then(() => true, () => false))
await shot(q, 'privacy-coach-requests')
await q.goto(`${B}/coach/${ws}/clients/${blakeId}?tab=account`, { waitUntil: 'networkidle' })
const [cdl] = await Promise.all([q.waitForEvent('download'), q.getByRole('link', { name: 'Download their data' }).click()])
ok('coach download is that client', JSON.parse(fs.readFileSync(await cdl.path(), 'utf8')).profile.display_name === 'Blake Example')
ok('erase hidden until archived', await q.getByText('archive them first').isVisible())
await q.getByRole('button', { name: 'Archive client' }).click(); await q.getByRole('button', { name: 'Yes, archive' }).click()
await q.getByRole('button', { name: 'Erase client data…' }).click()
await q.fill('#erase-name', 'blake example')
ok('erase button stays disabled on a wrong name', await q.getByRole('button', { name: 'Erase permanently' }).isDisabled())
await q.fill('#erase-name', 'Blake Example')
await shot(q, 'privacy-coach-erase')
await q.getByRole('button', { name: 'Erase permanently' }).click()
await q.waitForURL(`**/coach/${ws}/clients`)
const gone = (await db.query('select count(*)::int n from public.client_profiles where id = $1', [blakeId])).rows[0].n
const ledger = (await db.query('select reason from public.deletion_ledger where client_id = $1', [blakeId])).rows[0]?.reason
const req = (await db.query("select status, outcome from public.rights_requests where kind = 'erasure' order by received_at desc limit 1")).rows[0]
ok('client erased, ledger written, request completed', gone === 0 && ledger === 'rights_request' && req.status === 'completed' && req.outcome === 'erased')
await q.goto(`${B}/coach/${ws}/requests`, { waitUntil: 'networkidle' })
ok('closed request shows as erased client', await q.getByText('Erased client: Delete their data').isVisible())

// ---- Blake can no longer get in; another coach can't export ----
const r1 = await p.request.get(`${B}/c/${ws}/export`)
ok('erased client export refused', r1.status() === 404)
const o = await persona('other')
const r2 = await o.page.request.get(`${B}/coach/${ws}/clients/${averyId}/export`)
ok('other coach cannot export Avery', r2.status() === 404)
const a = await persona('avery')
const r3 = await a.page.request.get(`${B}/coach/${ws}/clients/${averyId}/export`)
ok('client cannot use the coach export', r3.status() === 404)

console.log(results.join('\n'))
if (errors.length) console.log('ERRORS:', errors.join('\n'))
await browser.close(); await db.end()
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
