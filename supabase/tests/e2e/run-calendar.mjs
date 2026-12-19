// CM21 calendar in a real browser. Run after reset.sh. Invented people and values only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const shots = '/mnt/project-files/coachmetric/redesign'
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10) }
const isoDow = (iso) => (new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7 + 1
const short = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 150)) } }

const today = (await db.query('select app.local_today($1)::text t', [ws])).rows[0].t
const avery = (await db.query("select id from public.client_profiles where display_name = 'Avery Example'")).rows[0].id
const nextMon = addDays(today, 8 - isoDow(today))
// A two-session programme, assigned a month ago.
const p = (await db.query("insert into public.programmes (workspace_id, name) values ($1, 'Upper lower') returning id", [ws])).rows[0].id
const v = (await db.query('insert into public.programme_versions (workspace_id, programme_id, version) values ($1, $2, 1) returning id', [ws, p])).rows[0].id
const S = {}
for (const [pos, name] of [[1, 'Upper A'], [2, 'Lower A']]) S[name] = (await db.query('insert into public.programme_sessions (workspace_id, version_id, position, name) values ($1, $2, $3, $4) returning id', [ws, v, pos, name])).rows[0].id
await db.query('update public.programme_versions set published_at = now() where id = $1', [v])
await db.query('insert into public.programme_assignments (workspace_id, client_id, version_id, starts_on) values ($1, $2, $3, $4)', [ws, avery, v, addDays(today, -30)])

const browser = await chromium.launch()
const page = async (who, viewport, scale = 1) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const pg_ = await ctx.newPage(); pg_.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); return pg_
}

// 1. Coach plans Avery's week: Upper A on Mondays at 07:00, Lower A today's weekday at 08:00.
const q = await page('coach', { width: 1280, height: 900 }, 2)
await q.goto(`${B}/coach/${ws}/clients/${avery}?tab=training`, { waitUntil: 'networkidle' })
const planCard = q.locator('#plan')
const row2 = planCard.getByRole('group', { name: 'Planned session 2' })
await row2.getByLabel('Day').selectOption(String(isoDow(today)))
await row2.getByLabel('Time').fill('08:00')
await planCard.getByRole('button', { name: 'Save plan' }).click()
await planCard.getByText('Plan saved.').waitFor()
const rules = (await db.query("select ps.name, r.weekday, to_char(r.local_time, 'HH24:MI') t from public.session_rules r join public.programme_sessions ps on ps.id = r.session_id where r.client_id = $1 order by ps.name", [avery])).rows
ok('weekly plan saved', JSON.stringify(rules) === JSON.stringify([{ name: 'Lower A', weekday: isoDow(today), t: '08:00' }, { name: 'Upper A', weekday: 1, t: '07:00' }]), JSON.stringify(rules))
await q.reload({ waitUntil: 'networkidle' })
ok('client page shows the plan', (await planCard.innerText()).includes(`Upper A Monday 07:00 · Lower A ${DAYS[isoDow(today) - 1]} 08:00`), (await planCard.locator('p.small').first().innerText()))
await planCard.scrollIntoViewIfNeeded(); await q.screenshot({ path: `${shots}/28-coach-weekly-plan.png` })

// 2. Avery logs today's Lower A; the calendar shows it done. Next week shows sessions and check-ins.
await db.query('insert into public.workout_logs (workspace_id, client_id, version_id, session_id, local_date, client_request_id) values ($1, $2, $3, $4, $5, gen_random_uuid())', [ws, avery, v, S['Lower A'], today])
await q.goto(`${B}/coach/${ws}/calendar`, { waitUntil: 'networkidle' })
const todayCol = q.locator('.calday.today')
const tt = await todayCol.innerText()
ok('today: Lower A at 08:00, done', tt.includes('08:00') && tt.includes('Lower A') && tt.includes('Avery Example') && tt.includes('Done'), tt.replace(/\s+/g, ' '))
await q.getByRole('link', { name: 'Next week' }).click()
await q.waitForURL(/d=/)
const mon = q.getByRole('region', { name: new Date(nextMon + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) })
const mt = await mon.innerText()
ok('next Monday: Upper A 07:00 and both check-ins due', mt.includes('07:00') && mt.includes('Upper A') && (mt.match(/Check-in for week of/g) ?? []).length === 2 && mt.includes('Blake Example'), mt.replace(/\s+/g, ' '))
await q.screenshot({ path: `${shots}/29-coach-calendar-week.png` })

