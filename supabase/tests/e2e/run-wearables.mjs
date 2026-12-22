// Wearables in a real browser, against a local WHOOP stand-in (stub-whoop.mjs), never WHOOP itself.
// A client connects through the 7-step wizard (sign-in, imports, sharing, first import), the check-in
// offers the device values for review, the coach sees only what is shared, a withdrawal applies at once,
// signed webhooks are accepted and unsigned ones refused, and disconnecting revokes at the provider.
// Run after reset.sh with the app started with WHOOP_CLIENT_ID/SECRET, WEARABLE_TOKEN_KEY, CRON_SECRET and
// WEARABLE_PROVIDER_BASE=http://127.0.0.1:54340 (see docs/wearables.md). SHOTS=<dir> saves screenshots.
import { chromium } from 'playwright'
import fs from 'node:fs'
import { createHmac } from 'node:crypto'
import { createRequire } from 'node:module'
import pg from 'pg'
const require = createRequire(import.meta.url)
const AXE = require.resolve('axe-core/axe.min.js')
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000', STUB = 'http://127.0.0.1:54340'
const SECRET = process.env.WHOOP_CLIENT_SECRET, CRON = process.env.CRON_SECRET
if (!SECRET || !CRON) throw new Error('source the same environment the app was started with')
const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const browser = await chromium.launch()
const page = async (who, vp = { width: 390, height: 844 }, scheme = 'light') => {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: vp.width < 768, bypassCSP: true })
  if (who) await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('dialog', (d) => { errors.push(`dialog: ${d.message()}`); d.dismiss() })
  p.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`) })
  return p
}
const shot = async (p, name, full = false) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full }) }
const axe = async (p, scope = null) => {
  await p.addScriptTag({ path: AXE })
  return p.evaluate(async (scope) => {
    // eslint-disable-next-line no-undef
    const out = await axe.run(scope ? document.querySelector(scope) : document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })
    return out.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`)
  }, scope)
}
const q1 = async (sql, args = []) => (await db.query(sql, args)).rows[0]
const avery = (await q1("select id from public.client_profiles where display_name = 'Avery Example'")).id

// 1. Connected devices: honest states per provider.
const a = await page('avery')
await a.goto(`${B}/c/${ws}/devices`, { waitUntil: 'networkidle' })
ok('Connected devices page opens for the client', await a.getByRole('heading', { name: 'Connected devices' }).first().isVisible())
const cardText = await a.locator('.devcard').allInnerTexts()
ok('six providers listed', cardText.length === 6, String(cardText.length))
ok('WHOOP can be connected', cardText.some((t) => /WHOOP/.test(t) && /Connect/.test(t)))
ok('Oura, Garmin and Fitbit say coming soon, not connected', ['Oura', 'Garmin', 'Fitbit'].every((n) => cardText.some((t) => t.includes(n) && /Coming soon/i.test(t))))
ok('Apple Health and Health Connect need the phone app', ['Apple Health', 'Health Connect'].every((n) => cardText.some((t) => t.includes(n) && /phone app/i.test(t))))
ok('devices page passes axe (serious/critical)', (await axe(a)).length === 0, (await axe(a)).join('; '))
await shot(a, 'w01-devices-phone', true)

// 2. Wizard: steps 1-3, sign in at the stand-in, back with a code.
await a.goto(`${B}/c/${ws}/devices/connect`, { waitUntil: 'networkidle' })
ok('wizard step 1 asks which device', await a.getByRole('heading', { name: 'Which device do you use?' }).isVisible())
await a.goto(`${B}/c/${ws}/devices/connect?provider=whoop&step=2`, { waitUntil: 'networkidle' })
ok('step 2 explains what is shared', await a.getByRole('heading', { name: 'Connect WHOOP' }).isVisible())
await shot(a, 'w02-wizard-explain', true)
await a.getByRole('link', { name: 'Continue' }).click()
await a.getByRole('heading', { name: 'Sign in to WHOOP' }).waitFor()
await a.getByRole('button', { name: 'Sign in with WHOOP' }).click()
await a.waitForURL(/step=4/, { timeout: 20000 })
ok('back from WHOOP on step 4 (imports)', await a.getByRole('heading', { name: 'What should CoachMetric import?' }).isVisible())
const cred = await q1("select c.id, c.status, length(k.access_enc) > 0 as sealed, position('stub-access' in k.access_enc) = 0 and position('stub-refresh' in coalesce(k.refresh_enc,'')) = 0 as opaque from public.wearable_connections c join public.wearable_credentials k on k.connection_id = c.id where c.client_id = $1 and c.provider = 'whoop' and c.status <> 'disconnected'", [avery]).catch((e) => ({ err: e.message }))
ok('tokens stored sealed, not readable', cred?.sealed && cred?.opaque, JSON.stringify(cred))
const ls = await a.evaluate(() => JSON.stringify({ ...localStorage }) + document.cookie)
ok('no provider token in browser storage or readable cookies', !/stub-access|stub-refresh/.test(ls))
await shot(a, 'w03-wizard-imports', true)

