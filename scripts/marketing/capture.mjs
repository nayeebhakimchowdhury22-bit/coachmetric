// LOCAL ONLY. Takes the marketing screenshots from the running app, as the invented coach (Jordan Hale) and
// client (Uma Patel), by using the app: Uma fills in and sends her check-in, Jordan reviews and replies, Uma
// reads it. Nothing is drawn or edited; a crop is only ever a part of a real screen.
//
//   E2E_JWT_SECRET=... node scripts/marketing/capture.mjs      (see scripts/marketing/README.md for the set-up)
//
// Writes full-size originals and a provenance log to $OUT (default /tmp/marketing-originals, never the repository),
// web versions to public/photos/site/, and image sizes and callout positions to components/marketing/shots.json.
// Stops with an error, saving nothing for that screen, if a page isn't the one expected.
import { chromium } from 'playwright'
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import sharp from 'sharp'

const B = 'http://localhost:3000'
const OUT = process.env.OUT || '/tmp/marketing-originals', WEB = 'public/photos/site', META = 'components/marketing/shots.json'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
if (!cookies.uma) throw new Error('Run scripts/marketing/prepare.mjs first')
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e', max: 1 })
const id = async (sql, p) => { const r = (await db.query(sql, p)).rows[0]; if (!r) throw new Error(`Nothing found: ${sql}`); return r.id }
const uma = await id("select id from public.client_profiles where display_name = 'Uma Patel'")
const prog = await id("select id from public.programmes where workspace_id = $1 and name like 'Upper lower%'", [ws])
const row = await id("select e.id from public.exercises e where e.name = 'Barbell Bench Press' and e.catalogue_id is not null and exists (select 1 from public.motion_assets a where a.catalogue_id = e.catalogue_id and a.status = 'approved')")
  .catch(() => id("select e.id from public.exercises e join public.motion_assets a on a.catalogue_id = e.catalogue_id where e.name ilike '%row%' order by e.name limit 1"))
const C = `/coach/${ws}`, U = `/c/${ws}`
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(WEB, { recursive: true })

const revision = execSync('git log -1 --format=%h -- app components lib supabase/migrations ":!app/page.tsx" ":!components/marketing"').toString().trim()
// Asked for in the screenshot list but not shown on the site: originals only, so nothing unused is published.
const NOT_SHOWN = ['client-daily-log', 'client-training-programme', 'client-messages', 'client-progress-photos', 'coach-exercise-library']
const meta = {}, log = [], encoding = []
const browser = await chromium.launch({ args: ['--lang=en-GB'], env: { ...process.env, LANG: 'en_GB.UTF-8', LANGUAGE: 'en_GB' } })
async function person(who, viewport, phone) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: phone ? 3 : 2, colorScheme: 'light', locale: 'en-GB', timezoneId: 'Europe/London', isMobile: phone, hasTouch: phone })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.setDefaultTimeout(12000)
  p.on('pageerror', (e) => { throw e })
  return p
}
async function open(p, url, landmark) {
  const r = await p.goto(B + url, { waitUntil: 'networkidle' })
  if (!r || r.status() !== 200) throw new Error(`${url} answered ${r?.status()}`)
  await p.getByText(landmark).filter({ visible: true }).first().waitFor({ timeout: 8000 })
}
// Saves one screen. `marks` are the parts the website points at, found in the page and kept as percentages.
async function shoot(p, name, { el, pad = 0, marks = {}, height, widths } = {}) {
  await p.evaluate(() => document.fonts.ready)
  await p.addStyleTag({ content: '*{caret-color:transparent!important}' })
  await p.waitForTimeout(900) // charts draw themselves in
  const vp = p.viewportSize()
  let clip = { x: 0, y: 0, width: vp.width, height: height ?? vp.height }
  if (el) {
    await el.scrollIntoViewIfNeeded()
    const b = await el.boundingBox()
    clip = { x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: Math.min(b.height + pad * 2, height ?? Infinity, vp.height - b.y + pad) }
  }
  const found = {}
  for (const [k, loc] of Object.entries(marks)) {
    const b = await loc.first().boundingBox()
    if (!b) throw new Error(`${name}: can't find ${k}`)
    const x = Math.max(b.x, clip.x), y = Math.max(b.y, clip.y), r = Math.min(b.x + b.width, clip.x + clip.width), t = Math.min(b.y + b.height, clip.y + clip.height)
    if (r <= x || t <= y) throw new Error(`${name}: ${k} is outside the picture`)
    found[k] = [(x - clip.x) / clip.width, (y - clip.y) / clip.height, (r - x) / clip.width, (t - y) / clip.height].map((v) => +(v * 100).toFixed(2))
  }
  const png = path.join(OUT, `${name}.png`)
  await p.screenshot({ path: png, clip })
  const { width: w, height: h } = await sharp(png).metadata()
  const sizes = (widths ?? (vp.width < 500 ? [480, 800] : el ? [700, 1200] : [960, 1600, 2400])).filter((s) => s < w).concat(w <= 1300 && el ? [w] : [])
  const shown = !NOT_SHOWN.includes(name)
  if (shown) for (const s of sizes) encoding.push(sharp(png).resize(s).webp({ quality: 82, effort: 4, smartSubsample: true }).toFile(path.join(WEB, `${name}-${s}.webp`)))
  if (shown) meta[name] = { w, h, sizes, ...(Object.keys(found).length ? { marks: found } : {}) }
  log.push({ name, route: new URL(p.url()).pathname.replace(ws, '[ws]').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '[id]') + new URL(p.url()).search.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '[id]'), viewport: `${vp.width}x${vp.height}`, pixels: `${w}x${h}`, crop: el ? 'part of the screen' : 'whole screen', shown, revision, date: new Date().toISOString().slice(0, 10) })
  console.log('✓', name)
}

