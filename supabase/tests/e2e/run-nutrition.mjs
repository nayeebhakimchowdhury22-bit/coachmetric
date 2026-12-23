// Nutrition in a real browser: the client logs meals with and without numbers (unlogged never reads as zero),
// edits and removes one, adds a photo, sees the day's plain totals (never against the targets) and the coach's feedback; the coach
// sets targets and leaves feedback from the client's Nutrition tab. 360/390/768 px, both themes, no sideways scroll.
// Run after reset.sh. Invented people only. SHOTS=<dir> saves screenshots.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
import sharp from 'sharp'

const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const browser = await chromium.launch()
const page = async (who, vp = { width: 390, height: 844 }, scheme = 'light') => {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1 })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
  return p
}
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
const shot = async (p, name, full = true) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full }) }
const avery = (await db.query("select id from public.client_profiles where workspace_id = $1 and display_name = 'Avery Example'", [ws])).rows[0].id
const meals = () => db.query('select name, kcal, protein_g::float p, note, (photo is not null) photo, coach_note from public.meals where client_id = $1 order by eaten_at', [avery]).then((r) => r.rows)

// 1. Empty day, no targets: nothing reads as zero.
const p = await page('avery')
await p.goto(`${B}/c/${ws}/nutrition`, { waitUntil: 'networkidle' })
ok('nutrition page opens with the date and one h1', (await p.locator('main h1').count()) === 1 && (await p.locator('main h1').innerText()) === 'Nutrition')
ok('an empty day says nothing is logged (no zero)', await p.locator('.nbig').innerText() === 'Nothing logged yet' && !(await p.locator('.nsum').innerText()).match(/\b0 kcal\b/))
ok('macros say not logged', (await p.locator('.nmacros').getByText('Not logged').count()) === 3)
await shot(p, 'n1-empty')

// 2. Add meals: one with numbers and a photo, one with only a name.
const add = async (time, name, nums = {}, photo = null) => {
  await p.getByRole('button', { name: 'Add meal' }).click()
  const f = p.locator('form.mealform')
  await f.locator('input[name=time]').fill(time)
  await f.locator('input[name=name]').fill(name)
  for (const [k, v] of Object.entries(nums)) await f.locator(`input[name=${k}]`).fill(String(v))
  if (photo) await f.locator('input[name=photo]').setInputFiles({ name: 'meal.jpg', mimeType: 'image/jpeg', buffer: photo })
  await f.getByRole('button', { name: 'Add meal' }).click()
  await p.waitForFunction((n) => [...document.querySelectorAll('.mealcard h3')].some((h) => h.textContent === n), name, { timeout: 15000 })
}
const jpg = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#c08040' } }).jpeg().toBuffer()
await add('08:15', 'Porridge with berries', { kcal: 420, protein: 18, carbs: 62, fat: 11 }, jpg)
await add('13:00', 'Chicken wrap')
await add('07:30', 'Black coffee', { kcal: 5 })
const names = await p.locator('.mealcard h3').allInnerTexts()
ok('meals are listed in the order they were eaten', JSON.stringify(names) === JSON.stringify(['Black coffee', 'Porridge with berries', 'Chicken wrap']), names.join(', '))
ok('a meal with only a name says its calories are not logged', await p.locator('.mealcard', { hasText: 'Chicken wrap' }).getByText('Calories not logged').isVisible())
ok('the total counts logged calories and says one meal has none', (await p.locator('.nbig').innerText()).startsWith('425') && await p.getByText('1 meal has no calories logged').isVisible())
const stored = await meals()
ok('stored as logged: a missing number is null, not zero', stored.find((m) => m.name === 'Chicken wrap').kcal === null && stored.find((m) => m.name === 'Porridge with berries').photo === true)
ok('the meal photo shows from the protected address', await p.locator('.mphoto img').evaluate((i) => i.complete && i.naturalWidth > 0))
ok('nobody else can open the meal photo', (await (await page('blake')).request.get(`${B}${await p.locator('.mphoto').getAttribute('href')}`)).status() === 404)
await shot(p, 'n2-meals')

// 3. Edit and remove.
await p.getByRole('button', { name: 'Edit Chicken wrap' }).click()
await p.locator('form.mealform input[name=kcal]').fill('510')
await p.locator('form.mealform input[name=protein]').fill('34')
await p.getByRole('button', { name: 'Save changes' }).click()
await p.waitForFunction(() => document.querySelector('.nbig')?.textContent?.startsWith('935'), null, { timeout: 15000 })
ok('editing a meal updates the totals', (await p.locator('.nbig').innerText()).startsWith('935') && !(await p.getByText(/no calories logged/).count()))
await p.getByRole('button', { name: 'Edit Black coffee' }).click()
await p.getByRole('button', { name: 'Remove meal' }).click()
ok('removing asks for a second press', await p.getByRole('button', { name: 'Press again to remove this meal' }).isVisible())
await p.getByRole('button', { name: 'Press again to remove this meal' }).click()
await p.waitForFunction(() => ![...document.querySelectorAll('.mealcard h3')].some((h) => h.textContent === 'Black coffee'), null, { timeout: 15000 })
await p.waitForFunction(() => document.querySelector('.nbig')?.textContent?.startsWith('930'), null, { timeout: 15000 })
ok('the meal is removed and the total follows', (await meals()).length === 2)
await p.getByRole('button', { name: 'Add meal' }).click()
await p.locator('form.mealform input[name=name]').fill('Bad numbers')
await p.locator('form.mealform input[name=kcal]').fill('-5')
await p.locator('form.mealform').getByRole('button', { name: 'Add meal' }).click()
ok('bad numbers are refused with a clear message', await p.locator('.mf-msg').getByText(/leave a box empty/).waitFor({ timeout: 10000 }).then(() => true, () => false))
await p.getByRole('button', { name: 'Cancel' }).click()