// Steps 4 and 5: import a set, share fewer.
const boxes = a.locator('input[name="metric"]')
ok('only WHOOP measurements offered', (await boxes.count()) > 5 && !(await a.getByText('Daily steps').count()))
await a.getByRole('button', { name: 'Continue' }).click()
await a.waitForURL(/step=5/)
ok('step 5 asks what the coach can see', await a.getByRole('heading', { name: 'What can your coach see?' }).isVisible())
// Share sleep and recovery, but not HRV.
for (const box of await a.locator('input[name="metric"]').all()) {
  const v = await box.getAttribute('value')
  const want = ['sleep_total', 'recovery_score', 'resting_hr'].includes(v)
  if ((await box.isChecked()) !== want) await box.click()
}
await a.getByRole('button', { name: /Share 3 with my coach/ }).click()
await a.waitForURL(/step=6/)
await a.waitForURL(/step=7/, { timeout: 30000 })
ok('step 7 confirms the connection', await a.getByRole('heading', { name: 'WHOOP is connected' }).isVisible())
const n = await q1("select count(*)::int as n, count(distinct local_date)::int as d from public.wearable_observations where client_id = $1 and provider = 'whoop' and quality = 'valid'", [avery])
ok('first import wrote readings for 30 days', n.n > 100 && n.d >= 28, JSON.stringify(n))
const pend = await q1("select count(*)::int as n from public.wearable_observations where client_id = $1 and quality = 'pending' and value is null", [avery])
ok('an unscored night is kept as pending, not zero', pend.n >= 1)
const off = await q1("select count(*)::int as n from public.wearable_observations o where client_id = $1 and not exists (select 1 from public.wearable_metric_prefs p where p.client_id = o.client_id and p.metric_key = o.metric_key and p.import_on)", [avery])
ok('nothing imported that the client did not choose', off.n === 0)
await shot(a, 'w04-wizard-done', true)

// 3. Sync again: idempotent.
await db.query("update public.wearable_connections set last_attempt_at = now() - interval '1 hour' where client_id = $1", [avery])
await a.goto(`${B}/c/${ws}/devices/whoop`, { waitUntil: 'networkidle' })
await a.getByRole('button', { name: 'Sync now' }).click()
await a.waitForTimeout(4000)
const n2 = await q1("select count(*)::int as n from public.wearable_observations where client_id = $1 and provider = 'whoop' and quality = 'valid'", [avery])
ok('syncing again adds no duplicates', n2.n === n.n, `${n.n} -> ${n2.n}`)
ok('manage page lists permissions', await a.getByRole('columnheader', { name: 'Coach can see' }).isVisible())
await shot(a, 'w05-manage', true)

// 4. Check-in autofill on Today for yesterday (WHOOP sleep lands on the wake date).
const yest = (await q1("select (app.local_today($1::uuid) - 1)::text as d", [ws])).d
await a.setViewportSize({ width: 820, height: 1000 }) // the tablet and desktop form; the phone's review is in run-mobile.mjs
await a.goto(`${B}/c/${ws}?date=${yest}`, { waitUntil: 'networkidle' })
const af = a.locator('.autofill')
ok('autofill appears above the daily check-in', await af.isVisible())
ok('autofill counts device values', /ready from your devices/.test(await af.innerText()))
const add = a.getByRole('button', { name: /Add \d+ to my check-in/ })
if (await add.count()) { await add.click(); await a.getByText('Added to your check-in.').waitFor({ timeout: 10000 }) }
const saved = await q1("select count(*)::int as n from public.metric_observations where client_id = $1 and local_date = $2 and source = 'wearable' and source_provider = 'whoop'", [avery, yest])
ok('confirmed values saved to the check-in with their source', saved.n >= 1, String(saved.n))
await a.reload({ waitUntil: 'networkidle' })
ok('synced indicator shown on the check-in', (await a.locator('.srcbadge').count()) >= 1)
// The day strip above has a known label mismatch of its own (not part of this change); check the new section.
ok('autofill section passes axe', (await axe(a, '.autofill')).length === 0, (await axe(a, '.autofill')).join('; '))
await shot(a, 'w06-autofill', true)

// 5. Coach: insights and the client's analytics tab show shared measures only.
const c = await page('coach', { width: 1366, height: 900 })
await c.goto(`${B}/coach/${ws}/wearables`, { waitUntil: 'networkidle' })
ok('coach Wearable insights opens', await c.getByRole('heading', { name: 'Wearable insights' }).first().isVisible())
ok('Avery listed with WHOOP', /Avery Example/.test(await c.locator('.wtable').innerText()))
ok('insights pass axe', (await axe(c)).length === 0, (await axe(c)).join('; '))
await shot(c, 'w07-insights', true)
await c.goto(`${B}/coach/${ws}/clients/${avery}?tab=wearables&range=30`, { waitUntil: 'networkidle' })
ok('client profile has a Wearable analytics tab', await c.getByRole('link', { name: 'Wearable analytics' }).first().isVisible())
const tab = await c.locator('.wtab').innerText()
ok('sleep and recovery charts shown', /Sleep/.test(tab) && /Recovery score/.test(tab))
ok('unshared HRV is not shown', !/Heart rate variability/.test(tab))
ok('overlay explains it is not causation', /does not show that one causes the other/.test(tab))
ok('weekly figures and a draft summary', (await c.locator('.wweek > div').count()) >= 1 && /Hi Avery/.test(tab))
ok('analytics tab passes axe', (await axe(c)).length === 0, (await axe(c)).join('; '))
await shot(c, 'w08-analytics', true)
const seen = await db.query("select count(*)::int as n from public.wearable_observations o where o.client_id = $1 and o.metric_key = 'hrv_rmssd'", [avery])
ok('HRV is imported for the client', seen.rows[0].n > 0)

