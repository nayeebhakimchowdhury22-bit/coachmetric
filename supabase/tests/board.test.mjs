// CM17 noticeboard against a real, disposable Postgres. Invented names only.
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

const U = {}, C = {}
let WS, WX
const SAVE = 'select public.save_board_item($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) id'
// save(who, { item, kind, title, body, link, starts, ends, tz, place, audience, recipients, options, pinned })
const save = (who, f, ws = WS) => as(who, SAVE, [ws, f.item ?? null, f.kind ?? 'post', f.title ?? 'Hello', f.body ?? '', f.link ?? null,
  f.starts ?? null, f.ends ?? null, f.tz ?? null, f.place ?? null, f.audience ?? 'everyone', f.recipients ?? null, f.options ?? null, f.pinned ?? false]).then((r) => r[0].id)
const status = (who, item, action, ws = WS) => as(who, 'select public.set_board_status($1, $2, $3)', [ws, item, action])
const visible = async (who, ws = WS) => (await as(who, 'select id from public.board_items where workspace_id = $1', [ws])).map((r) => r.id)
const counts = async (who, items, ws = WS) => (await as(who, 'select item_id, answer, n from public.board_counts($1, $2)', [ws, items]))
const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
async function client(key, name) {
  U[key] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[key], `bd-${key}@example.com`])
  const mid = await member(WS, U[key], 'client')
  C[key] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [WS, mid, name])).rows[0].id
}
const next = new Date().getUTCFullYear() + 1

