// CM15 habits in a real browser. Run after reset.sh. Invented people and values only.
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
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 150)) } }
const today = (await db.query('select app.local_today($1)::text t', [ws])).rows[0].t
const avery = (await db.query("select id from public.client_profiles where display_name = 'Avery Example'")).rows[0].id

const browser = await chromium.launch()
const page = async (who, viewport, scale = 1) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); return p
}

// 1. Coach builds two habits; the preview shows the client's control, cue and count.
const q = await page('coach', { width: 1280, height: 900 }, 2)
await q.goto(`${B}/coach/${ws}/habits`, { waitUntil: 'networkidle' })
await q.fill('#h-name', 'Walk after dinner')
await q.fill('#h-cue', 'Shoes by the door')
const preview = q.getByLabel('Preview')
let pv = await preview.innerText()
ok('preview shows name, cue, rule and the Done control', pv.includes('Walk after dinner') && pv.includes('Shoes by the door') && pv.includes('Done, every day') && (await preview.getByRole('button', { name: 'Done' }).count()) === 1, pv.replace(/\s+/g, ' '))
await q.getByRole('button', { name: 'Create habit' }).click()
await q.getByText('Saved.').waitFor()
await q.fill('#h-name', 'Water')
await q.selectOption('#h-tier', 'growth')
await q.selectOption('#h-kind', 'number')
await q.fill('#h-lo', '2')
await q.fill('#h-unit', 'litres')
await q.fill('#h-cue', 'Fill the bottle before work')
pv = await preview.innerText()
ok('number preview shows the rule with its unit and an input', pv.includes('At least 2 litres, every day') && (await preview.getByRole('spinbutton', { name: 'Water' }).count()) === 1, pv.replace(/\s+/g, ' '))
await q.screenshot({ path: `${shots}/24-coach-habit-builder.png` })
await q.getByRole('button', { name: 'Create habit' }).click()
await until(async () => (await db.query("select count(*)::int n from public.habits where workspace_id = $1", [ws])).rows[0].n === 2)
const H = Object.fromEntries((await db.query('select name, id, tier, kind, rule_min::float lo, unit from public.habits where workspace_id = $1', [ws])).rows.map((r) => [r.name, r]))
ok('habits saved with tier, kind and rule', H['Walk after dinner']?.tier === 'foundation' && H.Water?.tier === 'growth' && H.Water?.kind === 'number' && H.Water?.lo === 2 && H.Water?.unit === 'litres', JSON.stringify(H))
await q.reload({ waitUntil: 'networkidle' })
const growth = q.locator('details', { has: q.getByRole('heading', { name: 'Growth' }) })
ok('library groups habits by tier', (await growth.innerText()).includes('Water') && (await q.locator('details', { has: q.getByRole('heading', { name: 'Foundation' }) }).innerText()).includes('Walk after dinner'))

// 2. Coach assigns both to Avery. Water is locked until Walk has evidence.
await q.goto(`${B}/coach/${ws}/clients/${avery}?tab=habits`, { waitUntil: 'networkidle' })
const hs = q.locator('section', { has: q.getByRole('heading', { name: 'Habits', exact: true }) })
ok('prompt to assign a Foundation habit first', (await hs.innerText()).includes('Assign a Foundation habit first'))
const assigned = () => db.query('select count(*)::int n from public.habit_assignments where client_id = $1', [avery]).then((r) => r.rows[0].n)
await q.selectOption('#ah-habit', H['Walk after dinner'].id)
await q.getByRole('button', { name: 'Assign habit' }).click()
await until(async () => (await assigned()) === 1)
await q.selectOption('#ah-habit', H.Water.id)
await q.getByRole('button', { name: 'Assign habit' }).click()
await until(async () => (await assigned()) === 2)
await q.reload({ waitUntil: 'networkidle' })
let ht = await hs.innerText()
ok('Water shows as locked with the reason', ht.includes('Locked') && ht.includes('Opens for this client when Walk after dinner reaches 75% over the last 30 days. It starts counting tomorrow.'), ht.replace(/\s+/g, ' ').slice(0, 400))

