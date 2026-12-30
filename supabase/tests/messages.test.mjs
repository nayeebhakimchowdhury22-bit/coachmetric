// Direct messages (CM16) against a real, disposable Postgres. Invented names only.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4 })
const su = (sql, params) => pool.query(sql, params)
const id = () => crypto.randomUUID()
async function as(user, sql, params = [], aal = 'aal2') {
  const c = await pool.connect()
  try {
    await c.query('begin'); await c.query('set local role authenticated')
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, aal })])
    const r = await c.query(sql, params); await c.query('commit'); return r.rows
  } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
const U = {}, C = {}, M = {}
let WS, WX
const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
async function client(key, name, ws) {
  U[key] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[key], `ms-${key}@example.com`])
  M[key] = await member(ws, U[key], 'client')
  C[key] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [ws, M[key], name])).rows[0].id
}
const send = (who, body, client = null, ws = WS) => as(who, 'select public.send_message($1, $2, $3) id', [ws, client, body]).then((r) => r[0].id)
const onoff = (who, clients, on, ws = WS) => as(who, 'select public.set_messaging($1, $2, $3) n', [ws, clients, on]).then((r) => r[0].n)
const seen = (who, ws = WS) => as(who, 'select client_id, from_coach, body from public.messages where workspace_id = $1 order by created_at', [ws])
const alerts = (mid) => su("select read_at from public.notifications where recipient_id = $1 and kind = 'message_received'", [mid]).then((r) => r.rows)

