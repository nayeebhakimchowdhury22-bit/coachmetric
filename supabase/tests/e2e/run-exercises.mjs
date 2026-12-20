// CM10 exercise catalogue in a real browser. Run after reset.sh. Invented content only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.coach, domain: 'localhost', path: '/' }])
const q = await ctx.newPage(); q.on('pageerror', (e) => errors.push(e.message))
const builtIns = (await db.query('select count(*)::int n from public.exercises where workspace_id is null')).rows[0].n

await q.goto(`${B}/coach/${ws}/exercises`, { waitUntil: 'networkidle' })
const count = async (label) => Number(await q.getByRole('button', { name: new RegExp(`^${label} \\d+$`) }).locator('.count').innerText())
ok('built-in count matches the database', (await count('Built-in')) === builtIns && (await count('All')) === builtIns)
ok('A to Z headings', await q.getByRole('heading', { name: 'B', exact: true }).isVisible())
await q.selectOption('#ex-m', 'legs')
ok('counts follow the muscle filter', (await count('All')) === (await db.query("select count(*)::int n from public.exercises where muscle_group = 'legs'")).rows[0].n)
await q.selectOption('#ex-m', '')

// Edit a built-in: makes the coach's own copy, the built-in stays.
const bench = (await db.query("select id from public.exercises where name = 'Bench press' and workspace_id is null")).rows[0].id
await q.goto(`${B}/coach/${ws}/exercises/${bench}`, { waitUntil: 'networkidle' })
ok('built-in page reads as a reference (no form until asked)', !(await q.locator('#x-name').count()))
await q.getByRole('link', { name: 'Make your own version' }).click()
await q.locator('#x-name').waitFor()
await q.fill('#x-name', 'Paused bench press'); await q.fill('#x-aliases', 'Comp bench'); await q.fill('#x-cues', 'Pause one second on the chest.')
await q.fill('#x-video', 'https://example.com/paused-bench')
await q.getByRole('button', { name: 'Save as my copy' }).click()
await q.waitForURL('**/exercises/*?saved=1')
ok('saving a built-in opens the new copy', await q.getByText('Saved as your own exercise.').isVisible() && await q.getByText('Your copy of Bench press').isVisible())
ok('the built-in is unchanged', (await db.query('select name, cues from public.exercises where id = $1', [bench])).rows[0].cues === null)
const copyId = q.url().split('/exercises/')[1].split('?')[0]

// Search by alias, favourite with the star, then bulk.
await q.goto(`${B}/coach/${ws}/exercises`, { waitUntil: 'networkidle' })
await q.fill('#ex-q', 'comp')
ok('search finds by other name', (await q.locator('.exlist li').count()) === 1 && await q.getByRole('link', { name: 'Paused bench press' }).isVisible())
await q.getByRole('button', { name: 'Add Paused bench press to favourites' }).click()
await q.getByText('Added 1 to favourites.').waitFor()
await q.fill('#ex-q', '')
await q.getByRole('button', { name: /^Favourites \d+$/ }).click()
ok('favourites view shows it', (await q.locator('.exlist li').count()) === 1)
await q.getByRole('button', { name: /^Built-in \d+$/ }).click()
await q.selectOption('#ex-m', 'core')
await q.getByLabel('Select all shown').check()
const coreN = (await db.query("select count(*)::int n from public.exercises where muscle_group = 'core' and workspace_id is null")).rows[0].n
await q.getByRole('button', { name: 'Add to favourites' }).click()
await q.getByText(`Added ${coreN} to favourites.`).waitFor()
ok('bulk favourite adds every shown exercise', (await db.query('select count(*)::int n from public.exercise_favourites')).rows[0].n === coreN + 1)
await q.screenshot({ path: '/mnt/project-files/coachmetric/redesign/22-coach-exercises.png' })

// Archive the copy: it leaves the list and shows under Archived.
await q.goto(`${B}/coach/${ws}/exercises/${copyId}`, { waitUntil: 'networkidle' })
await q.getByRole('button', { name: 'Archive' }).click()
await q.getByText('Archived. Programmes and history that use it are unchanged.').waitFor()
await q.goto(`${B}/coach/${ws}/exercises`, { waitUntil: 'networkidle' })
await q.getByRole('button', { name: /^Archived \d+$/ }).click()
ok('archived view lists it', await q.getByRole('link', { name: 'Paused bench press' }).isVisible())
await q.getByRole('button', { name: /^All \d+$/ }).click()
ok('all view hides it', !(await q.getByRole('link', { name: 'Paused bench press' }).count()))

// The other coach's workspace never sees it.
const other = await browser.newContext()
await other.addCookies([{ name: 'sb-127-auth-token', value: cookies.other, domain: 'localhost', path: '/' }])
const o = await other.newPage()
const r = await o.goto(`${B}/coach/${ws}/exercises/${copyId}`)
ok('another workspace gets not found', r.status() === 404)

// Phone width.
const phone = await browser.newContext({ viewport: { width: 375, height: 800 }, deviceScaleFactor: 2 })
await phone.addCookies([{ name: 'sb-127-auth-token', value: cookies.coach, domain: 'localhost', path: '/' }])
const p = await phone.newPage(); p.on('pageerror', (e) => errors.push(e.message))
await p.goto(`${B}/coach/${ws}/exercises`, { waitUntil: 'networkidle' })
ok('no sideways scroll on a phone', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
await p.screenshot({ path: '/mnt/project-files/coachmetric/redesign/23-phone-exercises.png' })

await browser.close(); await db.end()
console.log(results.join('\n')); console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
process.exit(results.some((x) => x.startsWith('FAIL')) || errors.length ? 1 : 0)