// 3. Avery ticks the habit on Today, on a phone. A repeat tap keeps one record; a correction replaces it.
const c = await page('avery', { width: 390, height: 844 }, 2)
await c.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
const card = c.locator('section', { has: c.getByRole('heading', { name: 'Your habits' }) })
const walk = card.getByRole('group', { name: 'Walk after dinner' })
await walk.getByRole('button', { name: 'Done' }).click()
await walk.getByText('Done. Nice.').waitFor()
await walk.getByRole('button', { name: 'Done' }).click()
await c.waitForLoadState('networkidle')
const entries = () => db.query('select count(*)::int n, max(value)::int v from public.habit_entries where client_id = $1', [avery]).then((r) => r.rows[0])
ok('a repeated tap keeps one record for the day', JSON.stringify(await until(async () => { const e = await entries(); return e.n === 1 && e.v === 1 ? e : null })) === '{"n":1,"v":1}')
await walk.getByRole('button', { name: 'Not today' }).click()
await until(async () => (await entries()).v === 0)
await walk.getByRole('button', { name: 'Done' }).click()
ok('same-day correction replaces the value', JSON.stringify(await until(async () => { const e = await entries(); return e.n === 1 && e.v === 1 ? e : null })) === '{"n":1,"v":1}')
await c.reload({ waitUntil: 'networkidle' })
const ct = await card.innerText()
ok('client sees the locked habit and why', ct.includes('Locked') && ct.includes('Opens when Walk after dinner reaches 75% over the last 30 days') && (await card.getByRole('spinbutton', { name: 'Water' }).count()) === 0, ct.replace(/\s+/g, ' ').slice(0, 300))
ok('seven labelled day markers with today achieved', (await card.locator('.habitweek').first().locator('li').count()) === 7 && (await card.locator('.habitweek').first().locator('li.hm.achieved').count()) === 1)
ok('no sideways scroll on a phone', await c.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
await card.scrollIntoViewIfNeeded(); await c.screenshot({ path: `${shots}/25-client-habits-locked.png` })

// 4. Twenty days of history at exactly 75% open Growth; Avery logs water.
const aw = (await db.query('select id from public.habit_assignments where client_id = $1 and habit_id = $2', [avery, H['Walk after dinner'].id])).rows[0].id
const awat = (await db.query('select id from public.habit_assignments where client_id = $1 and habit_id = $2', [avery, H.Water.id])).rows[0].id
await db.query('update public.habit_assignments set starts_on = $2 where id = $1', [aw, addDays(today, -20)])
for (let i = 1; i <= 15; i++) await db.query('insert into public.habit_entries (assignment_id, workspace_id, client_id, local_date, value) values ($1,$2,$3,$4,1)', [aw, ws, avery, addDays(today, -i)])
await c.reload({ waitUntil: 'networkidle' })
const water = card.getByRole('spinbutton', { name: 'Water' })
ok('Growth opens at 15 of 20', (await water.count()) === 1)
await water.fill('2.5')
await card.locator('form', { has: c.getByRole('spinbutton', { name: 'Water' }) }).getByRole('button', { name: 'Save' }).click()
await card.getByText('Done. Nice.').waitFor()
ok('water saved as a success', (await db.query('select value::float v from public.habit_entries where assignment_id = $1 and local_date = $2', [awat, today])).rows[0]?.v === 2.5)
ok('the unlock is stored once', (await db.query('select count(*)::int n from public.habit_unlocks where client_id = $1', [avery])).rows[0].n === 2)
await c.reload({ waitUntil: 'networkidle' })
await card.scrollIntoViewIfNeeded(); await c.screenshot({ path: `${shots}/26-client-habits-open.png` })

// 5. Coach sees the 30-day figure and pauses water; Avery sees the pause.
await q.reload({ waitUntil: 'networkidle' })
ht = await hs.innerText()
ok('coach sees 15/20 (75%)', ht.includes('15/20') && ht.includes('(75%)') && ht.includes('reaches 75%'), ht.replace(/\s+/g, ' ').slice(0, 400))
await hs.locator('.habitrow', { hasText: 'Water' }).getByRole('button', { name: 'Pause' }).click()
await until(async () => (await db.query('select count(*)::int n from public.habit_pauses where assignment_id = $1', [awat])).rows[0].n === 1)
await q.reload({ waitUntil: 'networkidle' })
await hs.scrollIntoViewIfNeeded(); await q.screenshot({ path: `${shots}/27-coach-client-habits.png` })
await c.reload({ waitUntil: 'networkidle' })
ok('client sees the pause', (await card.innerText()).includes('Paused by your coach for now.'))

// 6. Another coach sees none of it.
const o = await page('other', { width: 1280, height: 900 })
const r = await o.goto(`${B}/coach/${ws}/habits`, { waitUntil: 'networkidle' })
ok('other workspace gets not found', r.status() === 404 && !(await o.content()).includes('Walk after dinner'))

await browser.close(); await db.end()
console.log(results.join('\n')); console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
process.exit(results.some((x) => x.startsWith('FAIL')) || errors.length ? 1 : 0)
