// Billing in a real browser: Starter -> Pro -> Elite -> Pro -> cancelled -> Starter. Run after reset.sh with
// stub-stripe.mjs up and the app started with STRIPE_API_BASE, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET,
// STRIPE_PRICE_PRO=price_StubPro and STRIPE_PRICE_ELITE=price_StubElite, and CRON_SECRET (see README).
// Optional SHOTS=/some/folder saves screenshots. People are invented.
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const SHOTS = process.env.SHOTS, STUB = 'http://127.0.0.1:54350', B = 'http://localhost:3000'
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const row = async () => (await db.query('select * from public.workspace_subscriptions where workspace_id = $1', [ws])).rows[0]
const stats = async () => (await fetch(`${STUB}/__stats`)).json()
const set = async (b) => (await (await fetch(`${STUB}/__set`, { method: 'POST', body: JSON.stringify(b) })).json()).outcome
await fetch(`${STUB}/__reset`, { method: 'POST' })
const results = [], errors = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
await db.query("insert into public.job_tokens (name, digest) values ('email_job', sha256(convert_to($1, 'UTF8'))) on conflict (name) do update set digest = excluded.digest", [process.env.CRON_SECRET])
const starter = () => db.query("update public.workspace_subscriptions set plan = 'starter', status = 'active' where workspace_id = $1", [ws])
await starter()

const began = (await db.query('select now() n')).rows[0].n // after the reset to Starter above

const browser = await chromium.launch()
const as = async (who, viewport = { width: 1280, height: 900 }) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1 })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); return p
}
const p = await as('coach')
const shot = async (pg_, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await pg_.screenshot({ path: path.join(SHOTS, name), fullPage: true }) } }
const open = async () => { await p.goto(`${B}/coach/${ws}/billing`, { waitUntil: 'networkidle' }) }
const card = (name) => p.locator('.billplans > li').filter({ has: p.getByRole('heading', { name: new RegExp(`^${name}`) }) })
const confirm = async (button) => {
  await p.getByRole('button', { name: button }).click()
  await p.getByRole('button', { name: 'Confirm' }).click()
  await p.waitForURL(/\/billing\?chose=/); await p.waitForLoadState('networkidle')
}

// A coach the founder approved by hand starts on Pro for free, with nothing in Stripe.
await db.query("update public.workspace_subscriptions set plan = 'professional', status = 'trialing' where workspace_id = $1", [ws])
await open()
let text = await p.locator('main').innerText()
ok('a trial says so in plain words', /You’re on a free trial of Pro/.test(text) && /Nothing is charged until you choose a plan/.test(text) && !/pilot/i.test(text), text.slice(0, 200))
ok('a trial can subscribe to either plan', await p.getByRole('button', { name: 'Subscribe to Pro' }).isVisible() && await p.getByRole('button', { name: 'Subscribe to Elite' }).isVisible())
await shot(p, '0-trial.png')
await starter()
await db.query("delete from public.email_outbox where kind = 'plan_changed'") // from the two set-up changes above

// The switch for opening and closing paid plans (docs/runbook-operations.md, section 6), with the page left open.
await open()
await db.query('update public.app_controls set checkout = false, updated_at = now()')
await p.getByRole('button', { name: 'Subscribe to Pro' }).click()
await p.getByText(/Changing plans is paused/).waitFor()
ok('closed: nobody can start a subscription', (await stats()).checkout.length === 0)
await db.query('update public.app_controls set checkout = true, updated_at = now()')

await open()
ok('four plans with the agreed prices', (await p.locator('.billplans > li').count()) === 4
  && /Free/.test(await card('Starter').innerText()) && /£25 a month[\s\S]*Up to 40/.test(await card('Pro').innerText())
  && /£50 a month[\s\S]*Up to 150/.test(await card('Elite').innerText()) && /Get in touch/.test(await card('Enterprise').innerText()))
ok('Starter is marked as the current plan', /Your plan/.test(await card('Starter').innerText()))
await shot(p, '1-starter.png')

