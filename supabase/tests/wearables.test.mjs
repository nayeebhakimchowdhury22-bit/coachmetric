// Wearable connections, readings and permissions against a real, disposable Postgres. Invented people and
// values only. Covers: token isolation, OAuth state, idempotent import, corrections and deletions, coach
// sharing (and its immediate withdrawal), cross-tenant isolation, check-in confirmation, disconnect, erasure.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { createHash } from 'node:crypto'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4 })
const su = (sql, params) => pool.query(sql, params)
const id = () => crypto.randomUUID()
async function as(user, sql, params = [], aal = 'aal2', role = 'authenticated') {
  const c = await pool.connect()
  try {
    await c.query('begin'); await c.query(`set local role ${role}`)
    if (user) await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, aal })])
    const r = await c.query(sql, params); await c.query('commit'); return r.rows
  } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
const job = (sql, params) => as(null, sql, params, 'aal1', 'anon')
const TOKEN = 'w'.repeat(40)
const digest = (s) => createHash('sha256').update(s).digest()

const U = {}, C = {}
let WS, WX, TODAY
const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
async function person(key) { U[key] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[key], `wr-${key}@example.com`]) }
async function client(key, name, ws) {
  await person(key)
  const mid = await member(ws, U[key], 'client')
  C[key] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [ws, mid, name])).rows[0].id
}
const PREFS = (share = ['sleep_total', 'recovery_score']) => JSON.stringify(['sleep_total', 'recovery_score', 'hrv_rmssd', 'resting_hr', 'steps', 'weight']
  .map((m) => ({ metric: m, import: true, share: share.includes(m) })))
const begin = (who, provider = 'whoop', state = 'state-one', prefs = PREFS(), ws = WS) =>
  as(who, 'select public.wearable_begin($1, $2, $3::jsonb, $4, $5) id', [ws, provider, prefs, state ? digest(state) : null, 'w1']).then((r) => r[0].id)
const activate = (conn) => job('select public.job_wearable_save_credentials($1, $2, $3, $4, now() + interval \'1 hour\', $5, $6, $7, $8)',
  [TOKEN, conn, 'v1.enc-access', 'v1.enc-refresh', 'v1', ['read:sleep', 'offline'], 'whoop-user-1', 'WHOOP 5.0'])
const row = (o = {}) => ({ metric: 'sleep_total', value: 450, original_value: 27000000, original_unit: 'ms', at: '2026-12-10T23:10:00Z', end: '2026-12-11T06:40:00Z',
  offset: 0, tz: 'Europe/London', date: TODAY, record: 'sleep:aaa', updated: '2026-12-11T07:00:00Z', quality: 'valid', ...o })
const upsert = (conn, rows) => job('select * from public.job_wearable_upsert($1, $2, $3::jsonb)', [TOKEN, conn, JSON.stringify(rows)]).then((r) => r[0])
const obs = (who, ws = WS) => as(who, 'select metric_key, value::float v, provider_record_id, quality from public.wearable_observations where workspace_id = $1 order by metric_key, provider_record_id', [ws])