const phone = await person('uma', { width: 390, height: 844 }, true)
const coach = await person('coach', { width: 1280, height: 860 }, false)
const pocket = await person('coach', { width: 390, height: 844 }, true)

// ---------- Uma's morning ----------
await open(phone, U, 'Daily log'); await shoot(phone, 'client-dashboard')
await phone.locator('#dl-all').click(); await phone.locator('dialog.csheet[open]').waitFor(); await phone.waitForTimeout(400)
await shoot(phone, 'client-daily-log')
await phone.keyboard.press('Escape')
await open(phone, `${U}/train`, 'Sessions'); await shoot(phone, 'client-training-programme')

// ---------- She sends her weekly check-in ----------
await open(phone, `${U}/checkin`, 'Check-in')
await phone.getByRole('button', { name: 'Start check-in' }).click()
const form = phone.locator('form:has(button:text("Send to my coach"))')
const picks = [/plan|nutrition/i, '70–90%', /sessions/i, '4+', /energy/i, null, /sleep/i, 'Good', /win/i, 'Hit a PB', /challenge/i, 'Travel']
for (const f of await form.locator('fieldset').all()) {
  const q = await f.locator('legend').innerText()
  let done = false
  for (let i = 0; i < picks.length && !done; i += 2) {
    if (!picks[i].test(q) || !picks[i + 1]) continue
    const o = f.locator('label', { hasText: picks[i + 1] })
    if (await o.count()) { await o.first().click(); done = true }
  }
  if (!done) { const o = f.locator('label:has(input)'); await o.nth(Math.max(0, await o.count() - 2)).click() }
}
await phone.evaluate(() => scrollTo(0, 0)); await form.evaluate((f) => scrollTo(0, f.getBoundingClientRect().top + scrollY - 76))
await shoot(phone, 'client-checkin')
await form.getByRole('button', { name: 'Send to my coach' }).click()
await phone.getByText(/is with your coach|is done/).first().waitFor()

// ---------- Jordan's side ----------
await open(coach, C, 'Needs your attention')
await coach.getByRole('link', { name: /^Needs review/ }).click(); await coach.waitForURL(/attn=review/)
await coach.getByRole('button', { name: 'Check now' }).click()
await coach.getByText(/^Last checked/).waitFor({ timeout: 30000 })
await open(coach, `${C}?attn=review`, 'Needs your attention')
const flag = coach.locator('.aisig > li').filter({ hasText: 'Willow Brooks' })
await shoot(coach, 'coach-signals', { el: flag })
await coach.setViewportSize({ width: 1440, height: 940 })
await open(coach, C, 'Needs your attention')
await shoot(coach, 'coach-dashboard')
await coach.setViewportSize({ width: 1280, height: 860 })
await open(coach, C, 'Needs your attention')
await shoot(coach, 'coach-attention', { el: coach.locator('section, .card').filter({ has: coach.getByRole('heading', { name: 'Needs your attention' }) }).last(), height: 520 })