// 6. Withdrawal applies at once.
await a.goto(`${B}/c/${ws}/devices/whoop`, { waitUntil: 'networkidle' })
await a.getByLabel('Coach can see Recovery score').uncheck()
await a.getByText('Saved: Recovery score.').waitFor({ timeout: 10000 })
await c.reload({ waitUntil: 'networkidle' })
ok('coach loses recovery as soon as sharing stops', !/Recovery score/.test(await c.locator('.wtab').innerText()))

// 7. Another workspace's coach sees nothing.
const o = await page('other', { width: 1280, height: 900 })
const r = await o.goto(`${B}/coach/${ws}/clients/${avery}?tab=wearables`, { waitUntil: 'networkidle' })
ok('another coach cannot open the tab', r.status() === 404 || /Not found/i.test(await o.locator('h1').first().innerText()))

// 8. Webhooks: signed accepted, unsigned refused, replay deduplicated.
const user = (await q1("select provider_user_id from public.wearable_connections where client_id = $1 and provider = 'whoop' and status <> 'disconnected'", [avery])).provider_user_id
const hook = async (payload, sign = true, ts = String(Date.now())) => {
  const body = JSON.stringify(payload)
  const sig = createHmac('sha256', SECRET).update(ts + body).digest('base64')
  return fetch(`${B}/api/wearables/whoop/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-whoop-signature': sign ? sig : 'bad', 'x-whoop-signature-timestamp': ts }, body })
}
const ev = { user_id: Number(user), id: '00000000-0000-4000-8000-000000000002', type: 'sleep.updated', trace_id: 'e2e-trace-1' }
ok('signed webhook accepted', (await hook(ev)).status === 204)
ok('unsigned webhook refused', (await hook({ ...ev, trace_id: 'e2e-2' }, false)).status === 401)
ok('stale timestamp refused', (await hook({ ...ev, trace_id: 'e2e-3' }, true, String(Date.now() - 3600000))).status === 401)
await hook(ev)
const evs = await q1("select count(*)::int as n from public.wearable_webhook_events where provider = 'whoop' and dedupe_key = 'trace:e2e-trace-1'")
ok('a replayed event is stored once', evs.n === 1)
const job = await fetch(`${B}/api/jobs/wearables`, { headers: { authorization: `Bearer ${CRON}` } })
ok('sync job runs with the cron secret', job.status === 200)
ok('sync job refuses without it', (await fetch(`${B}/api/jobs/wearables`)).status === 401)

// 9. Disconnect: revoked at WHOOP, tokens gone, history kept unless deleted.
const before = await (await fetch(`${STUB}/__stats`)).json()
await a.goto(`${B}/c/${ws}/devices/whoop`, { waitUntil: 'networkidle' })
await a.getByRole('button', { name: 'Disconnect WHOOP' }).click()
await a.getByRole('button', { name: 'Yes, disconnect WHOOP' }).click()
await a.waitForURL(`**/c/${ws}/devices`, { timeout: 15000 }).catch(() => {})
const after = await (await fetch(`${STUB}/__stats`)).json()
ok('access revoked at WHOOP', after.revoked === before.revoked + 1)
const left = await q1("select count(*)::int as n from public.wearable_credentials k join public.wearable_connections c on c.id = k.connection_id where c.client_id = $1", [avery])
ok('tokens deleted on disconnect', left.n === 0)
const st = await q1("select status from public.wearable_connections where client_id = $1 order by created_at desc limit 1", [avery])
ok('connection marked disconnected', st.status === 'disconnected')
const kept = await q1("select count(*)::int as n from public.metric_observations where client_id = $1 and local_date = $2", [avery, yest])
ok('submitted check-in values kept', kept.n >= 1)

// Dark mode, desktop: the devices page still reads.
const d = await page('avery', { width: 1280, height: 900 }, 'dark')
await d.goto(`${B}/c/${ws}/devices`, { waitUntil: 'networkidle' })
ok('dark desktop devices page passes axe', (await axe(d)).length === 0, (await axe(d)).join('; '))
await shot(d, 'w09-devices-dark', true)

ok('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '))
console.log(results.join('\n'))
console.log(`${results.filter((x) => x.startsWith('PASS')).length}/${results.length} passed`)
await browser.close(); await db.end()
process.exit(results.some((x) => x.startsWith('FAIL')) ? 1 : 0)
