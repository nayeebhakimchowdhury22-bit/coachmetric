// The client portal on phones (below 768px): Today, the Daily log editors, the workout screen, Check-in and Progress,
// at 320 to 440px, on a short screen, in light and dark, with other brand colours, large text and no connection.
// Run after reset.sh. AXE_PATH is optional; SHOTS=<dir> saves screenshots. Everything here is emulated Chromium.
import { chromium } from 'playwright'
import { finishWorkout, logRow, logSet, openRow, rowText, setRow, tickSet, startCheckin, openPart } from './phone.mjs'
import { seedMobile } from './seed-mobile.mjs'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const AXE = process.env.AXE_PATH ?? new URL('../../../node_modules/axe-core/axe.min.js', import.meta.url).pathname
const B = 'http://localhost:3000', SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => { const r = `${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`; results.push(r); console.log(r) } // printed as it goes, so a stop shows where
const { client: avery, sessions, sets: SETS } = await seedMobile(db, ws)
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
const today = (await one('select app.local_today($1)::text d', [ws])).d
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const stored = async (key, date = today) => { const r = await one('select value::float v, version from public.metric_observations where client_id = $1 and metric_key = $2 and local_date = $3', [avery, key, date]); return r ?? null }

const browser = await chromium.launch()
const open = async (who = 'avery', { width = 390, height = 844, scheme = 'dark' } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, isMobile: true, hasTouch: true, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1, bypassCSP: true })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(m.text())) errors.push(`console: ${m.text()}`) })
  return p
}
const go = (p, path = '') => p.goto(`${B}/c/${ws}${path}`, { waitUntil: 'networkidle' })
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }) }
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
const axe = async (p) => {
  await p.addScriptTag({ path: AXE })
  return p.evaluate(async () => {
    const out = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })
    return out.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`)
  })
}
// Every visible control is at least 44 by 44, counting a wrapping label. Links inside a sentence are exempt (WCAG 2.5.8).
const small = (p) => p.evaluate(() => {
  const out = []
  const root = document.querySelector('dialog[open]') ?? document.body
  for (const e of root.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary')) {
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || e.closest('.sr, .skiplink, nextjs-portal')) continue
    const box = (e.matches('input[type=radio], input[type=checkbox]') ? e.closest('label') ?? e : e).getBoundingClientRect()
    if (!box.width || box.bottom < 0) continue
    const inText = e.matches('a, button') && e.closest('p, li') && getComputedStyle(e).display === 'inline'
    if (!inText && (box.height < 43.5 || box.width < 43.5)) out.push(`${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}${e.id ? '#' + e.id : ''} "${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 24)}" ${Math.round(box.width)}x${Math.round(box.height)}`)
  }
  return [...new Set(out)]
})
// True once it shows (pages keep rendering for a moment after a tap).
const seen = (loc) => loc.first().waitFor({ timeout: 8000 }).then(() => true, () => false)
const dialog = (p) => p.locator('dialog.csheet[open]')

// ---- 1. Today ----
const p = await open('avery', { height: 700 })
await go(p)
const inView = async (loc) => { const b = await loc.boundingBox(), nav = await p.locator('nav.nav, .nav').first().boundingBox(); return !!b && b.y >= 0 && b.y + b.height <= nav.y + 1 }
ok('390x700: the workout, its button, the log count and two rows show without scrolling',
  await inView(p.locator('.wk .wk-t')) && await inView(p.locator('.wk-go')) && await inView(p.locator('.dcicount')) && await inView(p.locator('.dlog-row').nth(0)) && await inView(p.locator('.dlog-row').nth(1)),
  JSON.stringify(await p.locator('.dlog-row').nth(1).boundingBox()))
ok('the card names the next session and its real size', (await p.locator('.wk-t').innerText()) === 'Conditioning and mobility' && /7 exercises.*19 sets/.test(await p.locator('.wk-m').innerText()), (await p.locator('.wk').innerText()).replace(/\s+/g, ' '))
ok('one h1, "Today"', (await p.locator('main h1').count()) === 1 && (await p.locator('main h1').innerText()) === 'Today')
ok('nothing is logged yet: 0 of 5', (await p.locator('.dcicount').innerText()) === '0 of 5')
await shot(p, 'today-short')
await p.setViewportSize({ width: 390, height: 844 })

// ---- 2. One tap from an empty Steps row to a ready editor; cancel, invalid, save, edit, clear ----
await p.locator('#dl-steps').tap(); await dialog(p).waitFor()
ok('one tap on an empty Steps row opens its editor with the cursor in it', await p.evaluate(() => document.activeElement?.id) === 'm-steps' && /Tue|Mon|Wed|Thu|Fri|Sat|Sun/.test(await dialog(p).innerText()))
ok('the Steps editor shows the numeric keypad and the target', (await p.locator('#m-steps').getAttribute('inputmode')) === 'numeric' && /Target 8,000/.test(await dialog(p).innerText()), (await dialog(p).innerText()).replace(/\s+/g, ' '))
await shot(p, 'steps-editor')
ok('the editor has no small targets', !(await small(p)).length, (await small(p)).join('; '))
ok('the editor passes axe', !(await axe(p)).length, (await axe(p)).join('; '))
await p.fill('#m-steps', '1234'); await p.keyboard.press('Escape'); await dialog(p).waitFor({ state: 'detached' })
ok('closing saves nothing and returns to the row', (await stored('steps')) === null && await p.evaluate(() => document.activeElement?.id) === 'dl-steps')
await openRow(p, 'steps'); await dialog(p).getByRole('button', { name: 'Save' }).click()
ok('saving an empty box says what is needed', await dialog(p).getByRole('alert').getByText('Enter a value first.').isVisible() && (await stored('steps')) === null)
await p.fill('#m-steps', '9999999'); await dialog(p).getByRole('button', { name: 'Save' }).click()
ok('an impossible number is refused beside the box and kept', await dialog(p).getByRole('alert').isVisible() && (await p.inputValue('#m-steps')) === '9999999' && (await stored('steps')) === null, await dialog(p).getByRole('alert').innerText())
await p.fill('#m-steps', '7500'); await dialog(p).getByRole('button', { name: 'Save' }).dblclick(); await dialog(p).waitFor({ state: 'detached' })
ok('saved once, the row and the count follow', (await stored('steps'))?.v === 7500 && (await stored('steps')).version === 1 && (await rowText(p, 'steps')).includes('7,500') && (await p.locator('.dcicount').innerText()) === '1 of 5', JSON.stringify(await stored('steps')))
await logRow(p, 'steps', 8200)
ok('editing updates the same record', (await stored('steps'))?.v === 8200 && (await stored('steps')).version === 2 && (await p.locator('.dcicount').innerText()) === '1 of 5')
await openRow(p, 'sleep_hours')
await p.fill('#m-sleep_hours', '7'); await p.fill('#m-sleep_hours-min', '30'); await dialog(p).getByRole('button', { name: 'Save' }).click(); await dialog(p).waitFor({ state: 'detached' })
ok('sleep is entered as hours and minutes and stored in the same unit as before', (await stored('sleep_hours'))?.v === 7.5 && /7 ?h 30/.test(await rowText(p, 'sleep_hours')), await rowText(p, 'sleep_hours'))
await openRow(p, 'energy')
ok('a rating is labelled options with no choice made', (await dialog(p).getByRole('radio').count()) === 5 && (await dialog(p).locator('input:checked').count()) === 0)
await p.keyboard.press('Escape'); await logRow(p, 'energy', 4)
await openRow(p, 'energy'); await dialog(p).getByRole('button', { name: 'Clear entry' }).click(); await dialog(p).waitFor({ state: 'detached' })
ok('an entry can be cleared, and the count goes down', ((await stored('energy'))?.v ?? null) === null && (await p.locator('.dcicount').innerText()) === '2 of 5')

// ---- 3. Log all: a partial save keeps what is there and skips what is empty ----
await p.locator('#dl-all').tap(); await dialog(p).waitFor()
ok('Log all shows every measurement with what is saved', (await p.inputValue('#m-steps')) === '8200' && (await dialog(p).locator('.mfield').count()) === 5)
ok('Log all has no small targets', !(await small(p)).length, (await small(p)).join('; '))
await dialog(p).locator('input[name=m-hunger][value="2"]').check({ force: true })
await dialog(p).getByRole('button', { name: 'Save' }).click(); await dialog(p).waitFor({ state: 'detached' })
ok('a partial save stores only what was entered', (await stored('hunger'))?.v === 2 && (await stored('energy'))?.v == null && (await stored('weight')) === null && (await stored('steps')).version === 2 && (await p.locator('.dcicount').innerText()) === '3 of 5')

// ---- 4. A device reading waits for a decision ----
ok('the WHOOP weight asks to be reviewed and does not count', /Review WHOOP/.test(await rowText(p, 'weight')))
await p.locator('#dl-weight').tap(); await dialog(p).waitFor()
ok('review shows the value, where it came from and what confirming does', /80\.6 kg/.test(await dialog(p).innerText()) && /demo connection/.test(await dialog(p).innerText()) && /doesn.t count as logged/.test(await dialog(p).innerText()))
await shot(p, 'device-review')
await p.keyboard.press('Escape'); await dialog(p).waitFor({ state: 'detached' })
ok('cancelling leaves it unconfirmed', (await stored('weight')) === null && /Review WHOOP/.test(await rowText(p, 'weight')))
await p.locator('#dl-weight').tap(); await dialog(p).getByRole('button', { name: 'Add to my log' }).click(); await dialog(p).waitFor({ state: 'detached' })
const w = await one("select value::float v, source, source_provider from public.metric_observations where client_id = $1 and metric_key = 'weight' and local_date = $2", [avery, today])
ok('confirming saves it once with its source', w?.v === 80.6 && w.source === 'wearable' && w.source_provider === 'whoop' && (await p.locator('.dcicount').innerText()) === '4 of 5', JSON.stringify(w))
await p.reload({ waitUntil: 'networkidle' })
ok('a reload shows the same day', (await p.locator('.dcicount').innerText()) === '4 of 5' && /80\.6/.test(await rowText(p, 'weight')))

// ---- 5. History and back; an earlier day leaves today alone ----
await openRow(p, 'steps'); await dialog(p).getByRole('link', { name: 'View history' }).click(); await p.waitForURL(/progress\/steps/); await p.waitForLoadState('networkidle')
ok('history opens on that measurement', await seen(p.locator('.mchart-plot')) && await seen(p.getByRole('link', { name: 'Daily log' })))
await p.getByRole('link', { name: 'Daily log' }).click(); await p.waitForURL(new RegExp(`/c/${ws}(\\?|#|$)`)); await p.waitForLoadState('networkidle')
ok('and leads back to the Daily log', await seen(p.locator('#dl-steps')))
await p.locator('#date-open').tap(); await dialog(p).waitFor()
ok('the date sheet offers the last 30 days and has no small targets', (await dialog(p).locator('a.dcal-d').count()) >= 30 && !(await small(p)).length, (await small(p)).join('; '))
await shot(p, 'date-sheet')
await dialog(p).getByRole('link', { name: 'Previous day' }).click(); await p.waitForURL(/date=/); await p.waitForLoadState('networkidle')
const y = addDays(today, -1), before = await stored('steps')
await logRow(p, 'steps', 4321)
ok('saving on an earlier day changes that day only', (await stored('steps', y))?.v === 4321 && JSON.stringify(await stored('steps')) === JSON.stringify(before))
ok('an earlier day has no workout card', !(await p.locator('.wk').count()))
await p.locator('#date-open').tap(); await dialog(p).getByRole('link', { name: 'Back to today' }).click(); await p.waitForURL((u) => !u.search.includes('date=')); await p.waitForLoadState('networkidle')
ok('back to today', (await rowText(p, 'steps')).includes('8,200'))

// ---- 6. No connection and a failed save ----
await p.context().setOffline(true)
await logRow(p, 'steps', 8300, true)
await dialog(p).getByRole('button', { name: 'Try again' }).waitFor()
ok('offline: the sheet stays open, keeps the number and says so', (await p.inputValue('#m-steps')) === '8300' && await dialog(p).getByRole('alert').isVisible(), await dialog(p).getByRole('alert').innerText())
await shot(p, 'offline')
await p.keyboard.press('Escape')
ok('offline: the row says it is not sent and the saved value is untouched', /Not sent yet/.test(await rowText(p, 'steps')) && (await stored('steps')).v === 8200, await rowText(p, 'steps'))
await p.context().setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online')))
for (let i = 0; i < 40 && (await stored('steps')).v !== 8300; i++) await p.waitForTimeout(150)
ok('back online: it is sent once', (await stored('steps')).v === 8300 && (await stored('steps')).version === before.version + 1, JSON.stringify(await stored('steps')))
await p.route('**/*', (r) => r.request().method() === 'POST' ? r.abort() : r.continue())
await logRow(p, 'hunger', 3, true); await dialog(p).getByRole('alert').waitFor()
ok('a failed request is explained and nothing is claimed as saved', (await stored('hunger')).v === 2)
await p.unroute('**/*'); await dialog(p).getByRole('button', { name: 'Try again' }).click(); await dialog(p).waitFor({ state: 'detached' })
ok('Try again saves it', (await stored('hunger')).v === 3)

// ---- 7. The workout: start, log, rest timer, edit, swap, leave, resume, finish ----
await go(p); await p.locator('.wk-go').tap(); await p.waitForURL(/train\?session=/); await p.locator('.aw-row').first().waitFor(); await p.waitForLoadState('networkidle')
ok('Start workout opens the workout on its own, one exercise at a time', p.url().endsWith(sessions[2].id) && (await p.locator('#aw-h').innerText()) === 'Kettlebell deadlift' && !(await p.locator('.logger, .progcard, .libentry').first().isVisible()) && !(await p.locator('.topbar').isVisible()))
ok('the position and set count are real', new RegExp(`Exercise 1 of 7`, 'i').test(await p.locator('.aw-n').innerText()) && (await p.locator('.aw-pos').innerText()).includes(`0 of ${SETS} sets`))
const demoless = await p.getByRole('button', { name: 'Watch demo' }).count()
ok('no demo control when the exercise has no demonstration', demoless === 0)
ok('the first set has the planned weight, and no reps are made up', (await setRow(p, 1).locator('input').first().inputValue()) === '16' && (await setRow(p, 1).locator('input').last().inputValue()) === '')
await shot(p, 'workout')
ok('the workout has no small targets', !(await small(p)).length, (await small(p)).join('; '))
ok('the workout passes axe', !(await axe(p)).length, (await axe(p)).join('; '))
await tickSet(p, 1)
ok('ticking without reps asks for them and logs nothing', await p.locator('#aw-need').isVisible() && (await p.locator('.aw-row.did').count()) === 0)
await logSet(p, 1, { reps: 12 })
ok('a logged set is ticked and starts the rest timer', (await setRow(p, 1).locator('.aw-tick').getAttribute('aria-pressed')) === 'true' && /^1:1\d$/.test(await p.getByRole('timer').innerText()), await p.getByRole('timer').innerText())
const t0 = await p.getByRole('timer').innerText(); await p.getByRole('button', { name: '+15 s' }).tap()
const secs = (t) => { const [m, s] = t.split(':').map(Number); return m * 60 + s }
ok('+15 s adds time', secs(await p.getByRole('timer').innerText()) - secs(t0) >= 13)
await shot(p, 'workout-rest')
ok('the rest state passes axe', !(await axe(p)).length, (await axe(p)).join('; '))
await setRow(p, 1).locator('input').last().fill('11')
ok('a logged set can be edited and stays logged', (await setRow(p, 1).locator('.aw-tick').getAttribute('aria-pressed')) === 'true' && (await setRow(p, 1).locator('input').last().inputValue()) === '11')
await p.reload({ waitUntil: 'networkidle' }); await p.locator('.aw-row.did').first().waitFor()
ok('a reload keeps the set and the rest timer', (await setRow(p, 1).locator('input').last().inputValue()) === '11' && await p.getByRole('timer').isVisible())
await p.getByRole('button', { name: /^Skip/ }).tap()
ok('Skip clears the timer', !(await p.getByRole('timer').count()))
await logSet(p, 2, { reps: 10 }); await setRow(p, 2).locator('.aw-tick').tap()
ok('a set can be un-ticked', (await p.locator('.aw-row.did').count()) === 1 && (await p.locator('.aw-log').innerText()) === 'Log set 2')
await tickSet(p, 2)
await p.getByRole('button', { name: /^Warm-up/ }).tap(); await p.getByRole('button', { name: /set 1 is a warm-up/ }).tap()
await p.locator('.aw-next').first().tap()
ok('Up next moves on and moves the focus', (await p.locator('#aw-h').innerText()) === 'DB row' && await p.waitForFunction(() => document.activeElement?.id === 'aw-h', null, { timeout: 3000 }).then(() => true, () => false))
ok('coach notes show', (await p.locator('.aw-coach').innerText()).includes('Keep your hips level.'))
await p.getByRole('button', { name: 'Technique' }).tap(); await p.locator('.aw-swap select').selectOption({ index: 1 })
ok('the coach’s alternative can be chosen', (await p.locator('#aw-h').innerText()) === 'Seated cable row')
await logSet(p, 1, { kg: 30, reps: 10 })
await p.locator('.aw-x').first().tap(); await p.waitForURL(/\/train$/); await p.waitForLoadState('networkidle')
ok('leaving returns to Train, which shows it in progress', await seen(p.locator('.aw-sess').getByText('In progress')))
await go(p)
ok('Today offers to resume with the sets really logged', (await p.locator('.wk-go').innerText()) === 'Resume workout' && (await p.locator('.wk-m').innerText()).endsWith(`In progress · 3 of ${SETS} sets logged`), await p.locator('.wk-m').innerText())
await shot(p, 'today-resume')
await p.locator('.wk-go').tap(); await p.locator('.aw-row.did').first().waitFor({ timeout: 10000 })
await p.locator('#aw-list').tap(); await dialog(p).waitFor()
ok('the exercise list has progress for each and no small targets', (await dialog(p).locator('.aw-ex li').first().innerText()).includes('2 of 3') && !(await small(p)).length, (await small(p)).join('; '))
await p.keyboard.press('Escape')
await p.context().setOffline(true); await finishWorkout(p); await p.getByText('No connection').first().waitFor()
ok('finishing offline keeps the workout and says so', (await one('select count(*)::int n from public.workout_logs where client_id = $1 and local_date = $2', [avery, today])).n === 0)
await p.context().setOffline(false)
await dialog(p).getByRole('button', { name: 'Save workout' }).click(); await p.getByText('Workout saved. 3 sets across 2 exercises, sent to your coach.').waitFor()
const log = (await db.query('select e.name, s.set_number n, s.kg::float kg, s.reps, s.warmup, s.substitute_for is not null sub from public.set_logs s join public.workout_logs w on w.id = s.workout_id join public.exercises e on e.id = s.exercise_id where w.client_id = $1 and w.local_date = $2 order by e.name, s.set_number', [avery, today])).rows
ok('one workout is stored with exactly the sets that were done', log.length === 3 && log[0].reps === 11 && log[0].kg === 16 && log[0].warmup && log[1].reps === 10 && log[2].sub && log[2].kg === 30, JSON.stringify(log))
await shot(p, 'workout-done')
ok('the finished screen passes axe', !(await axe(p)).length, (await axe(p)).join('; '))
await p.getByRole('link', { name: 'Back to Today' }).tap(); await p.waitForURL(new RegExp(`/c/${ws}$`)); await p.waitForLoadState('networkidle')
ok('Today shows it done, with its summary', /Done today · 3 of 19 sets/.test(await p.locator('.wk-m').innerText()) && (await p.locator('.wk-go').innerText()) === 'View summary', (await p.locator('.wk').innerText()).replace(/\s+/g, ' '))
await p.locator('.wk-go').tap(); await p.waitForURL(/summary=/); await p.waitForLoadState('networkidle')
ok('View summary opens that workout', (await p.locator('.wlist details[open]').innerText()).includes('Seated cable row'))

// ---- 8. Weekly check-in, feedback, Progress ----
await go(p, '/checkin')
ok('Check-in leads with one button and the questions closed', await p.getByRole('button', { name: 'Start check-in' }).isVisible() && !(await p.getByRole('button', { name: 'Send to my coach' }).isVisible()))
await shot(p, 'checkin')
await startCheckin(p)
ok('the questions have no small targets', !(await small(p)).length, (await small(p)).join('; '))
for (const f of await p.locator('.cklead form fieldset').all()) await f.locator('label').first().click()
await p.getByRole('button', { name: 'Send to my coach' }).click(); await p.getByText(/check-in is with your coach|check-in (for .+ )?is done/).first().waitFor()
const ck = await one('select id from public.weekly_checkins where client_id = $1 order by week_start desc limit 1', [avery])
ok('the check-in is sent', !!ck)
const coach = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await coach.addCookies([{ name: 'sb-127-auth-token', value: cookies.coach, domain: 'localhost', path: '/' }])
const q = await coach.newPage(); await q.goto(`${B}/coach/${ws}/review/${ck.id}`, { waitUntil: 'networkidle' })
await openPart(q, 'Saved replies'); await q.locator('form.composer .group input[type=checkbox]').first().check(); await q.getByText(/Draft saved at/).waitFor()
await q.getByRole('button', { name: 'Send to client' }).click(); await q.waitForURL((u) => !u.pathname.endsWith(ck.id)); await coach.close()
await go(p, '/checkin')
ok('the coach’s feedback is open and can be acknowledged', await p.locator('.wkfold.open').first().isVisible() && await p.getByRole('button', { name: 'Got it' }).isVisible())
await shot(p, 'checkin-feedback')
await p.getByRole('button', { name: 'Got it' }).click()
for (let i = 0; i < 40 && !(await one('select acknowledged_at a from public.checkin_reviews where checkin_id = $1', [ck.id])).a; i++) await p.waitForTimeout(150)
ok('Got it is recorded', !!(await one('select acknowledged_at a from public.checkin_reviews where checkin_id = $1', [ck.id])).a)
await go(p, '/checkin'); await p.locator('.taskrow', { hasText: 'Daily log' }).click(); await dialog(p).waitFor()
ok('Daily log on Check-in opens the same editor', (await dialog(p).innerText()).includes('Daily log'))
await p.keyboard.press('Escape'); await go(p, '/progress')
ok('Progress leads with one measurement and lists the rest', await p.locator('.plead .mchart-plot').isVisible() && (await p.locator('.prows a').count()) >= 4)
await shot(p, 'progress')

// ---- 9. Widths, themes, brand colours: no sideways scroll, no small targets, axe ----
const PAGES = ['', `?date=${y}`, '/train', `/train?session=${sessions[0].id}`, '/checkin', '/progress', '/progress/steps', '/nutrition', '/photos', '/settings', '/alerts', '/board', '/devices', '/help']
const live = (await db.query('select 1 from information_schema.columns where table_schema = $1 and table_name = $2 and column_name = $3', ['public', 'workspaces', 'brand_color'])).rowCount
const sweep = async (label, opts, pages, { targets = false, check = false } = {}) => {
  const v = await open('avery', opts), bad = []
  for (const path of pages) {
    const res = await go(v, path); if (res.status() === 404) continue
    if (!(await fits(v))) bad.push(`${path || '/'} scrolls sideways`)
    if (targets) bad.push(...(await small(v)).map((s) => `${path || '/'} small: ${s}`))
    if (check) bad.push(...(await axe(v)).map((s) => `${path || '/'} axe ${s}`))
  }
  ok(label, !bad.length, bad.slice(0, 12).join('; ')); await v.context().close()
}
const CORE = PAGES.slice(0, 7)
await Promise.all([
  ...[320, 375, 430, 440].map((width) => sweep(`${width}px: every client page fits`, { width, height: 760 }, PAGES)),
  sweep('landscape phone (740x360) fits', { width: 740, height: 360 }, CORE),
])
await sweep('390px dark: fits, 44px targets on the redesigned pages, axe', { width: 390 }, CORE, { targets: true, check: true })
await sweep('390px light: fits, axe', { width: 390, scheme: 'light' }, CORE, { check: true })
ok('brand colours are stored per workspace', live === 1)
for (const [name, colour, dark] of [['pink', '#db2777', null], ['near black', '#111827', null], ['yellow', '#facc15', '#fde047']]) {
  await db.query('update public.workspaces set brand_color = $2, dark_accent = $3, brand_revision = brand_revision + 1 where id = $1', [ws, colour, dark])
  for (const scheme of ['dark', 'light']) await sweep(`${name} brand, ${scheme}: contrast and layout hold`, { scheme }, ['', `/train?session=${sessions[0].id}`, '/checkin', '/progress'], { check: true })
  if (name === 'pink') { const v = await open(); await go(v); await shot(v, 'today-pink'); await v.context().close() }
}
await db.query("update public.workspaces set brand_color = '#047857', dark_accent = null where id = $1", [ws])

// ---- 10. Long names, large text, no measurements ----
{
  // The longest name allowed is 40 characters. Published programmes are frozen, so the names are changed underneath for this check only.
  const c = await db.connect()
  await c.query('begin'); await c.query('set local session_replication_role = replica')
  await c.query("update public.programme_sessions set name = 'Day 1: Posterior chain, balance and core' where id = $1", [sessions[0].id])
  await c.query("update public.programme_sessions set name = 'Day 2: Supercalifragilisticexpialidocio' where id = $1", [sessions[1].id])
  await c.query('commit'); c.release()
}
await sweep('320px: long session names fit', { width: 320, height: 700 }, ['', '/train', `/train?session=${sessions[0].id}`, `/train?session=${sessions[1].id}`])
{
  const v = await open('avery', { width: 375 }), bad = []
  for (const path of ['', `/train?session=${sessions[0].id}`, '/checkin', '/progress']) {
    await go(v, path)
    // Text 30% larger, as Android's font size setting does it: every font size and line height grows, the screen doesn't.
    await v.evaluate(() => { const all = [...document.querySelectorAll('body *')].map((e) => { const c = getComputedStyle(e); return [e, parseFloat(c.fontSize), parseFloat(c.lineHeight)] }); for (const [e, f, l] of all) { e.style.fontSize = `${f * 1.3}px`; if (l) e.style.lineHeight = `${l * 1.3}px` } })
    if (!(await fits(v))) bad.push(`${path || '/'} scrolls sideways`)
    if (!path) await shot(v, 'today-large-text')
  }
  ok('375px with text 30% larger fits', !bad.length, bad.join('; ')); await v.context().close()
}
{
  await db.query('insert into public.client_metric_settings (workspace_id, client_id, metric_key, enabled) select $1, $2, key, false from public.metric_definitions on conflict (workspace_id, client_id, metric_key) do update set enabled = false', [ws, avery]).catch(async () => {
    for (const k of ['steps', 'sleep_hours', 'energy', 'hunger', 'weight']) await db.query('insert into public.client_metric_settings (workspace_id, client_id, metric_key, enabled) values ($1, $2, $3, false) on conflict (workspace_id, client_id, metric_key) do update set enabled = false', [ws, avery, k])
  })
  await go(p)
  ok('with every measurement off, Today says so and links to Settings', await p.getByText('All measurements are switched off.').isVisible() && await p.getByRole('link', { name: 'Choose what to track' }).isVisible() && !(await p.locator('#dl-all').count()))
  await shot(p, 'no-metrics')
  const b = await open('blake'); await go(b)
  ok('a client with no programme is told so plainly, with no button, and can still log', /plan is on its way/.test(await b.locator('.wk').innerText()) && !(await b.locator('.wk-go').count()) && await b.locator('#dl-steps').isVisible())
}
ok('no page errors', !errors.length, [...new Set(errors)].slice(0, 4).join(' | '))

console.log(results.some((r) => r.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close(); await db.end()
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