before(async () => {
  await su("insert into public.job_tokens (name, digest) values ('email_job', sha256(convert_to($1, 'UTF8'))) on conflict (name) do update set digest = excluded.digest", [TOKEN])
  await person('coach'); await person('other')
  WS = (await su("insert into public.workspaces (name) values ('Wear Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Wear Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  await client('c1', 'Ada Wear', WS); await client('c2', 'Bo Wear', WS); await client('x1', 'Cy Elsewhere', WX)
  TODAY = (await su('select app.local_today($1)::text d', [WS])).rows[0].d
})
after(() => pool.end())

test('reference data is readable; tokens, webhooks and error logs are not, to anyone signed in', async () => {
  assert.ok((await as(U.c1, 'select key from public.wearable_providers')).length >= 6)
  assert.ok((await as(U.coach, "select key from public.wearable_metric_types where proprietary")).length >= 4)
  for (const t of ['wearable_credentials', 'wearable_webhook_events', 'wearable_errors']) {
    for (const who of [U.c1, U.coach]) await assert.rejects(as(who, `select * from public.${t}`), /permission denied/)
  }
  await assert.rejects(as(U.c1, 'select pending_state from public.wearable_connections'), /permission denied/)
  await assert.rejects(as(U.c1, "insert into public.wearable_observations (workspace_id, client_id, connection_id, provider, metric_key, value, unit, measured_at, client_time_zone, local_date, provider_record_id) values ($1,$2,$3,'whoop','steps',1,'steps',now(),'UTC',current_date,'x')", [WS, C.c1, id()]), /permission denied/)
})

test('job functions refuse a wrong token and signed-in callers', async () => {
  await assert.rejects(job('select * from public.job_wearable_due($1, 5)', ['x'.repeat(40)]), /forbidden/)
  await assert.rejects(as(U.c1, 'select * from public.job_wearable_due($1, 5)', [TOKEN]), /permission denied/)
  await assert.rejects(as(U.coach, 'select * from public.job_wearable_connection($1, $2)', [TOKEN, id()]), /permission denied/)
})

test('OAuth state: matches once, for the person who started it, then is gone', async () => {
  const conn = await begin(U.c1)
  const consume = (who, s) => as(who, 'select public.wearable_consume_state($1, $2, $3) p', [WS, conn, digest(s)]).then((r) => r[0].p)
  assert.equal(await consume(U.c2, 'state-one'), null)
  assert.equal(await consume(U.c1, 'guess'), null)
  // A wrong guess also burns the real state.
  assert.equal(await consume(U.c1, 'state-one'), null)
  assert.equal(await begin(U.c1, 'whoop', 'state-two'), conn, 'the same live connection is reused')
  assert.equal(await consume(U.c1, 'state-two'), 'whoop')
  assert.equal(await consume(U.c1, 'state-two'), null)
  // Import and share choices were recorded as separate consent history.
  const k = await as(U.c1, "select purpose, metric_key, granted from public.wearable_consents where client_id = $1 and metric_key = 'hrv_rmssd'", [C.c1])
  assert.deepEqual(k.map((x) => x.purpose), ['import'])
  assert.equal((await as(U.c1, "select count(*)::int n from public.wearable_consents where client_id = $1 and purpose = 'share_with_coach' and granted", [C.c1]))[0].n, 2)
})

test('tokens are saved only through the job; the connection turns active', async () => {
  const [conn] = await as(U.c1, "select id, status from public.wearable_connections where client_id = $1", [C.c1])
  assert.equal(conn.status, 'pending')
  await activate(conn.id)
  const [c] = await as(U.c1, 'select status, provider_user_id, device_name from public.wearable_connections where id = $1', [conn.id])
  assert.deepEqual(c, { status: 'active', provider_user_id: 'whoop-user-1', device_name: 'WHOOP 5.0' })
  const [k] = await job('select access_enc, refresh_enc from public.job_wearable_connection($1, $2)', [TOKEN, conn.id])
  assert.equal(k.access_enc, 'v1.enc-access')
  // Only one refresh at a time.
  assert.equal((await job('select public.job_wearable_lease($1, $2, 60) ok', [TOKEN, conn.id]))[0].ok, true)
  assert.equal((await job('select public.job_wearable_lease($1, $2, 60) ok', [TOKEN, conn.id]))[0].ok, false)
  assert.equal((await job('select public.job_wearable_lease($1, $2, 0) ok', [TOKEN, conn.id]))[0].ok, true)
})

test('import is idempotent; corrections update in place; stale updates and unimported metrics are refused', async () => {
  const [{ id: conn }] = await as(U.c1, 'select id from public.wearable_connections where client_id = $1', [C.c1])
  let r = await upsert(conn, [row(), row({ metric: 'hrv_rmssd', value: 55, record: 'rec:a' })])
  assert.deepEqual(r, { written: 2, unchanged: 0, refused: 0 })
  r = await upsert(conn, [row(), row({ metric: 'hrv_rmssd', value: 55, record: 'rec:a' })])
  assert.deepEqual(r, { written: 0, unchanged: 2, refused: 0 }, 'the same record twice is stored once')
  r = await upsert(conn, [row({ value: 430, updated: '2026-12-11T09:00:00Z' })])
  assert.equal(r.written, 1)
  r = await upsert(conn, [row({ value: 999, updated: '2026-12-11T08:00:00Z' })])
  assert.equal(r.unchanged, 1, 'an older version never replaces a newer one')
  // REM sleep was not chosen for import by this client: refused. A resting heart rate of 400: refused.
  r = await upsert(conn, [row({ metric: 'sleep_rem', value: 80 }), row({ metric: 'resting_hr', value: 400, record: 'rec:1' })])
  assert.equal(r.refused, 2)
  // Missing is no row; a zero is a real zero; a pending score has no value.
  r = await upsert(conn, [row({ metric: 'steps', value: 0, record: 'steps:d1' }), row({ metric: 'recovery_score', value: null, quality: 'pending', record: 'rec:p', details: null })])
  assert.equal(r.written, 2, 'a JSON null for details is stored as no details')
  const all = await obs(U.c1)
  assert.equal(all.find((x) => x.provider_record_id === 'sleep:aaa' && x.metric_key === 'sleep_total').v, 430)
  assert.equal(all.find((x) => x.metric_key === 'steps').v, 0)
  assert.equal(all.find((x) => x.metric_key === 'recovery_score').v, null)
  assert.equal(all.some((x) => x.metric_key === 'sleep_rem'), false)
  assert.equal(all.filter((x) => x.provider_record_id === 'sleep:aaa').length, 1)
  // The provider deletes the sleep: every reading taken from it goes.
  assert.equal((await job('select public.job_wearable_delete_record($1, $2, $3) n', [TOKEN, conn, ['sleep:aaa']]))[0].n, 1)
  assert.equal((await obs(U.c1)).some((x) => x.provider_record_id === 'sleep:aaa'), false)
})

test('the coach sees only shared metrics; withdrawal applies on the next read; other tenants see nothing', async () => {
  const [{ id: conn }] = await as(U.c1, 'select id from public.wearable_connections where client_id = $1', [C.c1])
  await upsert(conn, [row({ record: 'sleep:bbb' }), row({ metric: 'hrv_rmssd', value: 62, record: 'rec:b' }), row({ metric: 'recovery_score', value: 71, record: 'rec:b' })])
  const seen = async () => (await obs(U.coach)).map((x) => x.metric_key)
  assert.deepEqual([...new Set(await seen())].sort(), ['recovery_score', 'sleep_total'])
  assert.equal((await as(U.coach, 'select count(*)::int n from public.wearable_connections where workspace_id = $1', [WS]))[0].n, 1)
  await as(U.c1, 'select public.save_wearable_prefs($1, $2::jsonb, $3)', [WS, JSON.stringify([{ metric: 'recovery_score', share: false }]), 'w1'])
  assert.deepEqual([...new Set(await seen())], ['sleep_total'])
  await as(U.c1, 'select public.save_wearable_prefs($1, $2::jsonb, $3)', [WS, JSON.stringify([{ metric: 'sleep_total', share: false }]), 'w1'])
  assert.deepEqual(await seen(), [])
  assert.equal((await as(U.coach, 'select count(*)::int n from public.wearable_connections where workspace_id = $1', [WS]))[0].n, 0, 'no sharing, no connection status either')
  // Still all there for the client themselves.
  assert.ok((await obs(U.c1)).length >= 4)
  // Other people: another client, another coach, an owner without a second factor.
  assert.equal((await obs(U.c2)).length, 0)
  assert.equal((await obs(U.other, WS)).length, 0)
  assert.equal((await obs(U.x1, WS)).length, 0)
  await as(U.c1, 'select public.save_wearable_prefs($1, $2::jsonb, $3)', [WS, JSON.stringify([{ metric: 'sleep_total', share: true }]), 'w1'])
  assert.equal((await as(U.coach, 'select count(*)::int n from public.wearable_observations where workspace_id = $1', [WS], 'aal1'))[0].n, 0)
  // Sharing needs importing: turning import off turns sharing off too.
  await as(U.c1, 'select public.save_wearable_prefs($1, $2::jsonb, $3)', [WS, JSON.stringify([{ metric: 'sleep_total', import: false, share: true }]), 'w1'])
  const [p] = await as(U.c1, "select import_on, share_on from public.wearable_metric_prefs where client_id = $1 and metric_key = 'sleep_total'", [C.c1])
  assert.deepEqual(p, { import_on: false, share_on: false })
  await as(U.c1, 'select public.save_wearable_prefs($1, $2::jsonb, $3)', [WS, JSON.stringify([{ metric: 'sleep_total', import: true, share: true }]), 'w1'])
  // The compact series follows the same rules.
  const s = (await as(U.coach, 'select public.wearable_series($1, null, $2::date - 30, $2::date, null) s', [WS, TODAY]))[0].s
  assert.ok(s.length >= 1 && s.every((x) => x[2] === 'sleep_total'))
  assert.equal((await as(U.other, 'select public.wearable_series($1, null, $2::date - 30, $2::date, null) s', [WS, TODAY]))[0].s.length, 0)
})

test('confirming imported values: saved with their source, manual entries kept, typing over makes it manual, history kept', async () => {
  await as(U.c1, 'insert into public.client_metric_settings (workspace_id, client_id, metric_key, enabled) values ($1, $2, $3, true) on conflict do nothing', [WS, C.c1, 'weight']).catch(() => {})
  await su('insert into public.client_metric_settings (workspace_id, client_id, metric_key, enabled) values ($1, $2, $3, true) on conflict (workspace_id, client_id, metric_key) do update set enabled = true', [WS, C.c1, 'weight'])
  const [{ id: conn }] = await as(U.c1, 'select id from public.wearable_connections where client_id = $1', [C.c1])
  await upsert(conn, [row({ metric: 'sleep_total', value: 452, record: 'sleep:ccc' }), row({ metric: 'steps', value: 8123, record: `steps:${TODAY}` }),
    row({ metric: 'weight', value: 81.46, record: `body:${TODAY}` })])
  const ids = Object.fromEntries((await as(U.c1, "select metric_key, id from public.wearable_observations where client_id = $1 and provider_record_id in ('sleep:ccc', $2, $3)", [C.c1, `steps:${TODAY}`, `body:${TODAY}`])).map((r) => [r.metric_key, r.id]))
  // The client already typed their steps by hand.
  await as(U.c1, 'select * from public.save_metric($1, $2, $3, $4, null)', [WS, 'steps', TODAY, 7000])
  const confirm = (items) => as(U.c1, 'select * from public.confirm_wearable_values($1, $2, $3::jsonb)', [WS, TODAY, JSON.stringify(items)])
  let out = await confirm([{ observation: ids.sleep_total }, { observation: ids.steps }, { observation: ids.weight }])
  assert.deepEqual(Object.fromEntries(out.map((r) => [r.metric, r.outcome])), { sleep_hours: 'saved', steps: 'kept_manual', weight: 'saved' })
  const cur = async () => Object.fromEntries((await as(U.c1, 'select metric_key, value::float v, source, source_provider from public.metric_observations where client_id = $1 and local_date = $2', [C.c1, TODAY])).map((r) => [r.metric_key, r]))
  let m = await cur()
  assert.equal(m.sleep_hours.v, 7.5); assert.equal(m.sleep_hours.source, 'wearable'); assert.equal(m.sleep_hours.source_provider, 'whoop')
  assert.equal(m.weight.v, 81.5)
  assert.equal(m.steps.v, 7000); assert.equal(m.steps.source, 'manual')
  out = await confirm([{ observation: ids.steps, replace: true }])
  assert.equal(out[0].outcome, 'saved')
  assert.equal((await cur()).steps.v, 8123)
  // Someone else's observation is skipped, never copied.
  out = await as(U.c2, 'select * from public.confirm_wearable_values($1, $2, $3::jsonb)', [WS, TODAY, JSON.stringify([{ observation: ids.steps }])])
  assert.equal(out[0].outcome, 'skipped')
  // Typing over an imported value makes it the client's own entry; every change is in the history.
  const [{ version }] = await as(U.c1, "select version from public.metric_observations where client_id = $1 and metric_key = 'sleep_hours' and local_date = $2", [C.c1, TODAY])
  await as(U.c1, 'select * from public.save_metric($1, $2, $3, $4, $5)', [WS, 'sleep_hours', TODAY, 7, version])
  m = await cur()
  assert.equal(m.sleep_hours.source, 'manual'); assert.equal(m.sleep_hours.source_provider, null)
  const hist = await as(U.c1, "select old_value::float o, new_value::float n, old_source, new_source from public.metric_observation_revisions where client_id = $1 and metric_key in ('steps', 'sleep_hours') order by id", [C.c1])
  assert.deepEqual(hist.map((h) => [h.o, h.n, h.old_source, h.new_source]), [[7000, 8123, 'manual', 'wearable'], [7.5, 7, 'wearable', 'manual']])
  // A later provider correction never changes what the client confirmed.
  await upsert(conn, [row({ metric: 'steps', value: 9999, record: `steps:${TODAY}`, updated: '2026-12-12T00:00:00Z' })])
  assert.equal((await cur()).steps.v, 8123)
})

test('native readings come only from the client, only for phone providers', async () => {
  await assert.rejects(as(U.c2, 'select public.wearable_native_open($1, $2, $3, $4, $5::jsonb, $6)', [WS, 'whoop', 'x', null, '[]', 'w1']), /provider_invalid/)
  const conn = (await as(U.c2, 'select public.wearable_native_open($1, $2, $3, $4, $5::jsonb, $6) id', [WS, 'apple_health', 'iPhone', 'America/New_York',
    JSON.stringify([{ metric: 'steps', import: true, share: true }, { metric: 'hrv_sdnn', import: true }]), 'w1']))[0].id
  const rows = [row({ metric: 'steps', value: 10234, record: 'hk:steps:1', tz: 'America/New_York' }), row({ metric: 'hrv_sdnn', value: 48, record: 'hk:hrv:1' })]
  let r = (await as(U.c2, 'select * from public.wearable_native_ingest($1, $2, $3::jsonb, $4)', [WS, conn, JSON.stringify(rows), null]))[0]
  assert.equal(r.written, 2)
  await assert.rejects(as(U.c1, 'select * from public.wearable_native_ingest($1, $2, $3::jsonb, $4)', [WS, conn, JSON.stringify(rows), null]), /not_found/)
  r = (await as(U.c2, 'select * from public.wearable_native_ingest($1, $2, $3::jsonb, $4)', [WS, conn, '[]', ['hk:hrv:1']]))[0]
  assert.equal(r.removed, 1)
  assert.deepEqual((await obs(U.coach)).filter((x) => x.provider_record_id.startsWith('hk:')).map((x) => x.metric_key), ['steps'])
})

test('webhook notifications are queued once, claimed with backoff and finished', async () => {
  const add = () => job('select public.job_wearable_webhook_in($1, $2, $3, $4, $5, $6) ok', [TOKEN, 'whoop', 'trace-1', 'whoop-user-1', 'sleep.updated', 'sleep-uuid'])
  assert.equal((await add())[0].ok, true)
  assert.equal((await add())[0].ok, false, 'a retried delivery is ignored')
  const claimed = await job('select * from public.job_wearable_webhook_claim($1, 10)', [TOKEN])
  assert.equal(claimed.length, 1)
  assert.equal((await job('select * from public.job_wearable_webhook_claim($1, 10)', [TOKEN])).length, 0, 'a claimed event waits for its next attempt')
  const conns = await job('select * from public.job_wearable_connections_for($1, $2, $3) c', [TOKEN, 'whoop', 'whoop-user-1'])
  assert.equal(conns.length, 1)
  await job('select public.job_wearable_webhook_done($1, $2, $3, null)', [TOKEN, claimed[0].id, 'done'])
  assert.equal((await su('select status from public.wearable_webhook_events where id = $1', [claimed[0].id])).rows[0].status, 'done')
})

test('status changes back off on failure and stop on expired access', async () => {
  const [{ id: conn }] = await as(U.c1, 'select id from public.wearable_connections where client_id = $1', [C.c1])
  await job('select public.job_wearable_set_status($1, $2, $3, $4, false, false)', [TOKEN, conn, 'sync_failed', 'http_503'])
  await job('select public.job_wearable_set_status($1, $2, $3, $4, false, false)', [TOKEN, conn, 'sync_failed', 'http_503'])
  let [c] = (await su('select failure_count, next_sync_at > now() + interval \'9 minutes\' later from public.wearable_connections where id = $1', [conn])).rows
  assert.deepEqual(c, { failure_count: 2, later: true })
  await job('select public.job_wearable_set_status($1, $2, $3, $4, false, false)', [TOKEN, conn, 'reconnect_required', 'invalid_grant'])
  ;[c] = (await su('select status, next_sync_at from public.wearable_connections where id = $1', [conn])).rows
  assert.deepEqual(c, { status: 'reconnect_required', next_sync_at: null })
  assert.equal((await job('select * from public.job_wearable_due($1, 50)', [TOKEN])).some((x) => x.connection === conn), false)
  await job('select public.job_wearable_set_status($1, $2, $3, null, true, true)', [TOKEN, conn, 'active'])
  ;[c] = (await su('select status, failure_count, backfilled_at is not null b from public.wearable_connections where id = $1', [conn])).rows
  assert.deepEqual(c, { status: 'active', failure_count: 0, b: true })
})

test('coach alert actions are owner-only; the export has no tokens', async () => {
  await as(U.coach, 'select public.set_wearable_alert_state($1, $2, $3, $4, $5, null)', [WS, C.c1, 'sleep_decline:2026-12-01', 'sleep_decline', 'reviewed'])
  await assert.rejects(as(U.other, 'select public.set_wearable_alert_state($1, $2, $3, $4, $5, null)', [WS, C.c1, 'x', 'sleep_decline', 'reviewed']), /forbidden/)
  await assert.rejects(as(U.c1, 'select public.save_wearable_alert_rule($1, $2, true, 3, 3)', [WS, 'missed_steps']), /forbidden/)
  await as(U.coach, 'select public.save_wearable_alert_rule($1, $2, true, 3, 3)', [WS, 'missed_steps'])
  const doc = (await as(U.c1, 'select public.export_my_wearable_data($1) d', [WS]))[0].d
  assert.ok(doc.observations.length > 0 && doc.consent_history.length > 0)
  assert.doesNotMatch(JSON.stringify(doc), /enc-access|enc-refresh/)
})

test('disconnect destroys tokens at once; deleting data removes readings; erasure removes everything', async () => {
  const [{ id: conn }] = await as(U.c1, 'select id from public.wearable_connections where client_id = $1', [C.c1])
  const before = (await obs(U.c1)).filter((x) => !x.provider_record_id.startsWith('hk:')).length
  assert.equal((await as(U.c1, 'select public.wearable_disconnect($1, $2, false, $3) n', [WS, conn, 'w1']))[0].n, 0)
  assert.equal((await su('select count(*)::int n from public.wearable_credentials where connection_id = $1', [conn])).rows[0].n, 0)
  assert.equal((await obs(U.c1)).length, before, 'readings stay unless the client asks')
  await assert.rejects(job('select public.job_wearable_upsert($1, $2, $3::jsonb)', [TOKEN, conn, '[]']), /not_found/)
  assert.ok((await as(U.c1, 'select public.delete_my_wearable_data($1, $2, $3) n', [WS, 'whoop', 'w1']))[0].n > 0)
  assert.equal((await obs(U.c1)).length, 0)
  // Erasure: a second client with readings, then the owner erases them.
  await su("select public.job_wearable_upsert($1, $2, $3::jsonb)", [TOKEN, (await su("select id from public.wearable_connections where client_id = $1 and provider = 'apple_health'", [C.c2])).rows[0].id, JSON.stringify([row({ metric: 'steps', value: 5000, record: 'hk:steps:9' })])])
  await su('select app.erase_client($1, $2)', [C.c2, 'owner_erasure'])
  for (const t of ['wearable_connections', 'wearable_observations', 'wearable_metric_prefs', 'wearable_consents', 'wearable_sync_runs'])
    assert.equal((await su(`select count(*)::int n from public.${t} where client_id = $1`, [C.c2])).rows[0].n, 0, t)
})
