// Video check-in replies against a real, disposable Postgres. Invented names only. The Storage service is not
// here: its file table (storage.objects, from the test shim) stands in, with the same row-level rules applied.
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
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10) }

const U = {}, C = {}, K = {}
let WS, WX, T
const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
const begin = (who, checkin, f = {}) => as(who, 'select public.begin_checkin_video($1, $2, $3, $4, $5) r',
  [checkin, f.mime ?? 'video/mp4', f.size ?? 2_000_000, f.duration ?? 90, f.kind ?? 'camera']).then((r) => r[0].r)
// What the Storage service does on upload: insert the file's row as the uploader, under the bucket's rules.
const upload = (who, path, f = {}) => as(who, "insert into storage.objects (bucket_id, name, owner, metadata) values ($1, $2, $3, $4) returning name",
  [f.bucket ?? 'checkin-videos', path, who, { size: f.size ?? 2_000_000, mimetype: f.mimetype ?? 'video/mp4' }])
const finish = (who, video) => as(who, 'select public.finish_checkin_video($1) r', [video]).then((r) => r[0].r)
const pathFor = (who, video, ws = WS) => as(who, 'select public.checkin_video_path($1, $2) p', [ws, video]).then((r) => r[0].p)
const seeFiles = (who) => as(who, "select name from storage.objects where bucket_id = 'checkin-videos' order by name").then((r) => r.map((x) => x.name))
const rows = (who) => as(who, 'select id, checkin_id, status from public.checkin_videos order by created_at').then((r) => r)
async function draft(who, checkin, templates = []) {
  return (await as(who, 'select public.save_review_draft($1, null, $2::uuid[], $3::jsonb, null) r', [checkin, templates, '[]']))[0].r
}
const sendVideo = (who, checkin, rev, key = id(), note = false) => as(who, 'select public.send_review_with_video($1, $2, $3, $4) r', [checkin, key, rev, note]).then((r) => r[0].r)