await confirm('Subscribe to Pro')
let r = await row()
ok('Pro after checkout', r.plan === 'professional' && r.price_ref === 'price_StubPro' && r.status === 'active', JSON.stringify([r.plan, r.price_ref]))
const paid = (await stats()).checkout[0]
ok('checkout adds no VAT: our own sale, no automatic tax, pounds only', paid['managed_payments[enabled]'] === 'false' && paid['automatic_tax[enabled]'] === 'false'
  && paid['adaptive_pricing[enabled]'] === 'false' && !Object.keys(paid).some((k) => /tax_rates|tax_id_collection/.test(k)), JSON.stringify(paid))
ok('the page confirms Pro with 40 places', /You’re on Pro, with places for 40 clients/.test(await p.locator('main').innerText()))
await shot(p, '2-pro.png')

await confirm('Switch to Elite')
r = await row()
let s = await stats()
ok('Elite after the switch, on the same subscription', r.plan === 'business' && r.price_ref === 'price_StubElite' && s.checkout.length === 1)
ok('the switch uses its own portal set-up', s.portal[0].configuration === 'bpc_stub1' && s.portal[0]['flow_data[type]'] === 'subscription_update_confirm')
await shot(p, '3-elite.png')

// 41 invented clients don't fit Pro: the button goes, and a page opened earlier is refused too.
const stale = await as('coach'); await stale.goto(`${B}/coach/${ws}/billing`, { waitUntil: 'networkidle' })
const seed = await db.query('select * from public.client_profiles where workspace_id = $1 limit 1', [ws])
const cols = Object.keys(seed.rows[0]).filter((c) => !['id', 'membership_id', 'display_name'].includes(c)).join(', ')
await db.query(`with u as (insert into auth.users (id, email, email_confirmed_at) select gen_random_uuid(), 'bill-fill-' || g || '@example.com', now() from generate_series(1, 39) g returning id),
  m as (insert into public.memberships (workspace_id, user_id, role) select $1, id, 'client' from u returning id)
  insert into public.client_profiles (membership_id, display_name, ${cols}) select m.id, 'Billing filler', ${cols} from m, (select * from public.client_profiles where id = $2) c`, [ws, seed.rows[0].id])
await open()
ok('Pro can’t be chosen with 41 clients', /You have 41 active clients\. Archive 1/.test(await card('Pro').innerText()) && (await card('Pro').getByRole('button').count()) === 0)
await stale.getByRole('button', { name: 'Switch to Pro' }).click()
await stale.getByText(/Pro holds 40 active clients and you have 41/).waitFor()
ok('the server refuses it as well', (await stats()).portal.length === 1)
await shot(p, '4-too-many.png')
await db.query("update public.client_profiles set archived_at = now() where workspace_id = $1 and display_name = 'Billing filler'", [ws])
await open(); await confirm('Switch to Pro')
ok('back to Pro once they fit, reusing the set-up', (await row()).plan === 'professional' && (await stats()).configs.length === 1)

ok('failed payment recorded', (await set({ status: 'past_due' })) === 'synced_past_due'); await open()
ok('failed payment: told to fix it, no switching', /last payment failed/.test(await p.locator('main').innerText()) && (await p.getByRole('button', { name: /Switch/ }).count()) === 0)
await set({ status: 'active', cancel_at_period_end: true }); await open()
ok('cancelling: keeps Pro, then Starter', /You keep Pro until .*, then move to free Starter/.test(await p.locator('main').innerText()) && (await p.getByRole('button', { name: /Switch/ }).count()) === 0)
await shot(p, '5-cancelling.png')
ok('the end is recorded', (await set({ status: 'canceled' })) === 'ended_to_starter'); await open()
ok('ended: free Starter, can subscribe again', /You’re on Starter/.test(await p.locator('main').innerText()) && (await p.getByRole('button', { name: 'Subscribe to Pro' }).count()) === 1)
await confirm('Subscribe to Elite')
s = await stats()
ok('resubscribing keeps the same billing account', s.checkout[1].customer === 'cus_StubCoach1' && (await row()).plan === 'business')

