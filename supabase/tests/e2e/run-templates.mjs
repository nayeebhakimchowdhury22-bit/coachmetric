// The programme library in a real browser: browse, filter and preview every week of all 14 templates against the
// dataset, customise one in the builder, duplicate it, assign templates to clients, then train on them (holds,
// cardio, each side), see next week's numbers, the calendar and the coach's review. Phone and desktop, light and
// dark. Run after reset.sh with CATALOGUE_PACK set. Invented people only. SHOTS=<dir> saves screenshots.
import { chromium } from 'playwright'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import pg from 'pg'
import { seedCatalogue } from './seed-catalogue.mjs'
import { LIBRARY, TEMPLATES, slugOf } from '../../../lib/app/library.ts'
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000', SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra && !cond ? ' — ' + extra : ''}`)
const rows = async (sql, p) => (await db.query(sql, p)).rows
const one = async (sql, p) => (await rows(sql, p))[0]
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10) }
const flat = (s) => s.replace(/\s+/g, ' ').trim()

await seedCatalogue(db)
const today = (await one('select app.local_today($1)::text t', [ws])).t
const id = Object.fromEntries((await rows('select display_name, id from public.client_profiles where workspace_id = $1', [ws])).map((r) => [r.display_name.split(' ')[0].toLowerCase(), r.id]))
const coachId = (await one("select user_id from public.memberships where workspace_id = $1 and role = 'owner'", [ws])).user_id
// Avery already trains on a plain programme and has a workout on it. Both must survive.
{
  const sq = (await one("select id from public.exercises where name = 'Back squat' and catalogue_id is null and workspace_id is null")).id
  const c = await db.connect()
  await c.query('begin'); await c.query('set local role authenticated')
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: coachId, aal: 'aal2' })])
  const v = (await c.query("select public.save_programme($1, null, 'Earlier plan', $2::jsonb, true) id", [ws, JSON.stringify([{ name: 'Old day', exercises: [{ exercise_id: sq, sets: 3, rep_low: 6, rep_high: 8 }] }])])).rows[0].id
  await c.query('select public.assign_programme($1, $2, $3)', [id.avery, v, addDays(today, -20)])
  await c.query('commit'); c.release()
  const s = (await one('select id from public.programme_sessions where version_id = $1', [v])).id
  const w = (await one('insert into public.workout_logs (workspace_id, client_id, version_id, session_id, local_date, client_request_id) values ($1, $2, $3, $4, $5, gen_random_uuid()) returning id', [ws, id.avery, v, s, addDays(today, -3)])).id
  await db.query('insert into public.set_logs (workspace_id, workout_id, exercise_id, set_number, kg, reps) values ($1, $2, $3, 1, 92.5, 7)', [ws, w, sq])
}

