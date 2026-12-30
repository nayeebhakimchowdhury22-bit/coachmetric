// Video check-in replies in a real browser (fake camera and microphone). The coach records a video on a waiting
// check-in, sends it on its own, and the client watches it; another client and another coach can't; a chosen
// file uploads and can be removed (its stored file goes too); an unused take stops a send. Run after reset.sh,
// with stub-auth.mjs (which stands in for Storage) and the app on :3000. Invented people only.
// SHOTS=<dir> saves screenshots there.
import { chromium, devices } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { openPart } from './phone.mjs'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
// Pages are awaited to 'load', not network idle: a video element keeps its connection open while it buffers.
const B = 'http://localhost:3000'
const FILES = process.env.E2E_STORAGE_DIR || '/tmp/e2e-storage'
const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const one = async (sql, p) => (await db.query(sql, p)).rows[0]
const shot = async (p, name, full = false) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full }) }

// Last week's check-in for both clients, waiting for a reply.
const as = async (email, sql, params) => {
  const c = await db.connect()
  try {
    const u = (await c.query('select id from auth.users where email = $1', [email])).rows[0].id
    await c.query('begin'); await c.query('set local role authenticated')
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: u, aal: 'aal1' })])
    const r = await c.query(sql, params); await c.query('commit'); return r.rows
  } finally { c.release() }
}
const lastWeek = (await one("select (date_trunc('week', app.local_today($1))::date - 7)::text d", [ws])).d
const qn = (await one("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).id
const answers = Object.fromEntries((await db.query('select distinct on (question_key) question_key, key from public.questionnaire_options where questionnaire_id = $1 order by question_key, position', [qn])).rows.map((o) => [o.question_key, o.key]))
const K = {}
for (const k of ['avery', 'blake']) {
  const have = await one("select k.id from public.weekly_checkins k join public.client_profiles cp on cp.id = k.client_id join public.memberships m on m.id = cp.membership_id join auth.users u on u.id = m.user_id where u.email = $1 and k.week_start = $2", [`e2e-${k}@example.com`, lastWeek])
  K[k] = have?.id ?? (await as(`e2e-${k}@example.com`, 'select public.submit_weekly_checkin($1, $2, $3) id', [ws, lastWeek, answers]))[0].id
}

const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] })
const page = async (who, opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1, ...opts })
  if (who) await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  await ctx.grantPermissions(['camera', 'microphone'], { origin: B }).catch(() => {})
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`))
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource: the server responded with a status of 404/.test(m.text())) errors.push(`${who} console: ${m.text()}`) })
  return p
}
// Waits for the page to settle (hydrated, data loaded); with a video on the page the network may never go quiet.
const settle = (p) => p.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
// The status code the app answers a video address with, without following the redirect.
const status = (p, id) => p.request.get(`${B}/checkin-video/${ws}/${id}`, { maxRedirects: 0 }).then((r) => [r.status(), r.headers().location ?? ''])
const loads = (p, sel = 'video.vidplayer') => p.locator(sel).first().evaluate((v) => new Promise((res) => {
  if (v.readyState >= 1) return res({ ok: true, d: v.duration })
  v.addEventListener('loadedmetadata', () => res({ ok: true, d: v.duration }), { once: true })
  v.addEventListener('error', () => res({ ok: false, d: 0 }), { once: true })
  setTimeout(() => res({ ok: false, d: -1 }), 8000)
}))

// 1. The coach records a camera video on Avery's check-in.
const coach = await page('coach')
await coach.goto(`${B}/coach/${ws}/review/${K.avery}`, { waitUntil: 'load' }); await settle(coach)
const sec = coach.locator('section.vidsec')
ok('the reply offers a Video message', await coach.locator('.composer .extra').getByRole('heading', { name: /Video message/ }).isVisible())
await openPart(coach, 'Video message')
ok('desktop offers camera, screen and file', await sec.getByRole('button', { name: 'Record with camera' }).isVisible()
  && await sec.getByRole('button', { name: 'Record your screen' }).isVisible() && await sec.getByRole('button', { name: 'Choose a video' }).isVisible())
const pp = (await coach.request.get(`${B}/coach/${ws}/review/${K.avery}`)).headers()['permissions-policy'] ?? ''
ok('review page allows camera, microphone and screen for this site only', /camera=\(self\)/.test(pp) && /microphone=\(self\)/.test(pp) && /display-capture=\(self\)/.test(pp), pp)
const ppClient = (await coach.request.get(`${B}/c/${ws}`)).headers()['permissions-policy'] ?? ''
ok('client pages keep the camera blocked', /camera=\(\)/.test(ppClient), ppClient)
await shot(coach, 'v01-reply-video-idle')
await sec.getByRole('button', { name: 'Record with camera' }).click()
await sec.locator('video.vidcam').waitFor()
ok('camera preview shows before recording', await sec.getByRole('button', { name: 'Start recording' }).isVisible())
await sec.getByRole('button', { name: 'Start recording' }).click()
await coach.waitForTimeout(3200)
ok('recording shows a running clock', /Recording 0:0[2-4]/.test(await sec.locator('.vidrec').innerText()), await sec.locator('.vidrec').innerText())
await shot(coach, 'v02-recording')
await sec.getByRole('button', { name: 'Stop' }).click()
await sec.getByRole('button', { name: 'Use this video' }).waitFor()
ok('the take plays back before uploading', (await loads(coach, 'section.vidsec video.vidplayer')).ok)
// Sending with an unused take is stopped.
await coach.getByRole('button', { name: /^Send/ }).click()
ok('an unused take stops the send', /Use this video/.test(await coach.locator('.composerfoot .formerr').innerText().catch(() => '')))
await shot(coach, 'v03-take')
await sec.getByRole('button', { name: 'Use this video' }).click()
await sec.getByText('Ready to send').waitFor({ timeout: 20000 })
const v1 = await one('select id, object_path, status, mime, duration_s, size_bytes, kind from public.checkin_videos where checkin_id = $1', [K.avery])
ok('the video is stored, finished and in the private bucket', v1?.status === 'ready' && fs.existsSync(path.join(FILES, 'checkin-videos', v1.object_path)), JSON.stringify(v1))
ok('recorded as MP4 or WebM, 2 to 5 seconds, camera', ['video/mp4', 'video/webm'].includes(v1.mime) && v1.duration_s >= 2 && v1.duration_s <= 5 && v1.kind === 'camera', `${v1.mime} ${v1.duration_s}s`)
ok('the coach plays it back from storage', (await loads(coach, 'section.vidsec video.vidplayer')).ok)
const [st, loc] = await status(coach, v1.id)
ok('video addresses redirect to a two-minute link on the storage host', st === 302 && loc.startsWith('http://127.0.0.1:54321/storage/v1/object/sign/checkin-videos/'), `${st} ${loc.slice(0, 80)}`)
await shot(coach, 'v04-ready')

// 2. Before sending, the client sees nothing.
const avery = await page('avery')
ok('client gets nothing before the reply is sent', (await status(avery, v1.id))[0] === 404)

// 3. Sent with the video alone.
await coach.reload({ waitUntil: 'load' }); await settle(coach)
ok('a reloaded reply keeps the video', await coach.locator('section.vidsec').getByText('Ready to send').isVisible())
await coach.getByRole('button', { name: /^Send/ }).click()
await coach.waitForURL((u) => !u.pathname.includes('/review/'), { timeout: 15000 }).catch(() => {})
const rv = await one('select (select count(*) from public.checkin_review_items i where i.checkin_id = r.checkin_id)::int items from public.checkin_reviews r where r.checkin_id = $1', [K.avery])
ok('the reply went with the video and no messages', rv?.items === 0, JSON.stringify(rv))

// 4. The client is told, and watches it.
await avery.goto(`${B}/c/${ws}`, { waitUntil: 'load' }); await settle(avery)
ok('client home says the coach sent a video', await avery.getByText('Your coach sent you a video').first().isVisible())
await shot(avery, 'v05-client-home')
await avery.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'load' }); await settle(avery)
ok('client check-in shows the video with the reply', await avery.locator('.feedcard video.vidplayer').count() === 1)
ok('client plays it', (await loads(avery, '.feedcard video.vidplayer')).ok)
await avery.locator('.feedcard video.vidplayer').scrollIntoViewIfNeeded()
await shot(avery, 'v06-client-checkin')
ok('first watch is recorded for the coach', !!(await one('select viewed_at from public.checkin_videos where id = $1', [v1.id])).viewed_at)
const phone = await page('avery', { ...devices['iPhone 13'] })
await phone.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'load' }); await settle(phone)
ok('client phone: video fits, no sideways scroll', await noOverflow(phone) && await phone.locator('.feedcard video.vidplayer').isVisible())
await phone.locator('.feedcard video.vidplayer').scrollIntoViewIfNeeded()
await shot(phone, 'v07-client-phone')

// 5. Nobody else.
const blake = await page('blake'), other = await page('other')
ok('another client gets nothing', (await status(blake, v1.id))[0] === 404)
ok('another coach gets nothing', (await status(other, v1.id))[0] === 404)
const anon = await page(null)
ok('signed out gets nothing', (await status(anon, v1.id))[0] !== 302)

// 6. The coach's sent panel says it was watched.
await coach.goto(`${B}/coach/${ws}/review/${K.avery}`, { waitUntil: 'load' }); await settle(coach)
ok('sent reply shows the video and when it was watched', await coach.locator('.sentpanel video.vidplayer').count() === 1 && /Watched/.test(await coach.locator('.sentpanel .vidmeta').innerText()))
await shot(coach, 'v08-sent')

// 7. A chosen file on Blake's check-in uploads, then is removed (with its stored file).
await coach.goto(`${B}/coach/${ws}/review/${K.blake}`, { waitUntil: 'load' }); await settle(coach)
const s2 = coach.locator('section.vidsec')
await s2.locator('input[type=file]').setInputFiles({ name: 'clip' + (v1.mime === 'video/mp4' ? '.mp4' : '.webm'), mimeType: v1.mime, buffer: fs.readFileSync(path.join(FILES, 'checkin-videos', v1.object_path)) })
await s2.getByRole('button', { name: 'Use this video' }).click({ timeout: 8000 }).catch(async (e) => { console.log('chosen file:', await s2.innerText()); throw e })
await s2.getByText('Ready to send').waitFor({ timeout: 20000 })
const v2 = await one('select id, object_path, kind from public.checkin_videos where checkin_id = $1', [K.blake])
ok('a chosen file uploads as an upload', v2?.kind === 'upload' && fs.existsSync(path.join(FILES, 'checkin-videos', v2.object_path)))
// A wrong type is refused before anything is sent.
await s2.locator('input[type=file]').setInputFiles({ name: 'clip.mov', mimeType: 'video/quicktime', buffer: Buffer.alloc(5000) })
ok('a MOV file is refused with a reason', /MP4 or WebM/.test(await s2.locator('.formerr').innerText().catch(() => '')))
await s2.getByRole('button', { name: 'Remove video' }).click()
await s2.getByRole('button', { name: 'Record with camera' }).waitFor()
await coach.waitForTimeout(300)
ok('removing deletes the row and the stored file, and clears the queue', !(await one('select 1 x from public.checkin_videos where checkin_id = $1', [K.blake]))
  && !fs.existsSync(path.join(FILES, 'checkin-videos', v2.object_path)) && !(await one('select 1 x from public.video_purge where object_path = $1', [v2.object_path])))
// With no video and no message the send asks for one.
await coach.getByRole('button', { name: /^Send/ }).click()
ok('nothing chosen asks for a message or a video', /saved reply or record a video/.test(await coach.locator('.composerfoot .formerr').innerText().catch(() => '')))

// 8. Phone coach: the recorder fits and offers no screen recording.
const cphone = await page('coach', { ...devices['iPhone 13'] })
await cphone.goto(`${B}/coach/${ws}/review/${K.blake}`, { waitUntil: 'load' }); await settle(cphone)
await cphone.getByRole('button', { name: /^(Write|Continue) reply$/ }).click(); await openPart(cphone, 'Video message')
await cphone.locator('section.vidsec').scrollIntoViewIfNeeded()
ok('coach phone: no screen recording, camera and file offered', await cphone.locator('section.vidsec').getByRole('button', { name: 'Record your screen' }).count() === 0
  && await cphone.locator('section.vidsec').getByRole('button', { name: 'Record with camera' }).isVisible())
ok('coach phone: no sideways scroll', await noOverflow(cphone))
await shot(cphone, 'v09-coach-phone')

ok('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '))
await browser.close(); await db.end()
console.log(results.join('\n'))
const failed = results.filter((r) => r.startsWith('FAIL')).length
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