await p.getByRole('button', { name: 'Manage billing' }).click(); await p.waitForURL(/\/page\//)
s = await stats()
ok('Manage billing uses its own set-up, not the switching one', s.portal.at(-1).configuration === 'bpc_stub2' && s.configs[1].metadata.coachmetric_manage === '1')

// Each move queued one email for the coach (migration 0048), and nothing else did. The job words only the latest.
const moves = (await db.query("select plan_from || '>' || plan_to m from public.email_outbox where workspace_id = $1 and kind = 'plan_changed' and created_at > $2 order by created_at", [ws, began])).rows.map((r) => r.m)
ok('each plan move queues one email', moves.join(' ') === 'starter>professional professional>business business>professional professional>starter starter>business', moves.join(' '))
if (process.env.SENT) { // the file a mocked api.resend.com writes to (see run-emails.mjs)
  await fetch(`${B}/api/jobs/email?run=waiting`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } })
  const mail = fs.readFileSync(process.env.SENT, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((m) => /plan has changed/.test(m.subject))
  ok('the job emails the plan they are on now', mail.length === 1 && /now on Elite/.test(mail[0].subject), mail.map((m) => m.subject).join(' | '))
}

// Overseas sales through Stripe (STRIPE_OVERSEAS). Run the suite once without it and once with OVERSEAS=1 and a
// second app on port 3001 started with STRIPE_OVERSEAS=on. The app above, with it off, must never ask.
ok('switched off: nobody is asked where they are based, and every sale is ours', s.checkout.every((c) => c['managed_payments[enabled]'] === 'false'))
if (process.env.OVERSEAS) {
  await fetch(`${STUB}/__reset`, { method: 'POST' })
  await db.query("update public.workspace_subscriptions set plan = 'starter', status = 'active', provider_customer_ref = null, provider_subscription_ref = null, price_ref = null where workspace_id = $1", [ws])
  const o = await as('coach')
  const there = async () => { await o.goto(`http://localhost:3001/coach/${ws}/billing`, { waitUntil: 'networkidle' }); await o.getByRole('button', { name: 'Subscribe to Pro' }).click() }
  await there(); await o.getByRole('group', { name: 'Where is your business based?' }).waitFor()
  ok('switched on: asks first, before going to Stripe', (await stats()).checkout.length === 0)
  await shot(o, '7-where-based.png')
  await o.getByRole('button', { name: 'United Kingdom' }).click(); await o.waitForURL(/\/page\//)
  const uk = JSON.stringify((await stats()).checkout[0])
  ok('a UK coach gets exactly the same checkout as before', uk.replaceAll('localhost:3001', 'localhost:3000') === JSON.stringify(paid), uk)
  await there(); await o.getByRole('button', { name: 'Outside the UK' }).click(); await o.waitForURL(/\/page\//)
  const away = (await stats()).checkout[1]
  ok('outside the UK Stripe is the seller', away['managed_payments[enabled]'] === 'true' && !Object.keys(away).some((k) => /automatic_tax|adaptive_pricing|payment_method_types/.test(k)), JSON.stringify(away))
  await o.getByRole('button', { name: 'Confirm' }).click(); await o.waitForURL(/chose=/)
  ok('the plan starts as usual', (await row()).plan === 'professional' && (await row()).price_ref === 'price_StubPro')
}

const phone = await as('coach', { width: 390, height: 844 })
await phone.goto(`${B}/coach/${ws}/billing`, { waitUntil: 'networkidle' })
ok('no sideways scrolling on a phone', await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
await shot(phone, '6-phone.png')
const client = await as('avery')
await client.goto(`${B}/coach/${ws}/billing`, { waitUntil: 'networkidle' })
ok('a client gets Not found', await client.getByRole('heading', { name: /not found/i }).first().isVisible())
ok('no page errors', errors.length === 0, errors.join('; '))
console.log(results.join('\n'))
await browser.close(); await db.end()
process.exit(results.some((x) => x.startsWith('FAIL')) ? 1 : 0)
