import { chromium } from 'playwright'
import fs from 'node:fs'
import { finishWorkout, logRow, rowText, logSet, startCheckin, openPart, openReply } from './phone.mjs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const browser = await chromium.launch()
const errors = []
const results = []
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`) }
async function persona(k) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[k], domain: 'localhost', path: '/' }])
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${k}: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${k} console: ${m.text()}`) })
  return { ctx, page }
}
const shot = (p, n) => p.screenshot({ path: `/tmp/e2e/${n}.png`, fullPage: true })

// ---- client Avery ----
const a = await persona('avery'); let p = a.page
await p.goto(B + '/home', { waitUntil: 'networkidle' }); await p.waitForURL(`**/c/${ws}`)
ok('client lands on their Today page', p.url().endsWith(`/c/${ws}`))
ok('weight is off by default', !(await p.locator('#dl-weight').count()))
await logRow(p, 'steps', 7500)
await logRow(p, 'energy', 4)
const today = (await db.query("select value from public.metric_observations o join public.client_profiles c on c.id=o.client_id where c.display_name='Avery Example' and metric_key in ('steps','energy') and local_date = app.local_today(o.workspace_id) order by metric_key")).rows.map((r) => +r.value)
ok('today steps and energy saved', JSON.stringify(today) === '[4,7500]', JSON.stringify(today))
await shot(p, '01-client-today')
// edit a previous day
const d2 = (await db.query('select (app.local_today($1) - 2)::text d', [ws])).rows[0].d
await p.goto(`${B}/c/${ws}?date=${d2}`, { waitUntil: 'networkidle' })
ok('previous day shows stored value', (await rowText(p, 'steps')).includes('8,800'), await rowText(p, 'steps'))
await logRow(p, 'steps', 9000)
const v = (await db.query("select value, version from public.metric_observations where local_date = $1 and metric_key='steps' and value=9000", [d2])).rows
ok('previous day edited, version bumped', v.length === 1 && v[0].version === 2)
// stale edit from a second tab -> conflict message, latest value loaded
const a2 = await persona('avery')
await a2.page.goto(`${B}/c/${ws}?date=${d2}`, { waitUntil: 'networkidle' })
await logRow(p, 'steps', 9100)
await logRow(a2.page, 'steps', 5000, true)
await a2.page.getByText('changed somewhere else').waitFor()
ok('second tab gets a conflict, the latest value and keeps what was typed', await a2.page.getByText('It now says 9,100').isVisible() && (await a2.page.inputValue('#m-steps')) === '5000')
await a2.ctx.close()
// settings: weight on
await p.goto(`${B}/c/${ws}/settings`, { waitUntil: 'networkidle' })
await p.getByRole('checkbox', { name: /Body weight/ }).check(); await p.getByText('Saved.').waitFor()
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
ok('weight appears after opting in', (await p.locator('#dl-weight').count()) === 1)
// weekly check-in
await p.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' })
await startCheckin(p)
for (const fs of await p.locator('.cklead form fieldset').all()) await fs.locator('label').first().click()
await shot(p, '02-client-checkin')
await p.getByRole('button', { name: 'Send to my coach' }).click()
await p.getByText(/check-in is with your coach|check-in (for the week of .*)?is done/).first().waitFor()
ok('weekly check-in sent', true)
await p.goto(`${B}/c/${ws}/train`, { waitUntil: 'networkidle' })
ok('no programme empty state', await p.getByText("hasn't given you a programme").isVisible())
await p.goto(`${B}/c/${ws}/progress`, { waitUntil: 'networkidle' }); await shot(p, '03-client-progress')
ok('progress shows steps averages', /steps/.test(await p.locator('.plead .mchart-value').innerText()))
// client cannot open coach pages
await p.goto(`${B}/coach/${ws}`, { waitUntil: 'networkidle' })
ok('client cannot open coach pages', await p.getByRole('heading', { name: 'Not found' }).isVisible())