// 4. The coach sets targets and leaves feedback.
const c = await page('coach', { width: 1440, height: 900 })
await c.goto(`${B}/coach/${ws}/clients/${avery}?tab=nutrition`, { waitUntil: 'networkidle' })
ok('the client profile has a Nutrition tab', (await c.locator('.proftabs a[aria-current=page]').innerText()) === 'Nutrition')
ok('the coach sees today with the logged total', await c.locator('.nday').first().getByText('930').isVisible())
await c.locator('.ntargets input[name=kcal]').fill('2000')
await c.locator('.ntargets input[name=protein]').fill('150')
await c.getByRole('button', { name: 'Save targets' }).click()
await c.getByText('Saved from today. Only you see these; the client sees their daily totals.').waitFor()
ok('targets are saved', (await db.query('select kcal from public.nutrition_targets where client_id = $1 and ends_on is null', [avery])).rows[0]?.kcal === 2000)
await c.locator('.ncmeal', { hasText: 'Chicken wrap' }).getByRole('button', { name: 'Leave feedback' }).click()
await c.locator('.ncmeal', { hasText: 'Chicken wrap' }).locator('textarea').fill('Great protein here. Add some veg next time.')
await c.locator('.ncmeal', { hasText: 'Chicken wrap' }).getByRole('button', { name: 'Save' }).click()
await c.locator('.ncmeal', { hasText: 'Chicken wrap' }).getByRole('button', { name: 'Edit feedback' }).waitFor({ timeout: 15000 })
ok('feedback is saved and labelled as visible to the client', (await meals()).find((m) => m.name === 'Chicken wrap').coach_note.startsWith('Great protein') && await c.getByText('Your feedback (the client sees this)').isVisible())
await shot(c, 'n4-coach-tab', false)

// 5. The client sees plain totals and feedback.
await p.reload({ waitUntil: 'networkidle' })
const plain = await p.locator('.nutr').innerText()
ok('with targets set the client still sees only the day’s totals', (await p.locator('.nbig').innerText()) === '930 kcal' && !/2,000|\/ 150|kcal left|kcal over|target/i.test(plain) && !(await p.locator('.nbar, .nweek').count()), plain)
ok('protein is a plain total', /^Protein\s+\d+ g$/.test((await p.locator('.nmacros li', { hasText: 'Protein' }).innerText()).trim()))
ok('the coach’s feedback sits under the meal', await p.locator('.mealcard', { hasText: 'Chicken wrap' }).locator('.mcoach').getByText('Great protein here.', { exact: false }).isVisible())
await shot(p, 'n5-totals')

await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
const food = p.locator('.dlog-row[href$="/nutrition"]')
ok('Home shows a Food row that opens Nutrition', (await food.innerText()).includes('930 kcal'))
await p.setViewportSize({ width: 1024, height: 900 })
const tile = p.locator('.dsum a[href$="/nutrition"]')
ok('on wider screens the Food tile shows just the total', (await tile.innerText()).includes('930') && !(await tile.innerText()).includes('2,000') && !(await tile.locator('.dtile-bar').count()))
await p.setViewportSize({ width: 390, height: 844 })
await p.goto(`${B}/c/${ws}/nutrition`, { waitUntil: 'networkidle' })

// 6. Earlier days and the window.
await p.locator('.hdate-step a[aria-label="Previous day"]').click(); await p.waitForURL(/date=/); await p.waitForLoadState('networkidle')
ok('an earlier day with nothing logged says so', await p.getByText('No meals logged on this day.').isVisible())
const old = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10)
await p.goto(`${B}/c/${ws}/nutrition?date=${old}`, { waitUntil: 'networkidle' })
ok('beyond 30 days the client can look but not add', !(await p.getByRole('button', { name: 'Add meal' }).count()) && await p.getByText(/last 30 days/).first().isVisible())

// 7. Navigation and layout.
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
await p.locator('.navmore').click()
ok('Nutrition is in the More sheet', await p.locator('#cm-more').getByText('Nutrition').isVisible())
const bad = []
for (const scheme of ['light', 'dark']) for (const width of [360, 390, 768]) {
  const q = await page('avery', { width, height: 800 }, scheme)
  await q.goto(`${B}/c/${ws}/nutrition`, { waitUntil: 'networkidle' })
  if (!(await noOverflow(q))) bad.push(`client ${width} ${scheme}`)
  if (width === 390 && scheme === 'dark') await shot(q, 'n6-dark')
  await q.getByRole('button', { name: 'Add meal' }).click()
  if (!(await noOverflow(q))) bad.push(`form ${width} ${scheme}`)
  if (width === 360 && scheme === 'light') await shot(q, 'n7-form-360', false)
  await q.context().close()
}
ok('nutrition fits 360, 390 and 768 px in both themes', !bad.length, bad.join(', '))

ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
console.log(results.some((r) => r.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close(); await db.end()
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