before(async () => {
  for (const k of ['coach', 'other']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `ms-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Chat Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Chat Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  M.coach = await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  await client('c1', 'Ada Chat', WS); await client('c2', 'Bo Chat', WS); await client('x1', 'Cy Elsewhere', WX)
  // As for clients who joined before messages were on from the start.
  await su('delete from public.message_threads where workspace_id in ($1, $2)', [WS, WX])
})
after(() => pool.end())

test('messaging is off until the coach turns it on', async () => {
  await assert.rejects(send(U.c1, 'Hello?'), /messaging_off/)
  await assert.rejects(send(U.coach, 'Hi Ada', C.c1), /messaging_off/)
  await assert.rejects(onoff(U.c1, [C.c1], true), /forbidden/)
  await assert.rejects(onoff(U.other, [C.c1], true), /forbidden/)
  await assert.rejects(onoff(U.other, [C.c1], true, WX), /messaging_clients_invalid/)
  await assert.rejects(onoff(U.coach, [], true), /messaging_clients_invalid/)
  assert.equal(await onoff(U.coach, [C.c1, C.c2], true), 2)
  assert.equal(await onoff(U.coach, [C.c1], true), 0, 'no change counted twice')
})

test('either side writes; each sees only their own conversation', async () => {
  await send(U.coach, 'Hi Ada, how did the week go?', C.c1)
  await send(U.c1, 'Good! See https://example.com/run')
  await send(U.c2, 'Quick question')
  assert.deepEqual((await seen(U.c1)).map((m) => [m.from_coach, m.body]), [[true, 'Hi Ada, how did the week go?'], [false, 'Good! See https://example.com/run']])
  assert.equal((await seen(U.c2)).length, 1)
  assert.equal((await seen(U.coach)).length, 3)
  assert.equal((await seen(U.other)).length, 0)
  assert.equal((await seen(U.x1)).length, 0)
  // A client can't write into someone else's conversation: the client argument is ignored for them.
  await send(U.c2, 'Only mine', C.c1)
  assert.equal((await seen(U.c1)).length, 2)
  await assert.rejects(send(U.coach, '   ', C.c1), /message_invalid/)
  await assert.rejects(send(U.coach, 'x'.repeat(2001), C.c1), /message_invalid/)
  await assert.rejects(send(U.other, 'Hello', C.c1, WX), /forbidden/)
  await assert.rejects(send(U.coach, 'Hi', C.x1), /forbidden/)
  // Nobody writes to the tables directly.
  await assert.rejects(as(U.c1, 'insert into public.messages (workspace_id, client_id, from_coach, sender_id, body) values ($1,$2,true,$3,$4)', [WS, C.c1, U.c1, 'fake']), /permission denied/)
  await assert.rejects(as(U.c1, 'update public.message_threads set enabled = true'), /permission denied/)
})

test('one alert per unread stretch, cleared by reading', async () => {
  assert.equal((await alerts(M.coach)).filter((a) => !a.read_at).length, 2, 'one per conversation with unread messages')
  await send(U.c1, 'And another thing')
  assert.equal((await alerts(M.coach)).filter((a) => !a.read_at).length, 2)
  await as(U.coach, 'select public.read_messages($1, $2)', [WS, C.c1])
  assert.equal((await alerts(M.coach)).filter((a) => !a.read_at).length, 1)
  const t = (await as(U.coach, 'select coach_read_at, client_read_at, last_message_at from public.message_threads where client_id = $1', [C.c1]))[0]
  assert.ok(t.coach_read_at >= t.last_message_at)
  assert.equal((await alerts(M.c1)).length, 1)
  await as(U.c1, 'select public.read_messages($1, null)', [WS])
  assert.ok((await alerts(M.c1)).every((a) => a.read_at))
})

test('switching off or pausing stops new messages but keeps history', async () => {
  await onoff(U.coach, [C.c2], false)
  await assert.rejects(send(U.c2, 'Still there?'), /messaging_off/)
  await assert.rejects(send(U.coach, 'Hi Bo', C.c2), /messaging_off/)
  assert.equal((await seen(U.c2)).length, 2)
  await su('update public.client_profiles set archived_at = now() where id = $1', [C.c1])
  await assert.rejects(send(U.coach, 'Hi', C.c1), /messaging_off/)
  await assert.rejects(send(U.c1, 'Hi'), /forbidden/)
  assert.ok((await seen(U.c1)).length >= 3, 'a paused client still reads their history')
  await assert.rejects(onoff(U.coach, [C.c1], true), /messaging_clients_invalid/)
  await su('update public.client_profiles set archived_at = null where id = $1', [C.c1])
})

test('hours and reply time are checked', async () => {
  await as(U.coach, 'select public.save_message_settings($1, $2, $3)', [WS, 'Mon to Fri, 9am to 5pm', 24])
  assert.equal((await su('select message_hours, reply_hours from public.workspaces where id = $1', [WS])).rows[0].reply_hours, 24)
  await assert.rejects(as(U.coach, 'select public.save_message_settings($1, $2, $3)', [WS, 'x'.repeat(121), 24]), /message_settings_invalid/)
  await assert.rejects(as(U.coach, 'select public.save_message_settings($1, $2, $3)', [WS, null, 0]), /message_settings_invalid/)
  await assert.rejects(as(U.c1, 'select public.save_message_settings($1, $2, $3)', [WS, null, 12]), /forbidden/)
})

test('the data download includes messages; erasure removes them', async () => {
  const { e } = (await su('select app.client_export($1) e', [C.c1])).rows[0]
  assert.ok(e.messages.length >= 3 && e.messages.some((m) => m.from === 'coach') && e.messages.some((m) => m.from === 'you'))
  assert.ok('progress_photos' in e)
  await su("select app.erase_client($1, 'owner_erasure')", [C.c1])
  assert.equal((await su('select count(*)::int n from public.messages where client_id = $1', [C.c1])).rows[0].n, 0)
})

test('messages are on for a client who joins now, and stay as they were for everyone else', async () => {
  const before = (await su('select client_id, enabled from public.message_threads where workspace_id = $1 order by client_id', [WS])).rows
  await client('c9', 'New Chat', WS)
  assert.ok(await send(U.c9, 'Hello, just joined'))
  assert.deepEqual((await su('select client_id, enabled from public.message_threads where workspace_id = $1 and client_id <> $2 order by client_id', [WS, C.c9])).rows, before)
  assert.equal(await onoff(U.coach, [C.c9], false), 1)
  await assert.rejects(send(U.c9, 'Still there?'), /messaging_off/)
})