// ---- coach ----
const c = await persona('coach'); let q = c.page
await q.goto(B + '/home', { waitUntil: 'networkidle' }); await q.waitForURL(`**/coach/${ws}`)
ok('coach review queue lists Avery', await q.getByText('Avery Example').first().isVisible())
await shot(q, '04-coach-today')
await q.getByRole('link', { name: /^Review / }).first().click()
await q.waitForURL('**/review/**')
await shot(q, '05-coach-review')
const boxes = q.locator('form.composer .group input[type=checkbox]')
await openPart(q, 'Saved replies'); await boxes.nth(0).check(); await boxes.nth(4).check()
await openPart(q, 'Weekly actions'); await q.locator('.actpick input[type=checkbox]').first().check()
await q.getByText(/Draft saved at/).waitFor({ timeout: 8000 })
ok('draft saves on its own', true)
// Leave and come back: the draft is still there.
await q.reload({ waitUntil: 'networkidle' })
ok('draft resumes after leaving', (await q.locator('form.composer input[type=checkbox]:checked:not(.nextpick)').count()) === 3 && await q.getByText('Draft in progress').isVisible())
await shot(q, '05b-coach-review-draft')
await openReply(q)
const sendBtn = q.getByRole('button', { name: 'Send to client' })
await sendBtn.dblclick()
await q.waitForURL(`**/coach/${ws}/checkins`)
ok('feedback sent, queue empty', await q.getByText("You're all caught up").waitFor({ timeout: 8000 }).then(() => true, () => false))
const sent = (await db.query('select (select count(*) from public.checkin_reviews)::int r, (select count(*) from public.checkin_review_items)::int i, (select count(*) from public.client_actions)::int a, (select count(*) from public.review_drafts)::int d')).rows[0]
ok('double click sent once, with one action, draft cleared', sent.r === 1 && sent.i === 2 && sent.a === 1 && sent.d === 0, JSON.stringify(sent))
// programme
await q.goto(`${B}/coach/${ws}/programmes/new`, { waitUntil: 'networkidle' })
await q.fill('#p-name', 'Starter strength')
await q.getByRole('button', { name: 'Add session' }).click()
for (const [row, name] of [['#e-0-0', 'Back squat'], ['#e-1-0', 'Bench press']]) {
  await q.locator(row).click(); await q.locator('dialog[open] input').fill(name); await q.keyboard.press('Enter'); await q.locator('dialog[open]').waitFor({ state: 'detached' })
}
await q.getByRole('button', { name: 'Publish' }).click()
await q.waitForURL(/programmes\/[0-9a-f-]{36}$/)
ok('programme published', await q.getByText('Version 1 is live').isVisible())
// assign + target
const averyId = (await db.query("select id from public.client_profiles where display_name='Avery Example'")).rows[0].id
await q.goto(`${B}/coach/${ws}/clients/${averyId}?tab=training`, { waitUntil: 'networkidle' })
await q.getByRole('button', { name: 'Assign' }).click(); await q.getByText('Assigned.').waitFor()
await q.goto(`${B}/coach/${ws}/clients/${averyId}?tab=goals`, { waitUntil: 'networkidle' })
await q.fill('#t-steps', '8000'); await q.getByRole('button', { name: 'Save steps target' }).click(); await q.getByText('Saved. Earlier days').waitFor()
ok('programme assigned and target set', true)
await q.reload(); await shot(q, '06-coach-client')
await q.goto(`${B}/coach/${ws}/clients/${averyId}/report`, { waitUntil: 'networkidle' }); await shot(q, '07-report')
ok('report renders', await q.getByText('Confidential').isVisible())
await q.goto(`${B}/coach/${ws}/clients`, { waitUntil: 'networkidle' })
ok('client list shows both clients', (await q.getByText('Avery Example').isVisible()) && (await q.getByText('Blake Example').isVisible()))

// ---- client logs a workout, offline first ----
await p.goto(`${B}/c/${ws}/train`, { waitUntil: 'networkidle' })
await shot(p, '08-client-train')
await p.locator('.wk-go').click(); await p.locator('.aw-row').first().waitFor()
await logSet(p, 1, { reps: 8 })
await a.ctx.setOffline(true)
await finishWorkout(p)
await p.getByText('No connection').waitFor()
await a.ctx.setOffline(false)
await p.getByRole('button', { name: 'Save workout' }).click()
await p.getByText('Workout saved').waitFor()
await p.goto(`${B}/c/${ws}/train`, { waitUntil: 'networkidle' })
await p.locator('.wk-go').click(); await p.locator('.aw-row').first().waitFor()
await logSet(p, 1, { reps: 8 }); await finishWorkout(p) // a deliberate second, new workout
await p.getByText('Workout saved').waitFor()
const n = (await db.query('select count(*)::int n, count(distinct client_request_id)::int r from public.workout_logs')).rows[0]
ok('offline retry stored once; a new press stores a new workout', n.n === 2 && n.r === 2, JSON.stringify(n))
await p.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' })
ok('client sees feedback', await p.getByRole('button', { name: 'Got it' }).isVisible())
await p.getByRole('button', { name: 'Got it' }).click(); await p.waitForTimeout(800)
const ack = (await db.query('select count(*)::int n from public.checkin_reviews where acknowledged_at is not null')).rows[0].n
ok('client acknowledged feedback', ack === 1)
ok('client sees the dated action', await p.getByText('Actions', { exact: true }).first().isVisible() && await p.getByText(/^Due /).first().isVisible())
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
await p.getByRole('heading', { name: 'Actions from your coach' }).waitFor()
await p.locator('.actlist input[type=checkbox]').first().check(); await p.waitForTimeout(800)
await shot(p, '08b-client-actions')
ok('client ticks an action done', (await db.query('select count(*)::int n from public.client_actions where completed_at is not null')).rows[0].n === 1)

