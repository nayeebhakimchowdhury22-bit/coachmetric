// Check-in form builder (CM05/CM06) in a real browser against the local stack. Run after reset.sh. Invented people only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const browser = await chromium.launch()
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
fs.mkdirSync('/tmp/e2e', { recursive: true })
const shot = (p, n) => p.screenshot({ path: `/tmp/e2e/${n}.png`, fullPage: true })
async function page(who, width = 1280) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); return p
}

// ---- coach builds a form ----
const q = await page('coach')
await q.goto(`${B}/coach/${ws}/forms`, { waitUntil: 'networkidle' })
ok('starts from the standard form', await q.getByText('CoachMetric standard form').isVisible())
const before = await q.locator('.qcard').count()
// Keep it short: remove all but the first question, then add a scale and a number.
while ((await q.locator('.qcard').count()) > 1) await q.getByRole('button', { name: 'Remove question 2' }).click()
await q.getByLabel('Form name').fill('Pilot weekly check-in')
await q.getByRole('button', { name: '+ Add question' }).click()
await q.getByLabel('Question 2 wording').fill('How hard did training feel?')
await q.locator('.qcard').nth(1).getByLabel('Answer type').selectOption('scale10')
await q.getByRole('button', { name: '+ Add question' }).click()
await q.getByLabel('Question 3 wording').fill('Average litres of water a day')
await q.locator('.qcard').nth(2).getByLabel('Answer type').selectOption('number')
await q.locator('.qcard').nth(2).getByLabel('Highest').fill('8')
await q.locator('.qcard').nth(2).getByLabel('Unit (optional)').fill('L')
await q.locator('.qcard').nth(2).getByLabel('Required').uncheck()
ok('preview shows the new questions', await q.locator('.preview').getByText('How hard did training feel?').isVisible() && (await q.locator('.preview .scalerow.s10 label').count()) === 10)
await q.getByRole('button', { name: 'Save draft' }).click()
await q.getByText('Draft saved.').waitFor()
await q.reload({ waitUntil: 'networkidle' })
ok('draft keeps the edits after reload', (await q.locator('.qcard').count()) === 3 && await q.getByText('Unpublished changes').isVisible(), `had ${before}`)
await shot(q, '13-coach-form-builder')
await q.getByRole('button', { name: 'Publish form' }).click()
await q.getByText('Published.').waitFor()
await q.reload({ waitUntil: 'networkidle' })
ok('published as version 1', await q.getByText('Pilot weekly check-in · v1').first().isVisible())

// ---- client fills it in on a phone ----
const p = await page('avery', 390)
await p.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' })
ok('client sees the new form', await p.getByText('How hard did training feel?').isVisible())
await p.locator('fieldset').first().locator('label').first().click()
await p.locator('.scalerow label').nth(6).click()
await shot(p, '14-client-form')
await p.getByRole('button', { name: 'Send to my coach' }).click()
await p.getByText('Your check-in is with your coach').waitFor()
const rows = (await db.query('select question_key, option_key, num_value::int n from public.checkin_answers order by question_key')).rows
ok('answers stored typed; optional number left out', rows.length === 2 && rows.some((r) => r.n === 7), JSON.stringify(rows))

// ---- coach reviews it ----
await q.goto(`${B}/coach/${ws}/checkins`, { waitUntil: 'networkidle' })
await q.getByRole('link', { name: /Avery Example/ }).first().click(); await q.waitForURL('**/review/**')
ok('review shows the scale answer', await q.getByText('7 / 10').isVisible())

// ---- a stranger sees none of it ----
const o = await page('other')
ok('other coach cannot open the form page', await (async () => { await o.goto(`${B}/coach/${ws}/forms`, { waitUntil: 'networkidle' }); return o.getByRole('heading', { name: 'Not found' }).isVisible() })())

console.log(results.join('\n'))
console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
await browser.close(); await db.end()
