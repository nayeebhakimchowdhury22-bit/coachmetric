// Nutrition Planning in a real browser: the coach sets meals for training and non-training days, the client sees them
// and answers Yes or No for each meal with a comment in the daily log (phone rows and the wider form), and the coach reads the
// answers in the weekly review. Run after reset.sh. Invented people only. SHOTS=<dir> saves screenshots.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'

const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000', SHOTS = process.env.SHOTS
const AXE = process.env.AXE_PATH ?? new URL('../../../node_modules/axe-core/axe.min.js', import.meta.url).pathname
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => { const r = `${cond ? 'PASS' : 'FAIL'} ${name}${!cond && extra ? ' — ' + extra : ''}`; results.push(r); console.log(r) }
const browser = await chromium.launch()
const page = async (who, width = 390, scheme = 'light') => {
  const phone = width < 768
  const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, colorScheme: scheme, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1, bypassCSP: true })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(m.text())) errors.push(`console: ${m.text()}`) })
  return p
}
const shot = async (p, n, fullPage = true) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage }) }
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
const axe = async (p) => { await p.addScriptTag({ path: AXE }); return p.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`)) }
const seen = (l) => l.first().waitFor({ timeout: 10000 }).then(() => true, () => false)
const avery = (await db.query("select id from public.client_profiles where workspace_id = $1 and display_name = 'Avery Example'", [ws])).rows[0].id
const plans = () => db.query('select day_type, meals from public.meal_plans where client_id = $1 and ends_on is null order by day_type', [avery]).then((r) => Object.fromEntries(r.rows.map((x) => [x.day_type, x.meals])))
const answer = (d = 0) => db.query('select day_type, meals_kept, comment from public.meal_adherence where client_id = $1 and local_date = app.local_today($2) + $3::int', [avery, ws, d]).then((r) => r.rows[0])
// The Yes or No of one meal, inside any of the forms.
const pick = (box, n, yes) => box.getByRole('group', { name: `Did you stick to Meal ${n}?` }).getByRole('radio', { name: yes ? 'Yes' : 'No', exact: true })
const kept = async (d) => JSON.stringify((await answer(d))?.meals_kept ?? null)

// ---- 1. A client without a plan is not asked anything ----
const p = await page('avery')
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
const N = Number((await p.locator('.dcicount').innerText()).split(' of ')[1])
ok('without a meal plan the daily log has no meals row', N > 0 && !(await p.locator('#dl-meals').count()))

// ---- 2. The coach sets the meals ----
const c = await page('coach', 1440)
await c.goto(`${B}/coach/${ws}`, { waitUntil: 'networkidle' })
await c.getByRole('link', { name: 'Nutrition Planning' }).first().click(); await c.waitForURL(/\/nutrition$/)
ok('Nutrition Planning opens from the sidebar and lists the clients', await seen(c.locator('.npl li', { hasText: 'Avery Example' }).getByText('Not set')) && (await c.locator('main h1').innerText()) === 'Nutrition Planning')
await c.locator('.npl a', { hasText: 'Avery Example' }).click(); await c.waitForURL(/\/nutrition\/[0-9a-f-]+$/)
const T = c.locator('section.mpday').nth(0), R = c.locator('section.mpday').nth(1)
await T.waitFor()
const fill = async (box, i, foods, pr, ca, fa) => {
  await box.getByRole('button', { name: `Add meal ${i}` }).click()
  const m = box.locator('.mplist li').nth(i - 1)
  await m.locator('textarea').fill(foods)
  const at = m.locator('.mpnums input')
  await at.nth(0).fill(pr); await at.nth(1).fill(ca); if (fa !== null) await at.nth(2).fill(fa)
}
await fill(T, 1, '60 g oats, 1 scoop whey, a banana', '35', '70', '9')
ok('calories fill in from protein, carbs and fat', (await T.getByLabel('Meal 1 calories, kcal').inputValue()) === '501')
await fill(T, 2, 'Chicken, rice and greens', '45', '80', null)
await T.getByRole('button', { name: 'Save training day' }).click()
ok('a missing number is named and focused, and nothing is saved', await seen(T.getByRole('alert').getByText('Meal 2: enter the fat in grams')) && !(await plans()).training
  && await c.evaluate(() => document.activeElement?.getAttribute('aria-label')) === 'Meal 2 fat, g')
await T.getByLabel('Meal 2 fat, g').fill('12.5'); await T.getByLabel('Meal 2 calories, kcal').fill('620')
ok('the day’s total follows', /80 g/.test(await T.locator('.mptotal').innerText()) && /1,121/.test(await T.locator('.mptotal').innerText()), await T.locator('.mptotal').innerText())
await fill(T, 3, 'Extra', '1', '1', '1'); await T.getByRole('button', { name: 'Remove meal 3' }).click()
await T.getByRole('button', { name: 'Save training day' }).click()
ok('training day saved with typed calories kept', await seen(T.getByText('Saved. Your client can see these.')) && JSON.stringify((await plans()).training?.map((m) => [m.protein_g, m.carbs_g, m.fat_g, m.kcal])) === '[[35,70,9,501],[45,80,12.5,620]]', JSON.stringify(await plans()))
await R.getByRole('button', { name: 'Copy from training day' }).click()
await R.getByRole('button', { name: 'Remove meal 2' }).click(); await R.getByLabel('Meal 1 carbs, g').fill('40')
await R.getByRole('button', { name: 'Save non-training day' }).click()
ok('the other day starts from a copy and saves on its own', await seen(R.getByText('Saved. Your client can see these.')) && (await plans()).rest?.length === 1 && (await plans()).rest[0].kcal === 381 && (await plans()).training.length === 2, JSON.stringify((await plans()).rest))
await shot(c, 'mp1-coach-editor')
ok('the editor passes axe', !(await axe(c)).length, (await axe(c)).join('; '))

// ---- 3. The client answers on a phone ----
await p.reload({ waitUntil: 'networkidle' })
const dlg = p.locator('dialog.csheet[open]'), count = () => p.locator('.dcicount').innerText()
ok('the daily log now asks about the meals, and it counts', /Yes or No\?/.test(await p.locator('#dl-meals').innerText()) && (await count()) === `0 of ${N + 1}`, await count())
await shot(p, 'mp2-today-phone', false)
await p.locator('#dl-meals').tap(); await dlg.waitFor()
await dlg.getByRole('button', { name: 'Save' }).click()
ok('with nothing planned or logged, the client says what kind of day it is', await seen(dlg.getByRole('alert').getByText('Choose what kind of day it was.')))
await dlg.getByRole('radio', { name: 'Training day', exact: true }).check()
ok('the meals for that day show, numbered, with their macros', /Meal 1.*60 g oats.*501 kcal.*Meal 2.*620 kcal.*Planned for the day.*1,121 kcal/s.test(await dlg.locator('.pm').innerText()), await dlg.locator('.pm').innerText())
await dlg.getByRole('button', { name: 'Save' }).click()
ok('every meal needs an answer', await seen(dlg.getByRole('alert').getByText('Choose Yes or No for each meal.')) && !(await answer()))
await pick(dlg, 1, true).check(); await dlg.getByRole('button', { name: 'Save' }).click()
ok('a missed meal is named and focused', await seen(dlg.getByRole('alert').getByText('Choose Yes or No for Meal 2.')) && !(await answer())
  && await p.waitForFunction(() => document.activeElement?.closest('fieldset')?.textContent?.includes('Meal 2'), null, { timeout: 3000 }).then(() => true, () => false))
await pick(dlg, 2, false).check(); await dlg.locator('textarea').fill('Skipped meal 2, stuck in a meeting')
await shot(p, 'mp3-answer-phone', false)
ok('the answer sheet passes axe and fits', !(await axe(p)).length && await fits(p), (await axe(p)).join('; '))
await dlg.getByRole('button', { name: 'Save' }).click(); await dlg.waitFor({ state: 'detached' })
ok('each answer and the comment are saved; the row and the count follow', JSON.stringify(await answer()) === JSON.stringify({ day_type: 'training', meals_kept: [true, false], comment: 'Skipped meal 2, stuck in a meeting' }) && /1 of 2/.test(await p.locator('#dl-meals').innerText()) && (await count()) === `1 of ${N + 1}`, JSON.stringify(await answer()))
await p.reload({ waitUntil: 'networkidle' })
ok('a reload keeps it', /1 of 2/.test(await p.locator('#dl-meals').innerText()) && (await count()) === `1 of ${N + 1}`)

// ---- 4. Log all, an earlier day and the Nutrition page ----
await p.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' })
ok('Check-in counts the same', await seen(p.getByText(`1 of ${N + 1} logged today`)))
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
await p.locator('#dl-all').tap(); await dlg.waitFor()
await pick(dlg.locator('.mall-meals'), 2, true).check(); await dlg.locator('#m-steps').fill('7000')
await dlg.getByRole('button', { name: 'Save' }).click(); await dlg.waitFor({ state: 'detached' })
ok('Log all saves the answer with the measurements', (await kept()) === '[true,true]' && (await count()) === `2 of ${N + 1}`, `${JSON.stringify(await answer())} ${await count()}`)
await p.goto(`${B}/c/${ws}?date=${new Date(Date.now() - 86400000).toISOString().slice(0, 10)}`, { waitUntil: 'networkidle' })
ok('a day before the plan started is not asked', !(await p.locator('#dl-meals').count()))
await p.goto(`${B}/c/${ws}/nutrition`, { waitUntil: 'networkidle' })
ok('the Nutrition page shows the coach’s meals', await seen(p.locator('.nplan').getByText('60 g oats, 1 scoop whey, a banana')))
await p.locator('.nplan').getByRole('radio', { name: 'Non-training day', exact: true }).check()
ok('and the other kind of day', /381 kcal/.test(await p.locator('.nplan .pm').innerText()) && !/Meal 2/.test(await p.locator('.nplan .pm').innerText()))
await shot(p, 'mp4-nutrition-phone')

// ---- 5. The wider form ----
const w = await page('avery', 1280)
await w.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
const form = w.locator('form.mealform2')
ok('on a computer the question sits in the daily log with the saved answer', await pick(form, 1, true).isChecked() && await pick(form, 2, true).isChecked() && /2 of/.test(await w.locator('.dcicount').innerText()))
await pick(form, 1, false).check(); await form.locator('textarea').fill('Ate out in the evening')
await form.getByRole('button', { name: 'Save answer' }).click()
ok('and can be changed there', await seen(form.getByText('Saved. Your coach can see this.')) && (await answer()).comment === 'Ate out in the evening' && (await kept()) === '[false,true]')
await shot(w, 'mp5-today-desktop')

// ---- 6. A calendar decides the kind of day; a non-training day without meals is not asked ----
await db.query("delete from public.meal_plans where client_id = $1 and day_type = 'rest'", [avery])
await db.query('delete from public.meal_adherence where client_id = $1', [avery])
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
await p.locator('#dl-meals').tap(); await dlg.waitFor()
ok('with meals for one kind of day only, that day is chosen', await dlg.locator('label', { hasText: /^Training day$/ }).locator('input').isChecked())
await dlg.getByRole('radio', { name: 'Non-training day', exact: true }).check()
ok('a kind of day without meals has nothing to answer or save', await seen(dlg.getByText(/hasn’t set meals for a non-training day/)) && !(await dlg.getByRole('button', { name: 'Save' }).count()))
await p.keyboard.press('Escape')
// An older whole-day No reads as No, and asks which meals once it is opened to change.
await db.query("insert into public.meal_adherence (workspace_id, client_id, local_date, day_type, adhered, meals) select workspace_id, client_id, app.local_today(workspace_id), 'training', false, meals from public.meal_plans where client_id = $1 and day_type = 'training' and ends_on is null", [avery])
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
ok('an older whole-day answer still shows', /No/.test(await p.locator('#dl-meals').innerText()))
await p.locator('#dl-meals').tap(); await dlg.waitFor()
await pick(dlg, 1, false).check(); await pick(dlg, 2, true).check(); await dlg.getByRole('button', { name: 'Save' }).click(); await dlg.waitFor({ state: 'detached' })
ok('and can be answered meal by meal', (await kept()) === '[false,true]')
await db.query('delete from public.meal_adherence where client_id = $1', [avery])

// ---- 7. The coach's weekly review ----
await db.query('update public.meal_plans set starts_on = starts_on - 21 where client_id = $1', [avery])
const wk = (await db.query("select (date_trunc('week', app.local_today($1)::timestamp)::date - 7)::text d", [ws])).rows[0].d
// Monday was answered the old way, for the whole day; the other two meal by meal.
for (const [off, k, note] of [[0, null, null], [1, [true, false], 'Birthday dinner'], [3, [true, true], null]])
  await db.query("insert into public.meal_adherence (workspace_id, client_id, local_date, day_type, adhered, meals_kept, comment, meals) select $1, $2, $3::date + $4::int, 'training', $5, $6, $7, meals from public.meal_plans where client_id = $2", [ws, avery, wk, off, !k || k.every(Boolean), k, note])
const cid = (await db.query('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start) values ($1, $2, app.active_form($1), $3) returning id', [ws, avery, wk])).rows[0].id
await c.goto(`${B}/coach/${ws}/review/${cid}`, { waitUntil: 'networkidle' })
const sec = c.locator('section[aria-labelledby=meals-h]')
ok('the review summary counts the meals', /3\/4/.test(await c.locator('.statcard', { hasText: 'Stuck to meals' }).innerText()) && /4 days not answered/.test(await c.locator('.statcard', { hasText: 'Stuck to meals' }).innerText()), await c.locator('.statgrid').innerText())
ok('it says which meal was missed, and an older whole-day answer still reads', /Meal 1 Yes\s*Meal 2 No/.test(await sec.locator('.mans li').nth(1).innerText()) && /Yes[\s\S]*answered for the whole day/.test(await sec.locator('.mans li').nth(0).innerText()) && /3 of 4 meals, Yes on 1 of 1 whole-day answer/.test(await sec.innerText()), await sec.innerText())
ok('each day shows the answer and the comment; missed days say so', (await sec.locator('.mans li').count()) === 7 && await sec.getByText('Birthday dinner').isVisible() && (await sec.getByText('No answer', { exact: true }).count()) === 4)
await sec.scrollIntoViewIfNeeded(); await shot(c, 'mp6-review', true)
ok('the review passes axe', !(await axe(c)).length, (await axe(c)).join('; '))
await c.goto(`${B}/coach/${ws}/clients/${avery}?tab=nutrition`, { waitUntil: 'networkidle' })
ok('the client’s Nutrition tab links to the plan', await seen(c.getByRole('link', { name: 'Edit', exact: true })) && /2 meals · 1,121 kcal/.test(await c.locator('.nptab').innerText()))
await c.goto(`${B}/coach/${ws}/nutrition`, { waitUntil: 'networkidle' })
await shot(c, 'mp7-coach-list', false)

// ---- 8. Removing a plan, and other people ----
await c.goto(`${B}/coach/${ws}/nutrition/${avery}`, { waitUntil: 'networkidle' })
await T.getByRole('button', { name: 'Remove meal 2' }).click(); await T.getByRole('button', { name: 'Remove meal 1' }).click()
await T.getByRole('button', { name: 'Save training day' }).click(); await c.waitForFunction(() => /No meals set/.test(document.querySelector('.mpday')?.textContent ?? '') && [...document.querySelectorAll('.mpday .btn')].some((b) => /Save training/.test(b.textContent) && b.disabled))
ok('removing every meal ends the plan', !(await plans()).training)
const o = await page('other', 1440)
const r = await o.goto(`${B}/coach/${ws}/nutrition/${avery}`)
ok('another coach cannot open it', r.status() === 404 && !(await o.getByText('Avery').count()))

// ---- 9. Layout ----
await db.query(`insert into public.meal_plans (workspace_id, client_id, day_type, meals, starts_on, set_by) select $1, $2, t, $3, app.local_today($1), (select id from public.memberships where workspace_id = $1 and role = 'owner') from unnest(array['training','rest']) t`,
  [ws, avery, JSON.stringify(Array(4).fill({ foods: 'Salmon, sweet potato, broccoli and a very long description of the sauce', protein_g: 112.5, carbs_g: 140.5, fat_g: 100.5, kcal: 1920 }))])
const bad = []
await Promise.all(['light', 'dark'].flatMap((scheme) => [360, 768, 1024].map(async (width) => {
  const [a, b] = [await page('coach', width, scheme), await page('avery', width, scheme)]
  for (const [q, path] of [[a, `/coach/${ws}/nutrition`], [a, `/coach/${ws}/nutrition/${avery}`], [a, `/coach/${ws}/review/${cid}`], [b, `/c/${ws}/nutrition`], [b, `/c/${ws}`]]) {
    await q.goto(B + path, { waitUntil: 'networkidle' })
    if (!(await fits(q))) bad.push(`${path.replace(/[0-9a-f-]{36}/g, 'id')} ${width} ${scheme} overflows`)
    if (width === 360) { const v = await axe(q); if (v.length) bad.push(`${path.replace(/[0-9a-f-]{36}/g, 'id')} ${scheme}: ${v.join('; ')}`) }
    if (width === 360 && scheme === 'dark') await shot(q, `mp8-${path.replace(/[0-9a-f-]{36}/g, 'id').replace(/\W+/g, '-')}-dark`)
  }
  await a.context().close(); await b.context().close()
})))
ok('every page fits 360, 768 and 1024 px in both themes and passes axe on a phone', !bad.length, bad.join(' || '))
ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.some((x) => x.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close(); await db.end()
process.exit(results.some((x) => x.startsWith('FAIL')) ? 1 : 0)