before(async () => {
  for (const k of ['coach', 'other']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `bd-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Board Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Board Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  for (const [k, n] of [['c1', 'Ada Test'], ['c2', 'Bo Test'], ['c3', 'Cy Test']]) await client(k, n)
})
after(() => pool.end())

test('fields are checked, and only the owner can write', async () => {
  await assert.rejects(save(U.coach, { title: '   ' }), /board_title_invalid/)
  await assert.rejects(save(U.coach, { body: 'x'.repeat(4001) }), /board_body_too_long/)
  await assert.rejects(save(U.coach, { link: 'http://example.com/video' }), /board_link_invalid/)
  await assert.rejects(save(U.coach, { link: 'javascript:alert(1)' }), /board_link_invalid/)
  await assert.rejects(save(U.coach, { kind: 'event', title: 'Park session', tz: 'Europe/London', place: 'Main gate' }), /board_event_time_missing/)
  await assert.rejects(save(U.coach, { kind: 'event', title: 'Park session', starts: `${next}-05-02 09:00`, tz: 'Mars/Olympus', place: 'Main gate' }), /board_time_zone_invalid/)
  await assert.rejects(save(U.coach, { kind: 'event', title: 'Park session', starts: `${next}-05-02 09:00`, tz: 'Europe/London' }), /board_event_place_missing/)
  await assert.rejects(save(U.coach, { kind: 'event', title: 'Park session', starts: `${next}-05-02 09:00`, ends: `${next}-05-02 08:00`, tz: 'Europe/London', place: 'Gate' }), /board_event_end_invalid/)
  await assert.rejects(save(U.coach, { kind: 'poll', title: 'Pick one', options: ['Only'] }), /board_poll_options_invalid/)
  await assert.rejects(save(U.coach, { kind: 'poll', title: 'Pick one', options: ['Same', 'same'] }), /board_poll_options_invalid/)
  await assert.rejects(save(U.coach, { kind: 'poll', title: 'Pick one', options: ['1', '2', '3', '4', '5', '6', '7'] }), /board_poll_options_invalid/)
  await assert.rejects(save(U.coach, { kind: 'post', options: ['A', 'B'] }), /board_fields_invalid/)
  await assert.rejects(save(U.coach, { audience: 'selected', recipients: [] }), /board_recipients_invalid/)
  await assert.rejects(save(U.coach, { audience: 'selected', recipients: [id()] }), /board_recipients_invalid/)
  await assert.rejects(save(U.coach, { audience: 'everyone', recipients: [C.c1] }), /board_recipients_invalid/)
  await assert.rejects(save(U.c1, { title: 'Not mine' }), /forbidden/)
  await assert.rejects(save(U.other, { title: 'Wrong workspace' }), /forbidden/)
  // The other owner cannot point their own workspace at this one's clients.
  await assert.rejects(save(U.other, { audience: 'selected', recipients: [C.c1] }, WX), /board_recipients_invalid/)
})

test('an event time is the wall-clock time in its own time zone', async () => {
  const e = await save(U.coach, { kind: 'event', title: 'Summer run', starts: `${next}-07-04 09:30`, ends: `${next}-07-04 11:00`, tz: 'Europe/London', place: 'Riverside' })
  const [r] = (await su("select to_char(starts_at at time zone 'UTC', 'HH24:MI') s, to_char(ends_at at time zone 'UTC', 'HH24:MI') e, time_zone from public.board_items where id = $1", [e])).rows
  assert.deepEqual([r.s, r.e, r.time_zone], ['08:30', '10:00', 'Europe/London'])
  await status(U.coach, e, 'delete')
})

test('drafts stay with the coach; publishing shows the item and alerts its audience once', async () => {
  const g = await save(U.coach, { kind: 'guide', title: 'How to log a workout', body: 'Open Train.\nTap the session.', link: 'https://video.example.com/log' })
  assert.ok((await visible(U.coach)).includes(g))
  assert.ok(!(await visible(U.c1)).includes(g))
  await status(U.coach, g, 'publish')
  for (const k of ['c1', 'c2', 'c3']) assert.ok((await visible(U[k])).includes(g), k)
  const alerts = async () => Number((await su("select count(*) n from public.notifications where kind = 'board_posted' and subject_id = $1", [g])).rows[0].n)
  assert.equal(await alerts(), 3)
  // Archive, restore, publish again: still one alert each.
  await status(U.coach, g, 'archive')
  assert.ok(!(await visible(U.c1)).includes(g))
  await status(U.coach, g, 'restore')
  await status(U.coach, g, 'publish')
  assert.equal(await alerts(), 3)
  await assert.rejects(status(U.coach, g, 'delete'), /board_published_before/)
  await assert.rejects(status(U.c1, g, 'archive'), /forbidden/)
})

test('join later and see an Everyone guide only (and the preview leaves chosen-client items out)', async () => {
  const guide = await save(U.coach, { kind: 'guide', title: 'Welcome pack' })
  const only = await save(U.coach, { kind: 'post', title: 'For Ada and Bo', audience: 'selected', recipients: [C.c1, C.c2] })
  await status(U.coach, guide, 'publish'); await status(U.coach, only, 'publish')
  await client('late', 'Lou Later')
  const seen = await visible(U.late)
  assert.ok(seen.includes(guide))
  assert.ok(!seen.includes(only))
  assert.ok((await visible(U.c1)).includes(only))
  assert.ok(!(await visible(U.c3)).includes(only))
  // A client cannot see who else an item went to.
  assert.equal((await as(U.c1, 'select * from public.board_recipients')).length, 0)
  assert.equal((await as(U.coach, 'select * from public.board_recipients where item_id = $1', [only])).length, 2)
  // Joining later brings no alert for older items.
  assert.equal(Number((await su("select count(*) n from public.notifications where kind = 'board_posted' and client_id = $1", [C.late])).rows[0].n), 0)
})

test('change a vote twice and count one response', async () => {
  const p = await save(U.coach, { kind: 'poll', title: 'Best time for a group session?', options: ['Saturday 9am', 'Sunday 10am', 'Weekday evening'] })
  await assert.rejects(as(U.c1, 'select public.board_vote($1, $2, $3)', [WS, p, id()]), /not_found/) // still a draft
  await status(U.coach, p, 'publish')
  const opts = (await as(U.c1, 'select id, label from public.board_poll_options where item_id = $1 order by position', [p]))
  assert.deepEqual(opts.map((o) => o.label), ['Saturday 9am', 'Sunday 10am', 'Weekday evening'])
  await as(U.c1, 'select public.board_vote($1, $2, $3)', [WS, p, opts[0].id])
  await as(U.c1, 'select public.board_vote($1, $2, $3)', [WS, p, opts[1].id])
  await as(U.c1, 'select public.board_vote($1, $2, $3)', [WS, p, opts[2].id])
  await as(U.c2, 'select public.board_vote($1, $2, $3)', [WS, p, opts[2].id])
  assert.equal(Number((await su('select count(*) n from public.board_votes where item_id = $1', [p])).rows[0].n), 2)
  const c = await counts(U.c3, [p])
  assert.deepEqual(c.map((r) => [r.answer, r.n]), [[opts[2].id, 2]])
  // A choice from another poll is refused.
  const other = await save(U.coach, { kind: 'poll', title: 'Other', options: ['Yes', 'No'] })
  const [o] = await as(U.coach, 'select id from public.board_poll_options where item_id = $1 limit 1', [other])
  await assert.rejects(as(U.c1, 'select public.board_vote($1, $2, $3)', [WS, p, o.id]), /board_option_invalid/)
  // Named answers: the coach sees everyone's, a client only their own.
  assert.equal((await as(U.coach, 'select * from public.board_votes where item_id = $1', [p])).length, 2)
  const mine = await as(U.c1, 'select client_id from public.board_votes where item_id = $1', [p])
  assert.deepEqual(mine.map((r) => r.client_id), [C.c1])
  // Options are fixed once anyone has voted; the title can still change.
  await assert.rejects(save(U.coach, { item: p, kind: 'poll', title: 'Best time?', options: ['Saturday 9am', 'Sunday 11am', 'Weekday evening'] }), /board_poll_locked/)
  await save(U.coach, { item: p, kind: 'poll', title: 'Best time?', options: ['Saturday 9am', 'Sunday 10am', 'Weekday evening'] })
  await assert.rejects(save(U.coach, { item: p, kind: 'post', title: 'Best time?' }), /board_kind_locked/)
})

test('revoke access and retry the old event link', async () => {
  const e = await save(U.coach, { kind: 'event', title: 'Group session', starts: `${next}-05-02 09:00`, tz: 'Europe/London', link: 'https://meet.example.com/abc',
    audience: 'selected', recipients: [C.c1, C.c2] })
  await status(U.coach, e, 'publish')
  await as(U.c2, 'select public.board_rsvp($1, $2, $3)', [WS, e, 'going'])
  await as(U.c2, 'select public.board_rsvp($1, $2, $3)', [WS, e, 'not_going'])
  await as(U.c1, 'select public.board_rsvp($1, $2, $3)', [WS, e, 'going'])
  assert.deepEqual((await counts(U.c1, [e])).map((r) => [r.answer, r.n]).sort(), [['going', 1], ['not_going', 1]])
  await assert.rejects(as(U.c3, 'select public.board_rsvp($1, $2, $3)', [WS, e, 'going']), /not_found/)
  assert.equal((await counts(U.c3, [e])).length, 0)
  // Take Bo off the list: the old link and the answer button both stop working.
  await save(U.coach, { item: e, kind: 'event', title: 'Group session', starts: `${next}-05-02 09:00`, tz: 'Europe/London', link: 'https://meet.example.com/abc',
    audience: 'selected', recipients: [C.c1, C.c3] })
  assert.ok(!(await visible(U.c2)).includes(e))
  await assert.rejects(as(U.c2, 'select public.board_rsvp($1, $2, $3)', [WS, e, 'going']), /not_found/)
  // Cy was added after publishing: one alert for them, none repeated for Ada.
  const n = async (c) => Number((await su("select count(*) n from public.notifications where kind = 'board_posted' and subject_id = $1 and client_id = $2", [e, c])).rows[0].n)
  assert.deepEqual([await n(C.c1), await n(C.c3)], [1, 1])
  // An archived client sees nothing, even an Everyone item.
  const all = await save(U.coach, { title: 'Everyone update' })
  await status(U.coach, all, 'publish')
  await su('update public.client_profiles set archived_at = now() where id = $1', [C.c3])
  assert.equal((await visible(U.c3)).length, 0)
  await assert.rejects(as(U.c3, 'select public.board_rsvp($1, $2, $3)', [WS, e, 'going']), /forbidden/)
  await su('update public.client_profiles set archived_at = null where id = $1', [C.c3])
  // An archived item is gone for clients too.
  await status(U.coach, e, 'archive')
  await assert.rejects(as(U.c1, 'select public.board_rsvp($1, $2, $3)', [WS, e, 'going']), /not_found/)
})

test('answers close when the event starts', async () => {
  const e = await save(U.coach, { kind: 'event', title: 'Started already', starts: `${next}-01-10 09:00`, tz: 'UTC', place: 'Gym' })
  await status(U.coach, e, 'publish')
  await su("update public.board_items set starts_at = now() - interval '1 minute' where id = $1", [e])
  await assert.rejects(as(U.c1, 'select public.board_rsvp($1, $2, $3)', [WS, e, 'going']), /board_event_started/)
  await assert.rejects(as(U.c1, 'select public.board_rsvp($1, $2, $3)', [WS, e, 'maybe']), /board_event_started|board_fields_invalid/)
})

test('another workspace sees nothing', async () => {
  assert.equal((await visible(U.other)).length, 0)
  assert.equal((await as(U.other, 'select * from public.board_votes')).length, 0)
  assert.equal((await as(U.other, 'select * from public.board_rsvps')).length, 0)
  assert.equal((await as(U.other, 'select * from public.board_poll_options')).length, 0)
  const any = (await su('select id from public.board_items where workspace_id = $1 limit 5', [WS])).rows.map((r) => r.id)
  assert.equal((await counts(U.other, any, WX)).length, 0)
  assert.equal((await counts(U.other, any, WS)).length, 0)
})

test('alert muting and the export', async () => {
  await as(U.c1, "select public.set_alert_mute($1, 'board_posted', true)", [WS])
  const p = await save(U.coach, { title: 'Muted news' })
  await status(U.coach, p, 'publish')
  assert.equal(Number((await su("select count(*) n from public.notifications where subject_id = $1 and client_id = $2", [p, C.c1])).rows[0].n), 0)
  assert.equal(Number((await su("select count(*) n from public.notifications where subject_id = $1 and client_id = $2", [p, C.c2])).rows[0].n), 1)
  await assert.rejects(as(U.coach, "select public.set_alert_mute($1, 'board_posted', true)", [WS]), /alert_kind_invalid/)
  const { e } = (await su('select app.client_export($1) e', [C.c1])).rows[0]
  assert.equal(e.board_votes.length, 1)
  assert.equal(e.board_votes[0].choice, 'Weekday evening')
  assert.equal(e.board_event_answers.length, 1)
  assert.equal(e.board_event_answers[0].answer, 'going')
  assert.ok(e.habits !== undefined, 'older export sections are kept')
})

test('a draft can be deleted', async () => {
  const d = await save(U.coach, { title: 'Scratch' })
  await status(U.coach, d, 'delete')
  assert.equal((await su('select count(*) n from public.board_items where id = $1', [d])).rows[0].n, '0')
})