// The other pages with the sidebar folded (the app's own button), so the work itself shows larger.
await coach.getByRole('button', { name: 'Collapse sidebar' }).click()
await open(coach, `${C}/clients`, 'All clients')
await shoot(coach, 'coach-client-management', { marks: { views: coach.getByRole('link', { name: /^Awaiting feedback/ }).locator('xpath=ancestor::*[contains(., "Archived")][1]') } })
await open(coach, `${C}/clients/${uma}`, 'Weekly summary')
await coach.getByRole('button', { name: 'Summarise' }).click()
await coach.getByText('Written from your records by fixed rules').first().waitFor({ timeout: 20000 })
await open(coach, `${C}/clients/${uma}`, 'Written from your records by fixed rules')
const tabs = coach.getByRole('link', { name: 'Wearable analytics' }).locator('xpath=ancestor::nav[1]')
await shoot(coach, 'coach-client-profile', { marks: { tabs } })
await coach.setViewportSize({ width: 1280, height: 1200 })
await shoot(coach, 'coach-summary', { el: coach.getByRole('heading', { name: 'Weekly summary' }).first().locator('xpath=ancestor::section[contains(@class,"card") or contains(@class,"panel")][1]'), height: 440 })
await coach.setViewportSize({ width: 1280, height: 860 })
await open(coach, `${C}/clients/${uma}?tab=progress`, 'Body weight')
await shoot(coach, 'coach-progress-analytics', { marks: { trend: coach.getByRole('heading', { name: 'Body weight' }).locator('xpath=ancestor::section[1]') } })
await open(coach, `${C}/clients/${uma}?tab=training`, 'Workouts each week')
await shoot(coach, 'coach-workout-performance')
await shoot(coach, 'coach-weekly-plan', { el: coach.getByRole('heading', { name: 'Weekly plan' }).locator('xpath=ancestor::section[1]') })
await open(coach, `${C}/programmes/${prog}`, 'Programme name')
await shoot(coach, 'coach-programme-builder', { marks: { sets: coach.getByText('Starting load').first().locator('xpath=ancestor::*[contains(., "Tempo")][1]') } })
await open(coach, `${C}/exercises`, 'Muscle group'); await shoot(coach, 'coach-exercise-library')
await open(coach, `${C}/nutrition/${uma}`, 'Training day'); await shoot(coach, 'coach-nutrition')
await open(coach, `${C}/messages/${uma}`, 'split squats')
await coach.getByRole('textbox', { name: /Message/ }).fill('Yes, good swap. Three sets of ten each side, same rest.')
await coach.getByRole('button', { name: 'Send' }).click(); await coach.getByText('good swap').nth(1).waitFor().catch(() => null); await coach.waitForTimeout(800)
await shoot(coach, 'coach-messaging')
await open(coach, `${C}/clients/${uma}?tab=wearables`, 'Uma Patel')
await coach.getByText('Demo data.').evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 76)); await shoot(coach, 'connected-fitness')

// ---------- The review and the reply ----------
const checkin = await (async () => { const d = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e', max: 1 }); const r = await d.query('select id from public.weekly_checkins where client_id = $1 order by week_start desc limit 1', [uma]); await d.end(); return r.rows[0].id })()
await open(coach, `${C}/review/${checkin}`, 'What changed'); await shoot(coach, 'coach-checkin-review')
await shoot(coach, 'coach-what-changed', { el: coach.getByRole('heading', { name: 'What changed' }).locator('xpath=ancestor::section[1]') })
await coach.getByLabel('Great consistency this week. Keep it rolling.').check()
await coach.getByLabel('Add 2.5 kg to your main lifts if all sets felt solid.').check()
await coach.locator('.composer textarea').fill('Four sessions while travelling is a strong week, Uma. Keep the evenings as they are and we will build on it.')
await coach.locator('.composer').evaluate((e) => { for (const x of [e, ...e.querySelectorAll('*')]) x.scrollTop = 0 })
await coach.evaluate(() => scrollTo(0, 0)); await shoot(coach, 'coach-reply')
await coach.setViewportSize({ width: 1280, height: 1900 }); await shoot(coach, 'coach-composer', { el: coach.getByRole('heading', { name: 'Personal message' }).locator('xpath=ancestor::section[1]'), pad: 14 })
await coach.setViewportSize({ width: 1280, height: 860 })

// ---------- The same coach pages on a phone ----------
for (const [name, url, mark] of [['dashboard', C, 'Needs your attention'], ['client-management', `${C}/clients`, 'All clients'], ['checkin-review', `${C}/review/${checkin}`, 'What changed'],
  ['programme-builder', `${C}/programmes/${prog}`, 'Programme name'], ['progress-analytics', `${C}/clients/${uma}?tab=progress`, 'Body weight'], ['nutrition', `${C}/nutrition/${uma}`, 'Training day'],
  ['messaging', `${C}/messages/${uma}`, 'split squats'], ['workout-performance', `${C}/clients/${uma}?tab=training`, 'Workouts each week'], ['connected-fitness', `${C}/clients/${uma}?tab=wearables`, 'Uma Patel'], ['client-profile', `${C}/clients/${uma}`, 'Uma Patel']]) {
  await open(pocket, url, mark)
  // Client pages open with a long summary; go to the part the website talks about, as a coach would.
  const to = { 'progress-analytics': 'Body weight', 'workout-performance': 'Workouts each week', 'connected-fitness': 'Devices' }[name]
  if (to) await pocket.getByRole('heading', { name: to }).first().evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 76))
  await shoot(pocket, `pocket-${name}`)
}

