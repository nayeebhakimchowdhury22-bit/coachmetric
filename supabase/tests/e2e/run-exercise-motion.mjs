// Exercise animation library in a real browser. Run after reset.sh, against the unzipped packs:
//   MOTION_PACK=/path/to/CoachMetric-Motion-420  CATALOGUE_PACK=/path/to/CoachMetric-Exercise-Import  node supabase/tests/e2e/run-exercise-motion.mjs
// Optional SHOTS=/some/folder saves screenshots. People and workout values are invented.
import { chromium, devices } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const MP = process.env.MOTION_PACK, CP = process.env.CATALOGUE_PACK, SHOTS = process.env.SHOTS
if (!MP || !CP) throw new Error('Set MOTION_PACK and CATALOGUE_PACK to the unzipped folders')
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const q1 = async (sql, p) => (await db.query(sql, p)).rows[0]
const B = 'http://localhost:3000'
const errors = [], results = [], external = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const shot = async (p, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, name) }) } }
const browser = await chromium.launch()
async function as(who, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, ...opts })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`))
  p.on('request', (r) => { const h = new URL(r.url()).hostname; if (h !== 'localhost' && h !== '127.0.0.1' && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) external.push(r.url()) })
  return p
}
// The player's frame is ready once its Play button is enabled.
const ready = (p) => p.locator('.mp .mp-bar button', { hasText: /^(Play|Pause)$/ }).first().waitFor({ state: 'visible' })
  .then(() => p.waitForFunction(() => { const b = [...document.querySelectorAll('.mp .mp-bar button')].find((x) => /^(Play|Pause)$/.test(x.textContent)); return b && !b.disabled }, null, { timeout: 8000 }))

const coachId = (await q1("select user_id from public.memberships where workspace_id = $1 and role = 'owner'", [ws])).user_id
await db.query('insert into public.platform_admins (user_id) values ($1) on conflict do nothing', [coachId])
const originals = (await db.query('select id, name from public.exercises where workspace_id is null order by id')).rows

// 1. Staff pages are invisible to everyone else.
const client = await as('avery')
await client.goto(`${B}/admin/motion`, { waitUntil: 'networkidle' })
ok('a client gets Not found on the admin page', await client.getByRole('heading', { name: /not found/i }).first().isVisible())

// 2. Import the catalogue, renderer and manifest in one go.
const coach = await as('coach')
await coach.goto(`${B}/admin/motion/import`, { waitUntil: 'networkidle' })
await coach.setInputFiles('#mfiles', [path.join(CP, 'exercises.json'), path.join(MP, 'source/vector.js'), path.join(MP, 'source/press.js'), path.join(MP, 'manifest.json')])
await coach.getByRole('button', { name: /^Import 4 files$/ }).click()
await coach.getByText(/^Manifest:/).waitFor({ timeout: 120000 })
const log = await coach.locator('[role=status] ul').innerText()
ok('catalogue: 1,500 added', log.includes('Catalogue: 1500 added, 0 updated, 0 unchanged'), log.split('\n')[0])
ok('renderer stored', log.includes('Renderer: version 1.'))
ok('manifest: 420 pending, 1,080 without a clip, none unmatched', log.includes('Manifest: 420 new animations waiting for review, 0 unchanged, 1080 without a clip yet, 0 unmatched'), log.split('\n').at(-1))
await shot(coach, 'm1-import.png')
ok('nothing arrives approved', (await q1("select count(*) filter (where status = 'pending_review')::int p, count(*)::int n from public.motion_assets")).p === 420)
ok('original exercises untouched', JSON.stringify((await db.query('select id, name from public.exercises where workspace_id is null and catalogue_id is null order by id')).rows) === JSON.stringify(originals))
await coach.reload({ waitUntil: 'networkidle' })
await coach.setInputFiles('#mfiles', [path.join(MP, 'manifest.json')])
await coach.getByRole('button', { name: /^Import 1 file$/ }).click()
await coach.getByText(/^Manifest:/).waitFor({ timeout: 60000 })
ok('re-importing changes nothing', (await coach.locator('[role=status] ul').innerText()).includes('0 new animations waiting for review, 420 unchanged'))

// An unknown id is reported and left alone, never matched by name.
const ghost = JSON.parse(fs.readFileSync(path.join(MP, 'manifest.json'), 'utf8')).find((r) => r.asset)
const tmp = fs.mkdtempSync('/tmp/motion-e2e-'); const ghostFile = path.join(tmp, 'ghost-manifest.json')
fs.writeFileSync(ghostFile, JSON.stringify([{ ...ghost, exercise_id: 'cm_ffffffffffffffff' }]))
await coach.reload({ waitUntil: 'networkidle' })
await coach.setInputFiles('#mfiles', [ghostFile])
await coach.getByRole('button', { name: /^Import 1 file$/ }).click()
await coach.getByText(/1 unmatched IDs/).waitFor({ timeout: 30000 })
ok('unmatched id listed and not created', (await q1("select count(*)::int n from public.motion_assets where catalogue_id = 'cm_ffffffffffffffff'")).n === 0)

// 3. A programme for Avery with an animated catalogue movement, one with no clip, and an original built-in.
const SIT = 'cm_ccd1b9da67e032ff'
const sit = await q1('select id from public.exercises where catalogue_id = $1', [SIT])
const unrendered = (await q1("select e.id from public.exercises e where e.catalogue_id is not null and not exists (select 1 from public.motion_assets a where a.catalogue_id = e.catalogue_id) order by e.catalogue_id limit 1")).id
const bench = (await q1("select id from public.exercises where name = 'Bench press' and catalogue_id is null")).id
const row = (id) => ({ exercise_id: id, sets: 2, rep_low: 8, rep_high: 10, start_kg: null, load_unit: 'kg', effort_kind: null, effort: null, rest_seconds: null, tempo: null, alternatives: [], note: null })
const c = await db.connect()
await c.query('begin'); await c.query('set local role authenticated')
await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: coachId, aal: 'aal2' })])
// save_programme returns the new version's id.
const vid = (await c.query("select public.save_programme($1, null, 'Motion test plan', $2::jsonb, true) id", [ws, JSON.stringify([{ name: 'Day A', exercises: [row(sit.id), row(unrendered), row(bench)] }])])).rows[0].id
const avery = (await c.query("select id from public.client_profiles where display_name = 'Avery Example'")).rows[0].id
await c.query('select public.assign_programme($1, $2, app.local_today($3))', [avery, vid, ws])
await c.query('commit'); c.release()

const asset = (await q1('select id from public.motion_assets where catalogue_id = $1', [SIT])).id
await client.goto(`${B}/c/${ws}/train`, { waitUntil: 'networkidle' })
ok('pending animation not offered to the client', (await client.getByRole('button', { name: /^Play demonstration/ }).count()) === 0)
ok('pending frame refused for the client', (await client.request.get(`${B}/motion-frame/${ws}/${asset}`)).status() === 404)

// 4. Review: preview, controls, approve with all checks.
await coach.goto(`${B}/admin/motion`, { waitUntil: 'networkidle' })
ok('queue lists 420 waiting', await coach.getByRole('link', { name: 'Waiting for review (420)' }).isVisible())
await shot(coach, 'm2-queue.png')
await coach.goto(`${B}/admin/motion/${asset}`, { waitUntil: 'networkidle' })
await coach.getByRole('button', { name: /^Play demonstration/ }).click()
await ready(coach)
const fr = await coach.request.get(`${B}/motion-frame/review/${asset}`)
const csp = fr.headers()['content-security-policy'] ?? ''
ok('frame has its own locked-down policy', /sandbox allow-scripts/.test(csp) && /connect-src 'none'/.test(csp) && /frame-ancestors 'self'/.test(csp) && fr.headers()['x-frame-options'] === 'SAMEORIGIN', csp)
ok('the iframe is sandboxed without same-origin', (await coach.locator('.mp iframe').getAttribute('sandbox')) === 'allow-scripts')
// Pressing Play demonstration is the click that starts it.
await coach.getByRole('button', { name: 'Pause', exact: true }).waitFor()
await coach.getByRole('button', { name: 'Pause', exact: true }).click()
await coach.getByRole('button', { name: 'Play', exact: true }).click()
await coach.getByRole('button', { name: 'Pause', exact: true }).waitFor()
await coach.waitForTimeout(1200)
await shot(coach, 'm3-review-playing.png')
await coach.getByRole('button', { name: 'Slow motion', exact: true }).click()
ok('slow motion toggles', (await coach.getByRole('button', { name: 'Slow motion on' }).getAttribute('aria-pressed')) === 'true')
await coach.getByRole('button', { name: 'Loop on' }).click()
ok('loop toggles off', await coach.getByRole('button', { name: 'Loop off' }).isVisible())
const approve = coach.getByRole('button', { name: 'Approve for clients' })
ok('approve needs the checks', await approve.isDisabled())
for (const l of ['The movement and its range', 'The equipment and set-up', 'The on-screen cue']) await coach.getByLabel(new RegExp(l)).check()
await approve.click()
await coach.waitForURL((u) => !u.pathname.endsWith(asset))
ok('approved and moved to the next waiting animation', (await q1('select status from public.motion_assets where id = $1', [asset])).status === 'approved' && (await q1('select count(*)::int n from public.motion_reviews')).n === 1)
// Reject needs a reason.
const rejectBtn = coach.getByRole('button', { name: 'Reject' })
ok('reject needs a note', await rejectBtn.isDisabled())
const nextAsset = coach.url().split('/').pop()
await coach.fill('#note', 'Invented test note: grip is schematic.')
await rejectBtn.click()
await coach.waitForURL((u) => !u.pathname.endsWith(nextAsset))
ok('rejection recorded with its note', (await q1('select status, review_note from public.motion_assets where id = $1', [nextAsset])).review_note === 'Invented test note: grip is schematic.')

// 5. Client: plays inside the logger without touching the workout.
await client.goto(`${B}/c/${ws}/train`, { waitUntil: 'networkidle' })
const plays = client.getByRole('button', { name: /^Play demonstration/ })
ok('only the approved movement has a demonstration', (await plays.count()) === 1 && (await plays.first().getAttribute('aria-label')).includes('3/4 Sit-Up'))
const kg = client.getByLabel(/Bench press set 1 kg/)
await kg.fill('42.5')
await plays.first().click()
await ready(client)
const pauseBtn = client.getByRole('button', { name: 'Pause', exact: true })
await pauseBtn.focus(); await client.keyboard.press('Enter')
await client.getByRole('button', { name: 'Play', exact: true }).waitFor()
ok('keyboard pauses', (await client.getByRole('button', { name: 'Play', exact: true }).getAttribute('aria-pressed')) === 'false')
await client.keyboard.press('Enter')
await client.getByRole('button', { name: 'Pause', exact: true }).waitFor()
ok('keyboard plays again', (await client.getByRole('button', { name: 'Pause', exact: true }).getAttribute('aria-pressed')) === 'true')
await client.getByRole('button', { name: 'Full screen' }).click()
await client.getByRole('button', { name: 'Exit full screen' }).waitFor()
await shot(client, 'm4-client-fullscreen.png')
await client.getByRole('button', { name: 'Exit full screen' }).click()
await client.getByRole('button', { name: 'Close' }).click()
ok('typed sets survive the player', (await kg.inputValue()) === '42.5')
ok('the draft is still kept on the phone', (await client.evaluate((k) => localStorage.getItem(k), `cm-workout-draft:${ws}:${(await q1("select id from public.programme_sessions where version_id = $1", [vid])).id}`) ?? '').includes('42.5'))
ok('approved frame plays for the client', (await client.request.get(`${B}/motion-frame/${ws}/${asset}`)).status() === 200)
ok('another workspace id gets nothing', (await client.request.get(`${B}/motion-frame/${crypto.randomUUID()}/${asset}`)).status() === 404)
ok('main pages still refuse framing', /frame-ancestors 'none'/.test((await client.request.get(`${B}/c/${ws}/train`)).headers()['content-security-policy'] ?? ''))

// 6. Phone with reduced motion: nothing moves until asked, and half speed.
const phone = await as('avery', { ...devices['iPhone 13'], reducedMotion: 'reduce' })
await phone.goto(`${B}/c/${ws}/train`, { waitUntil: 'networkidle' })
await phone.locator('.wk-go').click(); await phone.locator('.aw-row').first().waitFor()
await phone.locator('#aw-list').click(); await phone.locator('.aw-ex button', { hasText: '3/4 Sit-Up' }).click()
await phone.getByRole('button', { name: 'Watch demo' }).click()
await ready(phone)
ok('reduced motion: does not start by itself', await phone.getByRole('button', { name: 'Play', exact: true }).isVisible())
ok('reduced motion: slow motion on', (await phone.getByRole('button', { name: 'Slow motion' }).getAttribute('aria-pressed')) === 'true')
await phone.getByRole('button', { name: 'Play', exact: true }).click()
await phone.waitForTimeout(800)
await shot(phone, 'm5-client-phone.png')

// 7. The coach sees it on the exercise page and can hide it from clients.
await coach.goto(`${B}/coach/${ws}/exercises/${sit.id}`, { waitUntil: 'networkidle' })
await coach.getByRole('button', { name: /^Play demonstration/ }).click()
await ready(coach)
await shot(coach, 'm6-coach-exercise.png')
await coach.getByRole('button', { name: 'Hide from my clients' }).click()
await coach.getByRole('button', { name: 'Show to my clients' }).waitFor()
await client.reload({ waitUntil: 'networkidle' })
ok('hidden: no demonstration for the client', (await client.getByRole('button', { name: /^Play demonstration/ }).count()) === 0)
ok('hidden: frame refused for the client', (await client.request.get(`${B}/motion-frame/${ws}/${asset}`)).status() === 404)
ok('hidden: coach can still preview', (await coach.request.get(`${B}/motion-frame/${ws}/${asset}`)).status() === 200)
await coach.getByRole('button', { name: 'Show to my clients' }).click()
await coach.getByRole('button', { name: 'Hide from my clients' }).waitFor()

// 8. Library: 1,534 exercises load past the 1,000-row page, with the animation filter.
await coach.goto(`${B}/coach/${ws}/exercises`, { waitUntil: 'networkidle' })
const all = Number(await coach.getByRole('button', { name: /^All \d+$/ }).locator('.count').innerText())
ok('library shows every exercise', all === (await q1('select count(*)::int n from public.exercises where workspace_id is null')).n, String(all))
await coach.fill('#ex-q', '3/4 Sit')
ok('animated exercise sits in the plain list, with no badge', await coach.locator('.exlist li', { hasText: '3/4 Sit-Up' }).isVisible() && !(await coach.locator('.exlist .pill', { hasText: 'Animation' }).count()))
ok('no Demonstration filter', (await coach.locator('#ex-v').count()) === 0)
const mopts = await coach.locator('#ex-m option').allInnerTexts()
ok('biceps and triceps replace arms', mopts.includes('Biceps') && mopts.includes('Triceps') && !mopts.includes('Arms'))

// 9. The programme builder offers approved animated exercises by plain name, and not unapproved catalogue ones.
await coach.goto(`${B}/coach/${ws}/programmes/new`, { waitUntil: 'networkidle' })
await coach.getByRole('button', { name: 'Add session' }).click(); await coach.locator('#e-0-0').click(); await coach.locator('dialog[open] input').fill('3/4 sit')
await coach.locator('dialog[open] [role=option]').first().waitFor()
const opts = await coach.locator('dialog[open] [role=option]').allInnerTexts()
ok('builder offers the approved animated exercise by its plain name', opts.some((t) => t.startsWith('3/4 Sit-Up')) && !opts.some((t) => /animation/i.test(t)))
ok('builder leaves out unapproved catalogue exercises', !opts.some((t) => t.startsWith('Ab Wheel Plank')))

// 10. The workout still saves as before.
await client.goto(`${B}/c/${ws}/train`, { waitUntil: 'networkidle' })
await client.getByRole('button', { name: 'Save workout' }).click()
await client.getByText('Workout saved. Nice work.').waitFor()
ok('workout saved with the same exercise ids', (await q1('select count(distinct exercise_id)::int n from public.set_logs s join public.workout_logs w on w.id = s.workout_id where w.client_id = $1', [avery])).n === 3)

ok('no request left the site', external.length === 0, external.slice(0, 3).join(' '))
ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close(); await db.end()
console.log(results.join('\n'))
const failed = results.filter((r) => r.startsWith('FAIL')).length
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