// ---- archive ----
await q.goto(`${B}/coach/${ws}/clients/${averyId}?tab=account`, { waitUntil: 'networkidle' })
await q.getByRole('button', { name: 'Archive client' }).click(); await q.getByRole('button', { name: 'Yes, archive' }).click()
await q.getByRole('button', { name: 'Restore client' }).waitFor()
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
ok('archived client sees paused notice and read-only inputs', (await p.locator('.notice', { hasText: 'paused your account' }).isVisible()) && !(await p.locator('#dl-steps, #dl-all').count()) && (await p.locator('.dlog-row').count()) > 0)
await q.getByRole('button', { name: 'Restore client' }).click(); await q.getByRole('button', { name: 'Archive client' }).waitFor()

// ---- another coach and another client ----
const o = await persona('other')
await o.page.goto(`${B}/coach/${ws}`, { waitUntil: 'networkidle' })
ok('other coach gets not found for this business', await o.page.getByRole('heading', { name: 'Not found' }).isVisible())
await o.page.goto(`${B}/coach/${ws}/clients/${averyId}/report`, { waitUntil: 'networkidle' })
ok('other coach cannot open the report', await o.page.getByRole('heading', { name: 'Not found' }).isVisible())
const b = await persona('blake')
await b.page.goto(`${B}/c/${ws}/progress`, { waitUntil: 'networkidle' })
ok('Blake sees an empty progress page, not Avery data', (await b.page.getByText('Nothing logged in the').isVisible()) && (await b.page.locator('.prows a').filter({ hasNotText: 'No entries' }).count()) === 0)

// ---- skip request: Blake asks, the coach approves ----
await b.page.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' })
await b.page.getByText("Can't check in this week?").click()
await b.page.locator('.skipcard select').nth(0).selectOption({ index: 0 })
await b.page.locator('.skipcard select').nth(1).selectOption('holiday')
await b.page.getByRole('button', { name: 'Ask to skip' }).click()
await b.page.getByText('waiting for your coach').waitFor()
ok('client asks to skip a week', true)
await q.goto(`${B}/coach/${ws}/checkins?view=missing`, { waitUntil: 'networkidle' })
ok('not-in-yet list shows the pending skip', await q.getByText('Asked to skip').isVisible())
await q.goto(`${B}/coach/${ws}/checkins?view=skips`, { waitUntil: 'networkidle' })
await shot(q, '10-coach-skips')
await q.getByRole('button', { name: /Approve skip for Blake/ }).click()
await q.getByText('Approved', { exact: true }).waitFor()
ok('coach approves the skip', (await db.query("select status from public.checkin_skip_requests")).rows[0]?.status === 'approved')
await q.goto(`${B}/coach/${ws}/checkins?view=reviewed`, { waitUntil: 'networkidle' })
ok('replied list shows the sent review', await q.getByText('Avery Example').isVisible())
await q.goto(`${B}/coach/${ws}/checkins`, { waitUntil: 'networkidle' }); await shot(q, '11-coach-checkins')
await b.page.reload({ waitUntil: 'networkidle' }); await shot(b.page, '12-client-skip')
ok('client sees the skip agreed', await b.page.getByText(/skip agreed|agreed you can skip/).first().isVisible())

// dark mode
const dark = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' })
await dark.addCookies([{ name: 'sb-127-auth-token', value: cookies.coach, domain: 'localhost', path: '/' }])
const dp = await dark.newPage(); await dp.goto(`${B}/coach/${ws}/clients/${averyId}`, { waitUntil: 'networkidle' }); await dp.screenshot({ path: '/tmp/e2e/09-dark.png', fullPage: true })

console.log(results.join('\n'))
console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
await browser.close(); await db.end()