// The parts the website zooms in on, at phone width. The window is made tall so the phone's bars don't cover them.
await pocket.setViewportSize({ width: 390, height: 1700 })
const panel = (name) => pocket.getByRole('heading', { name }).first().locator('xpath=ancestor::section[1]')
await open(pocket, C, 'Needs your attention'); await shoot(pocket, 'pocket-attention', { el: pocket.locator('section, .card').filter({ has: pocket.getByRole('heading', { name: 'Needs your attention' }) }).last(), height: 505 })
await open(pocket, `${C}?attn=review`, 'Needs your attention'); await shoot(pocket, 'pocket-signals', { el: pocket.locator('.aisig > li').filter({ hasText: 'Willow Brooks' }) })
await open(pocket, `${C}/review/${checkin}`, 'What changed'); await shoot(pocket, 'pocket-what-changed', { el: panel('What changed') })
await open(pocket, `${C}/clients/${uma}?tab=training`, 'Weekly plan'); await shoot(pocket, 'pocket-weekly-plan', { el: panel('Weekly plan'), height: 419 })

const nextBox = coach.locator('.nextpick'); if (await nextBox.isChecked()) await nextBox.uncheck()
await coach.getByRole('button', { name: 'Send to client' }).click()
await coach.waitForURL((u) => !u.pathname.includes('/review/'))

// ---------- Uma's evening ----------
await open(phone, `${U}/checkin`, 'From Jordan Hale'); await phone.getByText('From Jordan Hale').first().evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 150))
await shoot(phone, 'client-coach-feedback')
await open(phone, `${U}/train`, 'Sessions'); await phone.getByRole('button', { name: 'Start workout' }).or(phone.getByRole('link', { name: 'Start workout' })).first().click()
await phone.locator('.aw-row').first().waitFor(); const reps = phone.locator('.aw-row:not(.aw-hd)')
for (const [n, r] of [[0, 10], [1, 9]]) { await reps.nth(n).locator('input').last().fill(String(r)); await reps.nth(n).locator('.aw-tick').click() }
await phone.waitForTimeout(900); await phone.evaluate(() => scrollTo(0, 0)); await shoot(phone, 'client-workout-log')
await open(phone, `${U}/train/library/${row}`, 'Muscles'); await phone.getByRole('button', { name: /^Play demonstration/ }).first().click()
await phone.getByRole('button', { name: 'Pause', exact: true }).waitFor({ timeout: 15000 }); await phone.waitForTimeout(1500)
await shoot(phone, 'client-exercise-detail')
await open(phone, `${U}/train/library`, 'Muscle map'); await phone.getByRole('checkbox', { name: 'Quads' }).first().press('Space'); await phone.waitForTimeout(600); await phone.evaluate(() => scrollTo(0, 0))
await shoot(phone, 'client-muscle-map')
await open(phone, `${U}/progress/weight`, 'Body weight'); await shoot(phone, 'client-progress')
await open(phone, `${U}/nutrition`, 'Meals from your coach')
for (let i = 0; i < 2; i++) await phone.getByRole('button', { name: 'Yes', exact: true }).or(phone.locator('label', { hasText: /^Yes$/ })).nth(i).click()
await phone.evaluate(() => scrollTo(0, 0)); await shoot(phone, 'client-nutrition')
await open(phone, `${U}/messages`, 'good swap'); await phone.getByText('good swap').last().scrollIntoViewIfNeeded(); await shoot(phone, 'client-messages')
await open(phone, `${U}/photos`, 'Photos'); await shoot(phone, 'client-progress-photos')
await Promise.all(encoding)
await browser.close(); await db.end()
fs.writeFileSync(META, JSON.stringify(meta, null, 1) + '\n')
fs.writeFileSync(path.join(OUT, 'provenance.json'), JSON.stringify(log, null, 1))
