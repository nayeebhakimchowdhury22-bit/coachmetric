// TEST ONLY. Seeds the local end-to-end database with invented people and writes browser
// session cookies for each one. Run after apply.sh cm_e2e. No real names or health values.
import pg from 'pg'
import fs from 'node:fs'
import { sign } from './sign.mjs'

const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const q = (s, p) => db.query(s, p)
await q(`do $$ begin if not exists (select from pg_roles where rolname = 'authenticator') then
  create role authenticator login noinherit; end if; end $$`)
await q('grant anon, authenticated to authenticator')

const people = { coach: 'e2e-coach@example.com', avery: 'e2e-avery@example.com', blake: 'e2e-blake@example.com', other: 'e2e-other@example.com' }
const ids = {}
for (const [k, email] of Object.entries(people)) {
  ids[k] = (await q(`insert into auth.users (id, email, email_confirmed_at, encrypted_password) values (gen_random_uuid(), $1, now(), 'e2e-placeholder') returning id`, [email])).rows[0].id
}
const as = async (user, sql, params) => {
  const c = await db.connect()
  try {
    await c.query('begin'); await c.query('set local role authenticated')
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, aal: 'aal2' })])
    const r = await c.query(sql, params); await c.query('commit'); return r.rows
  } finally { c.release() }
}
await q("insert into public.coach_approvals (email, business_name) values ($1, 'Test Coaching Co'), ($2, 'Other Coaching Co')", [people.coach, people.other])
const ws = (await as(ids.coach, "select public.claim_coach_workspace('Europe/London') id"))[0].id
await as(ids.other, "select public.claim_coach_workspace('Europe/London') id")
for (const [k, name] of [['avery', 'Avery Example'], ['blake', 'Blake Example']]) {
  const t = (await as(ids.coach, 'select token from public.create_invitation($1, $2)', [ws, people[k]]))[0].token
  await as(ids[k], "select public.redeem_invitation($1, $2, true, 'pilot-2026-12')", [t, name])
}
// They joined last week (on its Sunday), so last week's check-in is open to them. Joining today would ask for nothing yet.
await q(`update public.client_profiles set created_at = (app.local_today($1) - extract(isodow from app.local_today($1))::int + time '12:00') at time zone 'Europe/London' where workspace_id = $1`, [ws])
// Both joined before messages were on from the start, so their conversations begin switched off.
await q('delete from public.message_threads where workspace_id = $1', [ws])
// Some history for Avery: steps on a few days of the last two weeks (invented values).
const avery = (await q("select id from public.client_profiles where display_name = 'Avery Example'")).rows[0].id
for (const [off, v] of [[-9, 6200], [-8, 0], [-6, 9100], [-3, 7400], [-2, 8800]])
  await q("insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'steps', app.local_today($1) + $3::int, $4)", [ws, avery, off, v])

const exp = Math.floor(Date.now() / 1000) + 8 * 3600
const cookies = {}
for (const [k, email] of Object.entries(people)) {
  const aal = 'aal1'
  const access_token = sign({ sub: ids[k], email, role: 'authenticated', aud: 'authenticated', aal, exp, iat: exp - 8 * 3600, session_id: crypto.randomUUID() })
  const session = { access_token, token_type: 'bearer', expires_in: 8 * 3600, expires_at: exp, refresh_token: 'e2e-not-used', user: { id: ids[k], email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } }
  cookies[k] = 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url')
}
fs.writeFileSync(process.env.E2E_OUT || '/tmp/e2e-sessions.json', JSON.stringify({ ws, cookies }))
console.log('seeded workspace', ws)
await db.end()