// 3. Move only next Monday's Upper A to Tuesday 19:00, with a preview first.
await mon.getByRole('link', { name: /^Move Upper A for Avery Example/ }).click()
await q.getByRole('heading', { name: 'Move a session' }).waitFor()
await q.fill('#mv-date', addDays(nextMon, 1))
await q.fill('#mv-time', '19:00')
await q.getByRole('button', { name: 'Preview' }).click()
await q.getByRole('heading', { name: 'What will change' }).waitFor()
const pv = await q.locator('table').innerText()
ok('preview shows was and will be', pv.includes(`${short(nextMon)} 07:00`) && pv.includes(`${short(addDays(nextMon, 1))} 19:00`), pv.replace(/\s+/g, ' '))
ok('preview writes nothing', (await db.query('select count(*)::int n from public.session_moves')).rows[0].n === 0)
await q.screenshot({ path: `${shots}/30-coach-move-preview.png` })
await q.getByRole('button', { name: 'Confirm move' }).click()
await q.getByText('Session moved.').waitFor()
await q.getByRole('link', { name: 'Back to the calendar' }).last().click()
await q.waitForURL(/calendar\?/)
const tue = await q.locator('.calday').nth(1).innerText()
ok('Tuesday shows the moved session', tue.includes('19:00') && tue.includes('Upper A') && tue.includes(`Moved from ${short(nextMon)}`), tue.replace(/\s+/g, ' '))
ok('Monday no longer has it', !(await mon.innerText()).includes('Upper A'))

// 4. Move this and later Lower A sessions one day on, to 10:00.
const lowerDay = addDays(today, 7)
const lower = q.getByRole('region', { name: new Date(lowerDay + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) })
await lower.getByRole('link', { name: /^Move Lower A/ }).click()
await q.fill('#mv-date', addDays(lowerDay, 1))
await q.fill('#mv-time', '10:00')
await q.getByText('This and later sessions').click()
await q.getByRole('button', { name: 'Preview' }).click()
await q.getByRole('heading', { name: 'What will change' }).waitFor()
ok('future preview lists eight sessions', (await q.locator('tbody tr').count()) === 8)
await q.getByRole('button', { name: 'Confirm move' }).click()
await q.getByText('Moved this and later sessions.').waitFor()
const lr = (await db.query("select weekday, to_char(local_time, 'HH24:MI') t, valid_from::text f, valid_to::text e from public.session_rules where client_id = $1 and session_id = $2 order by valid_from", [avery, S['Lower A']])).rows
ok('pattern shifts from that date only', lr.length === 2 && lr[0].e === addDays(lowerDay, -1) && lr[1].weekday === isoDow(addDays(lowerDay, 1)) && lr[1].t === '10:00' && lr[1].f === addDays(lowerDay, 1), JSON.stringify(lr))

// 5. Filters: Avery's sessions only; month view.
await q.goto(`${B}/coach/${ws}/calendar?d=${nextMon}`, { waitUntil: 'networkidle' })
await q.getByText('Filters').click()
await q.selectOption('#cal-client', avery)
await q.getByRole('checkbox', { name: 'Check-ins' }).uncheck()
await q.getByRole('button', { name: 'Apply' }).click()
await q.waitForURL(/client=/)
const ft = await q.locator('.calweek').innerText()
ok('filters keep only Avery and sessions', !ft.includes('Check-in for') && !ft.includes('Blake') && ft.includes('Upper A'))
await q.getByRole('link', { name: 'Month' }).click()
await q.waitForURL(/view=month/)
ok('month view keeps the filters', q.url().includes('client=') && q.url().includes('show=session') && (await q.locator('.calcell').count()) === 42)
await q.goto(`${B}/coach/${ws}/calendar?view=month&d=${nextMon}`, { waitUntil: 'networkidle' })
const cell = q.locator('.calcell', { has: q.getByRole('link', { name: new RegExp(`^${new Date(nextMon + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}`) }) })
ok('month cell sums the day', (await cell.innerText()).includes('2 check-ins'), (await cell.innerText()).replace(/\s+/g, ' '))
await q.screenshot({ path: `${shots}/31-coach-calendar-month.png` })

// 6. Phone: week becomes an agenda, month becomes a list; no sideways scroll.
const ph = await page('coach', { width: 390, height: 844 }, 2)
await ph.goto(`${B}/coach/${ws}/calendar?d=${nextMon}`, { waitUntil: 'networkidle' })
ok('phone week hides empty days and fits', await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && [...document.querySelectorAll('.calday.empty:not(.today)')].every((e) => getComputedStyle(e).display === 'none')))
await ph.screenshot({ path: `${shots}/32-phone-calendar-agenda.png` })
await ph.goto(`${B}/coach/${ws}/calendar?view=month&d=${nextMon}`, { waitUntil: 'networkidle' })
ok('phone month shows the agenda list', await ph.locator('.calagenda').isVisible() && !(await ph.locator('.calmonth').isVisible()))

// 7. Avery sees this week's plan on Train; another coach sees nothing.
const c = await page('avery', { width: 390, height: 844 }, 2)
await c.goto(`${B}/c/${ws}/train`, { waitUntil: 'networkidle' })
const wk = await c.locator('section', { has: c.getByRole('heading', { name: 'This week' }) }).innerText()
ok('client Train shows this week with today done', wk.includes('Lower A') && wk.includes('08:00') && wk.includes('Done'), wk.replace(/\s+/g, ' '))
const o = await page('other', { width: 1280, height: 900 })
const r = await o.goto(`${B}/coach/${ws}/calendar`, { waitUntil: 'networkidle' })
ok('other workspace gets not found', r.status() === 404)

await browser.close(); await db.end()
console.log(results.join('\n')); console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
process.exit(results.some((x) => x.startsWith('FAIL')) || errors.length ? 1 : 0)