before(async () => {
  for (const k of ['coach', 'other', 'c1', 'c2', 'c3']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `vd-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Video Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Video Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  for (const [k, name] of [['c1', 'Ada Video'], ['c2', 'Bo Video'], ['c3', 'Cy Video']]) {
    const mid = await member(WS, U[k], 'client')
    C[k] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [WS, mid, name])).rows[0].id
  }
  const today = (await su('select app.local_today($1)::text t', [WS])).rows[0].t
  const [y, m, dd] = today.split('-').map(Number)
  const lastWeek = addDays(today, -((new Date(Date.UTC(y, m - 1, dd)).getUTCDay() + 6) % 7) - 7)
  const q = (await su("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
  const opts = (await su('select distinct on (question_key) question_key, key from public.questionnaire_options where questionnaire_id = $1 order by question_key, position', [q])).rows
  const answers = Object.fromEntries(opts.map((o) => [o.question_key, o.key]))
  for (const k of ['c1', 'c2', 'c3']) K[k] = (await as(U[k], 'select public.submit_weekly_checkin($1, $2, $3) id', [WS, lastWeek, answers]))[0].id
  T = (await su('select id from public.feedback_templates where active order by grp, body limit 2')).rows.map((r) => r.id)
})
after(() => pool.end())

test('the bucket is private, 50 MB, MP4 or WebM only', async () => {
  const [b] = (await su("select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'checkin-videos'")).rows
  assert.deepEqual([b.public, Number(b.file_size_limit), b.allowed_mime_types], [false, 52428800, ['video/mp4', 'video/webm']])
})

test('only the owner starts a video, and only with sensible details', async () => {
  await assert.rejects(begin(U.c1, K.c1), /forbidden/)
  await assert.rejects(begin(U.other, K.c1), /forbidden/)
  for (const bad of [{ mime: 'video/quicktime' }, { size: 60_000_000 }, { size: 10 }, { duration: 0 }, { duration: 601 }, { kind: 'phone' }])
    await assert.rejects(begin(U.coach, K.c1, bad), /video_invalid/)
  assert.equal((await rows(U.coach)).length, 0)
})

test('upload goes only to the started address, then the video is checked and made ready', async () => {
  const v = await begin(U.coach, K.c1)
  assert.match(v.path, new RegExp(`^${WS}/${K.c1}/${v.id}\\.mp4$`))
  // Nobody else may upload there, and the owner may not upload anywhere else.
  await assert.rejects(upload(U.c1, v.path), /row-level security/)
  await assert.rejects(upload(U.other, v.path), /row-level security/)
  await assert.rejects(upload(U.coach, `${WS}/${K.c1}/${id()}.mp4`), /row-level security/)
  await assert.rejects(finish(U.coach, v.id), /video_missing/)
  await upload(U.coach, v.path)
  const done = await finish(U.coach, v.id)
  assert.equal(done.duration_s, 90)
  // A finished video takes no more uploads at its address.
  await assert.rejects(upload(U.coach, v.path.replace('.mp4', '-2.mp4')), /row-level security/)
  assert.deepEqual((await rows(U.coach)).map((r) => r.status), ['ready'])
})

test('a file of the wrong type or size is refused when finishing', async () => {
  const v = await begin(U.coach, K.c2, { mime: 'video/webm' })
  await upload(U.coach, v.path, { mimetype: 'video/mp4' })
  await assert.rejects(finish(U.coach, v.id), /video_invalid/)
  // Starting again replaces it and queues the old file for removal.
  const w = await begin(U.coach, K.c2, { mime: 'video/webm' })
  assert.deepEqual(await as(U.coach, 'select * from public.video_purge_list($1) p', [WS]).then((r) => r.map((x) => x.p)), [v.path])
  await upload(U.coach, w.path, { mimetype: 'video/webm;codecs=vp9,opus', size: 3_000_000 })
  assert.equal((await finish(U.coach, w.id)).size_bytes, 3_000_000)
})

test('the client sees nothing until the reply is sent, then only their own', async () => {
  const [v] = (await su('select id, object_path from public.checkin_videos where checkin_id = $1', [K.c1])).rows
  assert.equal((await rows(U.c1)).length, 0)
  assert.equal(await pathFor(U.c1, v.id), null)
  assert.deepEqual(await seeFiles(U.c1), [])
  assert.equal(await pathFor(U.coach, v.id), v.object_path)
  // Sending with the video alone (no messages) works; a send key repeated sends once.
  const rev = await draft(U.coach, K.c1)
  const key = id()
  assert.equal(await sendVideo(U.coach, K.c1, rev, key), 'sent')
  assert.equal(await sendVideo(U.coach, K.c1, rev, key), 'already_sent')
  assert.equal((await rows(U.c1)).length, 1)
  assert.deepEqual(await seeFiles(U.c1), [v.object_path])
  assert.equal((await rows(U.c2)).length, 0)
  assert.deepEqual(await seeFiles(U.c2), [])
  assert.deepEqual(await seeFiles(U.other), [])
  assert.equal(await pathFor(U.c2, v.id), null)
  assert.equal(await pathFor(U.other, v.id), null)
  // The first viewing is recorded for the coach; later ones don't move it.
  assert.equal(await pathFor(U.c1, v.id), v.object_path)
  const [{ viewed_at: first }] = await as(U.coach, 'select viewed_at from public.checkin_videos where id = $1', [v.id])
  assert.ok(first)
  await pathFor(U.c1, v.id)
  assert.deepEqual((await as(U.coach, 'select viewed_at from public.checkin_videos where id = $1', [v.id]))[0].viewed_at, first)
  // A client can't delete or replace the file.
  assert.equal((await as(U.c1, "delete from storage.objects where bucket_id = 'checkin-videos' returning name")).length, 0)
})

test('sending needs a finished video; a reply with no video still needs a message', async () => {
  const v = await begin(U.coach, K.c3)
  const rev = await draft(U.coach, K.c3)
  await assert.rejects(sendVideo(U.coach, K.c3, rev), /video_not_ready/)
  await assert.rejects(as(U.coach, 'select public.send_review($1, $2, $3)', [K.c3, id(), rev]), /templates_invalid/)
  await upload(U.coach, v.path); await finish(U.coach, v.id)
  // A note only goes with the AI path's flag.
  await su('update public.review_drafts set note = $2 where checkin_id = $1', [K.c3, 'Great week'])
  assert.equal(await sendVideo(U.coach, K.c3, rev, id(), false), 'sent')
  assert.equal((await su('select note from public.checkin_reviews where checkin_id = $1', [K.c3])).rows[0].note, null)
  // Too late to start another video on a sent reply.
  await assert.rejects(begin(U.coach, K.c3), /already_reviewed/)
})

test('removing a video queues its file; only the owner can delete it, and the queue only clears once it is gone', async () => {
  const [v] = (await su('select id, object_path from public.checkin_videos where checkin_id = $1', [K.c3])).rows
  await assert.rejects(as(U.c3, 'select public.remove_checkin_video($1)', [v.id]), /forbidden/)
  assert.equal((await as(U.coach, 'select public.remove_checkin_video($1) p', [v.id]))[0].p, v.object_path)
  assert.equal((await rows(U.c3)).length, 0)
  assert.equal(await pathFor(U.c3, v.id), null)
  // The client can no longer read the file; the owner still can (to delete it).
  assert.deepEqual(await seeFiles(U.c3), [])
  // Confirming before the file is gone clears nothing.
  assert.equal((await as(U.coach, 'select public.video_purge_done($1, $2) n', [WS, [v.object_path]]))[0].n, 0)
  assert.equal((await as(U.other, "delete from storage.objects where bucket_id = 'checkin-videos' and name = $1 returning name", [v.object_path])).length, 0)
  assert.equal((await as(U.coach, "delete from storage.objects where bucket_id = 'checkin-videos' and name = $1 returning name", [v.object_path])).length, 1)
  assert.equal((await as(U.coach, 'select public.video_purge_done($1, $2) n', [WS, [v.object_path]]))[0].n, 1)
  await assert.rejects(as(U.other, 'select public.video_purge_done($1, $2)', [WS, [v.object_path]]), /forbidden/)
})

test('the nightly backup lists finished videos only, and only with the job token', async () => {
  const TOKEN = 'video-backup-test-token-0123456789abcdef'
  await su("insert into public.job_tokens (name, digest) values ('email_job', sha256(convert_to($1, 'UTF8'))) on conflict (name) do update set digest = excluded.digest", [TOKEN])
  const ready = (await su("select object_path from public.checkin_videos where status = 'ready' order by created_at, object_path")).rows.map((r) => r.object_path)
  const listed = (await as(U.coach, 'select * from public.job_video_backup_list($1) p', [TOKEN])).map((r) => r.p)
  assert.deepEqual(listed, ready)
  assert.ok(listed.length > 0)
  const uploading = (await su("select object_path from public.checkin_videos where status <> 'ready'")).rows.map((r) => r.object_path)
  for (const p of uploading) assert.ok(!listed.includes(p))
  await assert.rejects(as(U.coach, "select * from public.job_video_backup_list('wrong')"), /forbidden/)
  await assert.rejects(as(U.c2, 'select * from public.job_video_backup_list(null)'), /forbidden/)
})

test('erasing a client queues their files, the export lists their videos, and the job needs its token', async () => {
  const exp = (await su('select app.client_export($1) e', [C.c1])).rows[0].e
  assert.equal(exp.coach_videos.length, 1)
  assert.equal(exp.coach_videos[0].length_seconds, 90)
  assert.ok(exp.coach_videos[0].first_watched_at)
  assert.ok('progress_photos' in exp && 'feedback_notes' in exp)
  const [v] = (await su('select object_path from public.checkin_videos where client_id = $1', [C.c1])).rows
  await su("select app.erase_client($1, 'retention')", [C.c1])
  assert.equal((await su('select count(*)::int n from public.checkin_videos where client_id = $1', [C.c1])).rows[0].n, 0)
  assert.ok((await as(U.coach, 'select * from public.video_purge_list($1) p', [WS])).some((r) => r.p === v.object_path))
  assert.deepEqual(await as(U.c2, 'select * from public.video_purge_list($1) p', [WS]), [])
  await assert.rejects(as(U.coach, "select * from public.job_video_purge_list('wrong')"), /forbidden/)
})