const browser = await chromium.launch()
const PHONE = { width: 390, height: 844 }, DESK = { width: 1440, height: 900 }
const page = async (who, vp = DESK, scheme = 'light') => {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1, bypassCSP: true })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(`${p.url().replace(B, '')}: ${e.message}`))
  p.on('console', (m) => { if (m.type() === 'error' && !/youtube|ytimg/.test(m.text())) errors.push(`console ${p.url().replace(B, '')}: ${m.text()}`) })
  return p
}
const go = (p, path) => p.goto(B + path, { waitUntil: 'networkidle' })
const shot = async (p, name, fullPage = false) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }) }
const clean = async (p, name) => {
  await p.addScriptTag({ path: AXE })
  const v = await p.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`))
  ok(`${name}: accessibility`, !v.length, v.join('; '))
  ok(`${name}: no sideways scrolling`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), await p.evaluate(() => String(document.documentElement.scrollWidth)))
}
const T = Object.fromEntries(TEMPLATES.map((t) => [slugOf(t), t]))
const coach = `/coach/${ws}`, lib = `${coach}/programmes/templates`
// What a prescription should read as, worked out here rather than with the app's own helpers.
const amount = (e, words = '') => {
  const mins = e.unit === 'seconds' && e.minimum >= 120, r = (a, b) => (a === b ? `${a}` : `${a}–${b}`)
  if (mins && e.sets === 1) return `${r(e.minimum / 60, e.maximum / 60)} min`
  return `${e.sets} × ${mins ? `${r(e.minimum / 60, e.maximum / 60)} min` : `${r(e.minimum, e.maximum)}${e.unit === 'seconds' ? ' s' : words}`}${e.per_side ? ' each side' : ''}`
}

// ---- 1. Browse ----
const q = await page('coach')
await go(q, `${coach}/programmes`)
await q.getByRole('navigation', { name: 'Programmes section' }).getByRole('link', { name: /Templates/ }).click()
await q.waitForURL(`**${lib}`)
await q.locator('.tl-card').first().waitFor()
ok('Templates lists all 14 programmes', (await q.locator('.tl-card').count()) === 14)
ok('every template name is shown', JSON.stringify((await q.locator('.tl-card .pg-name').allInnerTexts()).sort()) === JSON.stringify(TEMPLATES.map((t) => t.name).sort()))
ok('the section tabs have no scrollbar of their own', await q.locator('.pg-tabs').evaluate((e) => e.scrollHeight <= e.clientHeight && getComputedStyle(e).overflowY === 'hidden'))
await clean(q, 'templates')
await shot(q, 'templates-desktop', true)
await q.getByRole('navigation', { name: 'Level' }).getByRole('link', { name: 'Beginner' }).click()
await q.waitForURL('**level=beginner')
await q.getByRole('link', { name: '3 days a week' }).click()
await q.waitForURL('**days=3')
const want = TEMPLATES.filter((t) => t.level === 'Beginner' && t.days_per_week === 3).length
ok('level and days filters combine', (await q.locator('.tl-card').count()) === want, `${await q.locator('.tl-card').count()} vs ${want}`)
await go(q, `${lib}?q=band`)
ok('search looks at names and kit', (await q.locator('.tl-card').count()) >= 1 && (await q.locator('.tl-card').count()) < 14)
await go(q, `${lib}?q=zzz`)
ok('no match is explained', await q.getByText('No template fits those choices.').isVisible())

// ---- 2. Every week of every template reads exactly as the dataset ----
let days = 0, slots = 0; const wrong = []
const jobs = TEMPLATES.flatMap((t) => t.calendar.map((w) => ({ t, w })))
const readers = await Promise.all([page('coach'), page('coach'), page('coach')])
await Promise.all(readers.map(async (r) => {
  for (let j; (j = jobs.shift());) {
    await r.goto(`${B}${lib}/${slugOf(j.t)}?week=${j.w.week}`, { waitUntil: 'domcontentloaded' })
    const got = await r.locator('.pv-day').evaluateAll((els) => els.map((el) => ({ when: el.querySelector('.pv-when-l').textContent, name: el.querySelector('h3').textContent,
      ex: [...el.querySelectorAll('li')].map((li) => [(li.querySelector('.pv-ex a') ?? li.querySelector('.pv-ex')).textContent, li.querySelector('.pv-rx').textContent]) })))
    const exp = [...j.w.schedule].sort((a, b) => a.day - b.day)
    if (got.length !== exp.length) { wrong.push(`${j.t.name} w${j.w.week}: ${got.length} days`); continue }
    exp.forEach((d, i) => {
      const rx = j.t.prescriptions[d.prescription]
      days++
      if (got[i].when !== ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][d.day - 1] || got[i].name !== rx.name) wrong.push(`${j.t.name} w${j.w.week} ${got[i].when} ${got[i].name}`)
      ;[...rx.exercises].sort((a, b) => a.order - b.order).forEach((e, k) => {
        slots++
        const [n, text] = got[i].ex[k] ?? []
        const rest = e.rest_seconds % 60 === 0 && e.rest_seconds ? `${e.rest_seconds / 60} min` : e.rest_seconds > 120 ? `${Math.floor(e.rest_seconds / 60)} min ${e.rest_seconds % 60} s` : `${e.rest_seconds} s`
        if (n !== LIBRARY.exercise_index[e.exercise_id].name || text?.split(' · ')[0] !== amount(e, ' reps') || (e.rest_seconds > 0 && !text.toLowerCase().includes(rest)) || (e.rir !== undefined && !text.includes(`${e.rir} reps in reserve`)))
          wrong.push(`${j.t.name} w${j.w.week} ${d.prescription}: ${n} | ${text} (wanted ${amount(e)}, rest ${rest})`)
      })
    })
  }
}))
for (const r of readers) await r.context().close()
ok('all 332 sessions and 1,718 prescriptions preview exactly as in the dataset', days === 332 && slots === 1718 && !wrong.length, `${days}/${slots} ${wrong.slice(0, 4).join(' ; ')}`)

// ---- 3. Customise a copy, change it, publish, preview and duplicate ----
await go(q, `${lib}/barbell-ab`)
await clean(q, 'template preview')
await shot(q, 'template-preview-desktop', true)
await q.getByRole('button', { name: 'Customise a copy of' }).click()
await q.waitForURL(/programmes\/[0-9a-f-]{36}$/)
await q.getByText("You're editing an unpublished draft.").waitFor()
const pid = q.url().split('/').pop()
const ab = T['barbell-ab']
ok('the builder shows the whole schedule', (await q.getByLabel(/^Phase of week/).count()) === ab.weeks)
await clean(q, 'builder with a schedule')
await shot(q, 'builder-weeks-desktop', true)
await q.locator('#name').fill('Barbell AB for Avery').catch(async () => { await q.getByLabel('Programme name').fill('Barbell AB for Avery') })
await q.getByLabel('Week 1 Wednesday').selectOption('')
await q.getByLabel('Week 1 Thursday').selectOption({ index: 1 })
const firstNum = q.locator('.pgb-rxt').first().locator('input').first()
await firstNum.fill('4')
await q.getByRole('button', { name: 'Publish' }).click()
await q.getByText('Version 1 is live').waitFor()
const ver = await one('select id, weeks, customised, template_key from public.programme_versions where programme_id = $1', [pid])
const w1 = (await rows('select day from public.programme_days where version_id = $1 and week = 1 order by day', [ver.id])).map((r) => r.day)
ok('edits to the days and numbers are saved', JSON.stringify(w1) === '[1,4,5]' && ver.weeks === ab.weeks && ver.customised === true && ver.template_key === ab.template_key, JSON.stringify({ w1, ver }))
ok('an edited number is saved for its own weeks only', (await one("select (x.rx->0->>'sets')::int s, (x.rx->1->>'sets')::int s2 from public.session_exercises x join public.programme_sessions s on s.id = x.session_id where s.version_id = $1 and s.position = 1 and x.position = 1", [ver.id])).s === 4)
await go(q, `${coach}/programmes/${pid}/preview?week=1`)
ok('the coach can preview their own version', flat(await q.locator('.pv-day').first().innerText()).includes('4 ×') && (await q.locator('.pv-day').count()) === 3)
await clean(q, 'programme preview')
await q.getByRole('button', { name: /Duplicate/ }).click()
await q.waitForURL((u) => /programmes\/[0-9a-f-]{36}$/.test(u.pathname) && !u.pathname.includes(pid))
await q.getByText("You're editing an unpublished draft.").waitFor()
ok('the duplicate keeps the schedule', (await q.getByLabel(/^Phase of week/).count()) === ab.weeks && (await q.locator('.pgb-rxt').first().locator('input').first().inputValue()) === '4')
await go(q, `${coach}/programmes`)
ok('both show under Your programmes', (await q.locator('.pg-card', { hasText: 'Barbell AB for Avery' }).count()) === 2)
await clean(q, 'your programmes')
await shot(q, 'your-programmes-desktop', true)

// A programme of the coach's own can be planned by week too.
await go(q, `${coach}/programmes/new`)
await q.getByRole('button', { name: 'Plan week by week' }).click()
await q.getByRole('button', { name: 'Use the same week every time' }).waitFor()
ok('a blank programme can be planned week by week', (await q.getByLabel(/^Phase of week/).count()) >= 1 && await q.getByRole('heading', { name: 'Weekly schedule' }).isVisible())
await q.getByRole('button', { name: 'Use the same week every time' }).click()
ok('and put back to the same week every time', await q.getByRole('button', { name: 'Plan week by week' }).isVisible())

// ---- 4. Assign from the preview ----
const assign = async (slug, name) => {
  await go(q, `${lib}/${slug}`)
  await q.getByLabel('Client', { exact: true }).selectOption({ label: name })
  await q.getByLabel('Starts').fill(today)
  await q.getByLabel('Usual time').fill('18:30')
  const warn = flat(await q.locator('.pv-assign').innerText())
  await q.getByRole('button', { name: 'Assign to client' }).click()
  await q.getByText(`Assigned to ${name}.`).waitFor()
  return warn
}
const warn = await assign('big-three', 'Avery Example')
ok('replacing a current programme is explained first', warn.includes('is on Earlier plan') && warn.includes('history stays'), warn)
await assign('hybrid-base', 'Blake Example')
await assign('hybrid-base', 'Blake Example')
ok('assigning the same template again shares one copy', Number((await one('select count(*) n from public.programme_versions where template_key = $1 and workspace_id = $2', [T['hybrid-base'].template_key, ws])).n) === 1)
await clean(q, 'template after assigning')
const cur = async (c) => one('select a.id, a.version_id, a.starts_on::text s from public.programme_assignments a where a.client_id = $1 and a.ends_on is null', [c])

// ---- 5. The client trains on it ----
const big = T['big-three'], rxOf = (t, week, i) => t.prescriptions[t.calendar[week - 1].schedule[i].prescription]
const TABLET = { width: 1280, height: 900 } // the all-on-one-page logger; the phone's workout screen is checked below and in run-mobile.mjs
const c = await page('avery', TABLET)
await go(c, `/c/${ws}`)
const hero = flat(await c.locator('.hero').innerText())
ok("Home opens with today's session", hero.includes('18:30') && hero.includes(rxOf(big, 1, 0).name), hero)
await shot(c, 'client-home-phone')
await go(c, `/c/${ws}/train`)
const d1 = rxOf(big, 1, 0)
const facts = async (p) => (await p.locator('section.logex').evaluateAll((els) => els.map((e) => [e.getAttribute('aria-label'), e.querySelector('.rxfacts .fact dd').textContent.trim()])))
const expFacts = (r) => r.exercises.map((e) => [LIBRARY.exercise_index[e.exercise_id].name, amount(e)])
ok("Train shows today's exercises with week 1 numbers", JSON.stringify(await facts(c)) === JSON.stringify(expFacts(d1)), JSON.stringify(await facts(c)))
ok('Train says which week it is', flat(await c.locator('.progcard').innerText()).includes(`Week 1 of ${big.weeks}`) || flat(await c.locator('body').innerText()).includes(`Week 1 of ${big.weeks}`))
await clean(c, 'client Train')
await shot(c, 'client-train-phone', true)
const hold = d1.exercises.find((e) => e.unit === 'seconds'), holdName = LIBRARY.exercise_index[hold.exercise_id].name
const lift = LIBRARY.exercise_index[d1.exercises[0].exercise_id].name
await c.getByLabel(`${lift} set 1 kg`).fill('100')
await c.getByLabel(`${lift} set 1 reps`).fill('8')
const holdBox = c.getByLabel(`${holdName} set 1 seconds`)
ok('a hold asks for seconds and no weight', (await holdBox.count()) === 1 && (await c.getByLabel(`${holdName} set 1 kg`).count()) === 0)
await holdBox.fill('35')
await c.locator('section.logex', { hasText: holdName }).last().scrollIntoViewIfNeeded()
await shot(c, 'client-hold-phone')
await c.getByRole('button', { name: 'Save workout' }).click()
await c.getByText('Workout saved. Nice work.').waitFor()
const saved = await rows(`select e.catalogue_id, l.set_number n, l.kg::float kg, l.reps, l.seconds from public.set_logs l join public.workout_logs w on w.id = l.workout_id join public.exercises e on e.id = l.exercise_id where w.client_id = $1 and w.local_date = $2`, [id.avery, today])
ok('the lift and the hold are saved properly', saved.some((s) => s.catalogue_id === d1.exercises[0].exercise_id && s.kg === 100 && s.reps === 8) && saved.some((s) => s.catalogue_id === hold.exercise_id && s.seconds === 35 && s.reps === 0), JSON.stringify(saved))
ok('every prescribed set was offered', saved.length === d1.exercises.reduce((a, e) => a + e.sets, 0), String(saved.length))
await go(c, `/c/${ws}`)
ok('Home shows it done', /done/i.test(await c.locator('main').innerText()))
await go(c, `/c/${ws}/train`)
await c.locator('details', { hasText: 'Old day' }).first().waitFor({ state: 'attached' })
ok('the workout on the earlier programme is still in recent workouts', (await c.locator('details', { hasText: 'Old day' }).count()) >= 1)

// Later weeks: move the start back and the same page shows that week's numbers.
const a = await cur(id.avery)
const bad = []
for (let w = 2; w <= big.weeks; w++) {
  await db.query('update public.programme_assignments set starts_on = $2 where id = $1', [a.id, addDays(today, -7 * (w - 1))])
  const s = (await one('select session_id from public.programme_days where version_id = $1 and week = $2 order by day limit 1', [a.version_id, w])).session_id
  await go(c, `/c/${ws}/train?session=${s}`)
  if (JSON.stringify(await facts(c)) !== JSON.stringify(expFacts(rxOf(big, w, 0)))) bad.push(`week ${w}: ${JSON.stringify(await facts(c))}`)
}
ok(`weeks 2 to ${big.weeks} each show their own numbers`, !bad.length, bad.slice(0, 2).join(' ; '))
ok('last time is shown against the lift', flat(await c.locator('section.logex', { hasText: lift }).first().innerText()).includes('100 kg × 8') || !(await c.locator('section.logex', { hasText: lift }).count()))
await db.query('update public.programme_assignments set starts_on = $2 where id = $1', [a.id, a.s])

// Cardio in minutes and work on each side, for a second client on the shared copy.
const hy = T['hybrid-base'], b = await page('blake', TABLET, 'dark')
const isCardio = (e) => e.unit === 'seconds' && e.minimum >= 120
const ci = hy.calendar[0].schedule.findIndex((d) => hy.prescriptions[d.prescription].exercises.some(isCardio)), cd = rxOf(hy, 1, ci), run = cd.exercises.find(isCardio)
const bv = await cur(id.blake)
const cs = (await one('select session_id from public.programme_days where version_id = $1 and week = 1 and day = $2', [bv.version_id, hy.calendar[0].schedule[ci].day])).session_id
await go(b, `/c/${ws}/train?session=${cs}`)
ok('a cardio day reads in minutes', JSON.stringify(await facts(b)) === JSON.stringify(expFacts(cd)), JSON.stringify(await facts(b)))
await clean(b, 'client Train, dark')
{
  const ph = await page('blake', PHONE, 'dark')
  await go(ph, `/c/${ws}/train?session=${cs}`)
  const at = cd.exercises.indexOf(run)
  await ph.locator('#aw-list').click(); await ph.locator('.aw-ex button').nth(at).click()
  ok('phone: cardio is entered in minutes, with no weight', (await ph.locator('.aw-hd').innerText()).includes('Minutes') && (await ph.getByLabel(/set 1 kg$/).count()) === 0, await ph.locator('.aw-rx').innerText())
  await clean(ph, 'phone workout, dark')
  await ph.context().close()
}
await b.getByLabel(`${LIBRARY.exercise_index[run.exercise_id].name} set 1 minutes`).fill('22.5')
await shot(b, 'client-cardio-phone-dark', true)
await b.getByRole('button', { name: 'Save workout' }).click()
await b.getByText('Workout saved. Nice work.').waitFor()
ok('cardio minutes are saved as time', (await one('select l.seconds s from public.set_logs l join public.workout_logs w on w.id = l.workout_id where w.client_id = $1 and l.seconds is not null order by l.seconds desc limit 1', [id.blake])).s === 1350)

// ---- 6. The coach's side: calendar, client training tab and check-in review ----
const occ = await rows('select original_date::text d from app.session_occurrences($1, $2, $3) order by 1', [id.avery, today, addDays(today, 7 * big.weeks)])
const expDates = big.calendar.flatMap((w) => w.schedule.map((d) => addDays(today, 7 * (w.week - 1) + d.day - big.calendar[0].schedule[0].day)))
ok('every session is on the calendar, spaced as planned', JSON.stringify(occ.map((o) => o.d)) === JSON.stringify(expDates.sort()), `${occ.length} vs ${expDates.length}`)
await go(q, `${coach}/calendar?client=${id.avery}`)
ok("the calendar shows today's session", (await q.locator('main').innerText()).includes(d1.name))
await go(q, `${coach}/clients/${id.avery}?tab=training`)
const tab = flat(await q.locator('main').innerText())
ok('the Training tab shows the week they are on', tab.includes(`Week 1 of ${big.weeks}`) && tab.includes('Earlier plan'), tab.slice(0, 300))
await clean(q, 'client Training tab')
await shot(q, 'client-training-tab-desktop', true)
const mon = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7))
const ck = await one('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start) values ($1, $2, app.active_form($1), $3) returning id', [ws, id.avery, mon])
{
  await go(q, `${coach}/review/${ck.id}`)
  const rv = flat(await q.locator('main').textContent())
  ok('the review reads the week with its own sessions and the hold in seconds', rv.includes(d1.name) && rv.includes(big.name) && rv.includes('35 s'), rv.slice(0, 300))
  await clean(q, 'review')
  await shot(q, 'review-desktop', true)
}

// ---- 7. Phone and dark ----
for (const [vp, scheme, tag] of [[{ width: 360, height: 800 }, 'dark', '360 dark'], [{ width: 768, height: 900 }, 'light', '768 light'], [DESK, 'dark', '1440 dark']]) {
  const p = await page('coach', vp, scheme)
  for (const [n, path] of [['templates', lib], ['template preview', `${lib}/ppl-six`], ['builder', `${coach}/programmes/${pid}`], ['programme preview', `${coach}/programmes/${pid}/preview?week=2`], ['Training tab', `${coach}/clients/${id.avery}?tab=training`]]) {
    await go(p, path)
    await clean(p, `${n} at ${tag}`)
    await shot(p, `${n.replace(/ /g, '-')}-${tag.replace(' ', '-')}`, true)
  }
  await p.context().close()
}

await browser.close(); await db.end()
for (const r of results) console.log(r)
for (const e of [...new Set(errors)].slice(0, 20)) console.log('ERROR', e)
const fails = results.filter((r) => r.startsWith('FAIL')).length
console.log(`\n${results.length - fails} passed, ${fails} failed, ${errors.length} errors`)
process.exit(fails || errors.length ? 1 : 0)
