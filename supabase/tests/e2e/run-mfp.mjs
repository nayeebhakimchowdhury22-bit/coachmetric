// MyFitnessPal import, its analytics, and the nutrition switch (migration 0052) in a real browser. Run after reset.sh.
// Invented people and food only. SHOTS=<dir> saves screenshots.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000', SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const results = [], errors = [], ok = (n, c, x = '') => results.push(`${c ? 'PASS' : 'FAIL'} ${n}${x && !c ? ' — ' + x : ''}`)
const browser = await chromium.launch()
const page = async (who, width = 1280, scheme = 'light') => {
  const c = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1 })
  await c.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await c.newPage(); p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`${who} console: ${m.text()}`) })
  return p
}
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }) }
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
const sees = (l, t = 10000) => l.first().waitFor({ timeout: t }).then(() => true, () => false)
const avery = (await db.query("select id from public.client_profiles where workspace_id = $1 and display_name = 'Avery Example'", [ws])).rows[0].id
const today = (await db.query('select app.local_today($1)::text d', [ws])).rows[0].d
const back = (n) => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10)
// 20 days: breakfast 500 kcal 30/60/15 and dinner 1,400 kcal 110/140/40 = 1,900 kcal, protein 140.
const csv = ['Date,Meal,Calories,Fat (g),Saturated Fat,Sodium (mg),Carbohydrates (g),Fiber,Sugar,Protein (g),Note',
  ...Array.from({ length: 20 }, (_, i) => [`${back(i)},Breakfast,500,15,4,200,60,5,9,30,"oats, milk"`, `${back(i)},Dinner,1400,40,9,800,140,12,20,110,`]).flat()].join('\n')
const file = (body, name = 'Nutrition-Summary.csv') => ({ name, mimeType: 'text/csv', buffer: Buffer.from(body) })

// 1. The client adds their own export.
await db.query("insert into public.meals (workspace_id, client_id, local_date, eaten_at, name, kcal, protein_g) values ($1, $2, $3, '12:00', 'Counted once', 700, 40)", [ws, avery, today])
await db.query("insert into public.nutrition_targets (workspace_id, client_id, starts_on, kcal, protein_g, carbs_g, fat_g, set_by) select $1, $2, $3, 2000, 150, 200, 60, id from public.memberships where workspace_id = $1 and role = 'owner'", [ws, avery, back(40)])
// A check-in from two weeks back, for the weekly review.
await db.query("insert into public.weekly_checkins (workspace_id, client_id, week_start, questionnaire_id) select $1, $2, date_trunc('week', $3::date)::date - 14, id from public.questionnaires where workspace_id is null and purpose = 'checkin' limit 1", [ws, avery, today])
const p = await page('avery', 390)
await p.goto(`${B}/c/${ws}/nutrition`, { waitUntil: 'networkidle' })
await p.locator('.mfp input[type=file]').setInputFiles(file('Date,Weight\n2026-12-01,80'))
ok('another kind of file is refused in plain words', await sees(p.getByText("That isn't a MyFitnessPal food diary")))
await p.locator('.mfp input[type=file]').setInputFiles(file(csv))
ok('it says what it found before saving', await sees(p.getByText('20 days of food')) && (await db.query('select count(*)::int n from public.nutrition_imports')).rows[0].n === 0)
await shot(p, 'm1-found')
await p.getByRole('button', { name: 'Add 20 days' }).click()
ok('the day’s total comes from MyFitnessPal alone', await sees(p.locator('.nbig', { hasText: '1,900' })) && await p.getByText('aren’t counted twice').isVisible())
ok('no targets or comparisons for the client', !/2,000|target/i.test(await p.locator('.nutr').innerText()) && await fits(p))
await shot(p, 'm2-client-day')
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
ok('Today’s Food row uses it too', (await p.locator('.dlog-row[href$="/nutrition"]').innerText()).includes('1,900 kcal'))
await p.goto(`${B}/c/${ws}/nutrition`, { waitUntil: 'networkidle' })
await p.locator('.mfp input[type=file]').setInputFiles(file(csv))
await p.getByRole('button', { name: 'Add 20 days' }).click()
await sees(p.getByText('20 days added'))
ok('adding the same file again doubles nothing', (await db.query('select count(*)::int n from public.nutrition_imports')).rows[0].n === 40)

// 2. The coach's analytics.
const q = await page('coach', 1440)
await q.goto(`${B}/coach/${ws}/clients/${avery}?tab=nutrition`, { waitUntil: 'networkidle' })
const k = await q.locator('.nkpis').innerText()
ok('averages, days logged and days on target', /1,900 kcal/.test(k) && /140 g/.test(k) && /20 of 28/.test(k) && /20 from MyFitnessPal/.test(k) && /20 of 20/.test(k) && /Target 2,000 kcal/.test(k), k)
ok('where calories came from adds up', /protein 30%, carbs 43%, fat 27%/.test(await q.locator('.nsplit').innerText()), await q.locator('.nsplit').innerText())
ok('a chart for calories and each macro, with the target', await q.locator('.ncharts .series svg').count() === 4 && await q.locator('.ncharts .legend').first().getByText('Target').isVisible())
await shot(q, 'm3-coach-nutrition')
await q.goto(`${B}/coach/${ws}/clients/${avery}?tab=nutrition&range=12`, { waitUntil: 'networkidle' })
ok('the period can be changed', /20 of 84/.test(await q.locator('.nkpis').innerText()))
await q.goto(`${B}/coach/${ws}/clients/${avery}?tab=progress`, { waitUntil: 'networkidle' })
ok('Progress charts calories and protein', await q.getByRole('heading', { name: 'Calories' }).isVisible() && await q.getByRole('heading', { name: 'Protein' }).isVisible())
await q.goto(`${B}/coach/${ws}/nutrition`, { waitUntil: 'networkidle' })
ok('Nutrition Planning shows the week’s average', /1,900 kcal · P 140 g/.test(await q.locator('.npl li', { hasText: 'Avery Example' }).innerText()))
await shot(q, 'm4-planning')
const ck = (await db.query('select id from public.weekly_checkins where client_id = $1 order by week_start limit 1', [avery])).rows[0]
await q.goto(`${B}/coach/${ws}/review/${ck.id}`, { waitUntil: 'networkidle' }); ok('the weekly review lists calories day by day', await q.locator('.weekgrid').getByText('1,900').count() > 0); await shot(q, 'm5-review')

// 3. The coach can add it for a client, and remove it.
await q.goto(`${B}/coach/${ws}/clients/${avery}?tab=nutrition`, { waitUntil: 'networkidle' })
await q.locator('.mfp input[type=file]').setInputFiles(file(`Date,Meal,Calories,Fat (g),Carbohydrates (g),Protein (g)\n${back(25)},Lunch,800,20,90,50`))
await q.getByRole('button', { name: 'Add 1 day' }).click()
ok('the coach can add days', await sees(q.locator('.nkpis').getByText('21 from MyFitnessPal')))

// 4. The switch.
await q.goto(`${B}/coach/${ws}/nutrition`, { waitUntil: 'networkidle' })
await q.getByRole('switch', { name: 'Nutrition for my clients' }).click()
ok('the coach turns nutrition off in one press', await sees(q.getByText('Nutrition is switched off')) && !(await q.locator('.npl').count()))
await shot(q, 'm6-off')
ok('it leaves the coach’s menu', !(await q.locator('nav a[href$="/nutrition"]:visible').count()))
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
await p.locator('.navmore').click()
ok('it leaves the client’s portal', !(await p.locator('#cm-more').getByText('Nutrition').count()) && !(await p.locator('a[href*="/nutrition"]').count()))
await p.goto(`${B}/c/${ws}/nutrition`, { waitUntil: 'networkidle' })
ok('an old link goes to Today', new URL(p.url()).pathname === `/c/${ws}`)
await q.goto(`${B}/coach/${ws}/clients/${avery}?tab=nutrition`, { waitUntil: 'networkidle' })
ok('and it leaves the client’s profile', !(await q.locator('.proftabs').getByText('Nutrition').count()) && (await q.locator('.proftabs a[aria-current=page]').innerText()) === 'Overview')
await q.goto(`${B}/coach/${ws}/settings`, { waitUntil: 'networkidle' })
await q.getByRole('switch', { name: 'Nutrition for my clients' }).click()
await sees(q.getByText('Nutrition is on for you and your clients.'))
await shot(q, 'm7-settings')
await p.goto(`${B}/c/${ws}/nutrition`, { waitUntil: 'networkidle' })
ok('turning it on in Settings brings everything back', (await p.locator('.nbig').innerText()).startsWith('1,900'))
await p.getByRole('button', { name: 'Remove MyFitnessPal data' }).click()
await p.getByRole('button', { name: 'Remove', exact: true }).click()
ok('the client can remove it all; their own meals stay', await sees(p.locator('.nbig', { hasText: '700' })) && (await db.query('select count(*)::int n from public.nutrition_imports')).rows[0].n === 0)

const bad = []
for (const [w, s] of [[360, 'light'], [768, 'dark']]) for (const u of [`/coach/${ws}/clients/${avery}?tab=nutrition`, `/coach/${ws}/nutrition`, `/coach/${ws}/settings`]) { const o = await page('coach', w, s); await o.goto(B + u, { waitUntil: 'networkidle' }); if (!(await fits(o))) bad.push(`${u} ${w}`); await o.context().close() }
ok('everything fits phones and tablets', !bad.length, bad.join(', '))
ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n')); console.log(results.some((r) => r.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close(); await db.end()
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
