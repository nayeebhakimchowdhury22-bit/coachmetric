// Muscle map and exercise library (client Training) in a real browser, against the 1,500-movement catalogue.
// Proves the spec's defining interaction and its edge cases: chest -> dumbbells -> open -> back restores everything;
// a rear muscle, front/back toggle, combining groups without duplicates, supporting matches, zero results, reset,
// rapid changes, keyboard-only use, privacy (another coach's exercises never appear), phone layout and dark mode.
// Run after reset.sh. Needs CATALOGUE_PACK (the unzipped CoachMetric-Exercise-Import folder). TEST ONLY.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
import { seedCatalogue } from './seed-catalogue.mjs'
import { targetsOf } from '../../../lib/app/muscles.ts'

const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const shots = process.env.SHOTS ?? '/mnt/project-files/coachmetric/redesign/immersive'
fs.mkdirSync(shots, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)

await seedCatalogue(db)
// Another coach's private exercise, and this coach's own one: only the second may appear.
const other = (await db.query(`select id from public.workspaces where id <> $1 limit 1`, [ws])).rows[0]?.id
if (other) await db.query(`insert into public.exercises (name, muscle_group, equipment, workspace_id, source) values ('Zz other coach chest secret', 'chest', 'dumbbell', $1, 'workspace') on conflict do nothing`, [other])
await db.query(`insert into public.exercises (name, muscle_group, equipment, workspace_id, source) values ('Zz our coach chest press', 'chest', 'dumbbell', $1, 'workspace') on conflict do nothing`, [ws])

// What the page should count: every permitted, unarchived exercise whose main or supporting target is chest.
const all = (await db.query(`select id, name, target, muscle_group, equipment, level from public.exercises where archived_at is null and (workspace_id is null or workspace_id = $1)`, [ws])).rows
const chestAny = all.filter((r) => { const t = targetsOf(r); return t.primary === 'chest' || t.secondary.includes('chest') })
const chestDb = chestAny.filter((r) => r.equipment === 'dumbbell')

const browser = await chromium.launch()
const session = async (vp, scheme = 'light', reduced = 'reduce') => {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, reducedMotion: reduced })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.avery, domain: 'localhost', path: '/' }])
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
  return page
}
const count = async (p) => Number((await p.locator('.mlib-count').innerText()).replace(/,/g, '').match(/\d+/)[0])
const region = (p, m) => p.locator(`.mlib-figwrap g[data-m=${m}]`)
// Tap the muscle itself (the middle of a left/right pair is the gap between them).
const tap = (p, m, o) => region(p, m).locator('path:not(.fig-hit)').first().click(o)

const p = await session({ width: 1440, height: 900 })
// 0. The Training screen links to the library.
await p.goto(`${B}/c/${ws}/train`, { waitUntil: 'networkidle' })
ok('Train shows the library entry', await p.getByRole('link', { name: /Muscle map & exercise library/ }).isVisible())
await p.getByRole('link', { name: /Muscle map & exercise library/ }).click()
await p.waitForURL('**/train/library'); await p.waitForLoadState('networkidle')
ok('no selection browses every permitted exercise', (await count(p)) === all.length, `${await count(p)} vs ${all.length}`)
await p.locator('.mlib-search input').fill('Zz'); await p.locator('.mlib-row', { hasText: 'Zz our coach' }).waitFor()
ok('another coach\'s exercise never appears', (await p.locator('.mlib-row', { hasText: 'other coach' }).count()) === 0)
ok('this coach\'s own exercise is listed and marked', (await p.locator('.mlib-row', { hasText: 'Zz our coach chest press' }).locator('.tg', { hasText: "Your coach's" }).count()) === 1)
await p.locator('.mlib-search input').fill('')
await p.screenshot({ path: `${shots}/mm-01-browse-desktop.png` })

// 1. The defining interaction: tap the chest.
await tap(p, 'chest')
ok('both pectorals light up, outlined', (await region(p, 'chest').getAttribute('class')).includes('is-on') && (await region(p, 'chest').locator('path:not(.fig-hit)').count()) === 2)
ok('Chest appears as a selected control', await p.locator('.mlib-chips .mchip.on', { hasText: 'Chest' }).isVisible())
ok('a label names it on the figure', await p.locator('.mlib-tag', { hasText: 'Chest' }).isVisible())
ok('heading reads "Chest exercises"', (await p.locator('.mlib-head h2').innerText()) === 'Chest exercises')
ok('count is the real number of matches', (await count(p)) === chestAny.length, `${await count(p)} vs ${chestAny.length}`)
ok('first results are main-target matches', (await p.locator('.mlib-row').first().locator('.tg.sec').count()) === 0)
ok('the address carries the selection', p.url().includes('m=chest'))
await p.screenshot({ path: `${shots}/mm-02-chest-desktop.png` })

// 2. Dumbbells, then open the 3rd result after scrolling a little.
await p.locator('.mchk', { hasText: 'Dumbbells' }).click()
ok('Dumbbells narrows the list', (await count(p)) === chestDb.length, `${await count(p)} vs ${chestDb.length}`)
await p.mouse.wheel(0, 400); await p.waitForTimeout(300)
const y0 = await p.evaluate(() => window.scrollY)
const third = p.locator('.mlib-row').nth(2)
const thirdName = await third.locator('strong').innerText()
await third.click(); await p.waitForURL('**/train/library/**'); await p.waitForLoadState('networkidle')
ok('exercise page opens with its name', (await p.locator('h1').innerText()) === thirdName)
ok('it shows main and supporting muscles with a legend', await p.locator('.lex-kv dt', { hasText: 'Main' }).isVisible() && (await p.locator('.lex-figs .fig-m.is-primary').count()) >= 1)
ok('breadcrumb returns to "Chest exercises"', await p.locator('.crumbs a', { hasText: 'Chest exercises' }).isVisible())
await p.screenshot({ path: `${shots}/mm-03-exercise-desktop.png`, fullPage: true })
await p.goBack(); await p.waitForLoadState('networkidle'); await p.waitForTimeout(400)
ok('back restores the highlighted chest', (await region(p, 'chest').getAttribute('class')).includes('is-on'))
ok('back restores the Dumbbells filter', await p.locator('.mchk', { hasText: 'Dumbbells' }).locator('input').isChecked())
ok('back restores the place in the results', Math.abs((await p.evaluate(() => window.scrollY)) - y0) < 40, `${await p.evaluate(() => window.scrollY)} vs ${y0}`)
// The breadcrumb route back works too (a fresh load of the same address).
await p.goto(`${B}/c/${ws}/train/library?m=chest&eq=dumbbell`, { waitUntil: 'networkidle' })
ok('a link with the selection rebuilds the same view', (await count(p)) === chestDb.length)

// 3. Rear muscle, turning the figure, combining.
await p.getByRole('button', { name: 'Reset all' }).click()
await p.getByRole('button', { name: 'Back', exact: true }).click()
await tap(p, 'lats')
ok('a rear muscle selects on the back view', (await p.locator('.mlib-head h2').innerText()) === 'Lats exercises')
await p.getByRole('button', { name: 'Front', exact: true }).click()
ok('turning to the front keeps the selection, named', (await p.locator('.mlib-other').innerText()).includes('Lats') && await p.locator('.mlib-chips .mchip', { hasText: 'Lats' }).isVisible())
await tap(p, 'chest')
ok('single mode replaces lats with chest', (await p.locator('.mlib-chips .mchip').count()) === 1 && (await p.locator('.mlib-head h2').innerText()) === 'Chest exercises')
await tap(p, 'chest')
ok('tapping the selected group again clears it', (await p.locator('.mlib-chips .mchip').count()) === 0 && (await count(p)) === all.length)
await p.getByLabel('Combine').check()
await tap(p, 'chest');
await p.getByRole('button', { name: 'Back', exact: true }).click(); await tap(p, 'triceps')
const union = all.filter((r) => { const t = targetsOf(r); return ['chest', 'triceps'].some((m) => t.primary === m || t.secondary.includes(m)) })
const names = await p.evaluate(() => [...document.querySelectorAll('.mlib-row strong')].map((x) => x.textContent))
ok('combined groups show ANY match', (await count(p)) === union.length, `${await count(p)} vs ${union.length}`)
ok('heading names both groups', (await p.locator('.mlib-head h2').innerText()) === 'Chest and triceps exercises')
ok('no exercise is listed twice', new Set(names).size === names.length)
await p.screenshot({ path: `${shots}/mm-04-combined-back.png` })

// 4. Supporting targets and zero results.
await p.getByRole('button', { name: 'Reset all' }).click()
await p.getByRole('button', { name: 'Front', exact: true }).click()
await tap(p, 'chest')
await p.locator('select').nth(1).selectOption('primary')
const prim = all.filter((r) => targetsOf(r).primary === 'chest').length
ok('"Main target only" drops supporting matches', (await count(p)) === prim && (await p.locator('.tg.sec').count()) === 0, `${await count(p)} vs ${prim}`)
await p.locator('select').nth(1).selectOption('any')
const sec = chestAny.find((r) => targetsOf(r).primary !== 'chest')
await p.locator('.mlib-search input').fill(sec.name); await p.locator('.mlib-row', { hasText: sec.name }).first().waitFor()
ok('supporting matches are labelled', (await p.locator('.mlib-row', { hasText: sec.name }).first().locator('.tg.sec').count()) === 1, sec.name)
await p.locator('.mlib-search input').fill('qqqzzz'); await p.locator('.mlib-zero').waitFor()
ok('zero results explain and offer ways out', (await p.locator('.mlib-zero').isVisible()) && (await p.locator('.mlib-zero button', { hasText: 'Clear the search' }).count()) === 1)
await p.locator('.mlib-zero button', { hasText: 'Clear the search' }).click(); await p.locator('.mlib-row').first().waitFor()
ok('widening restores results', (await count(p)) === chestAny.length)
await p.locator('.mlib-search input').fill('pecs')
await p.getByRole('button', { name: /Show chest on the map/ }).waitFor({ state: 'hidden', timeout: 2000 }).catch(() => {})
await p.getByRole('button', { name: 'Reset all' }).click()
await p.locator('.mlib-search input').fill('pecs')
ok('an alias in search offers the muscle', await p.getByRole('button', { name: 'Show chest on the map' }).isVisible())
await p.getByRole('button', { name: 'Show chest on the map' }).click()
ok('choosing it selects chest', (await p.locator('.mlib-head h2').innerText()) === 'Chest exercises')

// 5. Rapid changes: the last choice always wins.
await p.getByRole('button', { name: 'Reset all' }).click()
await p.getByLabel('Combine').uncheck()
for (const m of ['chest', 'core', 'quads', 'biceps', 'shoulders']) await tap(p, m, { delay: 0 })
ok('after rapid taps the latest selection shows', (await p.locator('.mlib-head h2').innerText()) === 'Shoulders exercises' && (await count(p)) === all.filter((r) => { const t = targetsOf(r); return t.primary === 'shoulders' || t.secondary.includes('shoulders') }).length)

// 6. Keyboard only, and the text list mirrors the map.
await p.getByRole('button', { name: 'Reset all' }).click()
await region(p, 'chest').focus(); await p.keyboard.press('Enter')
ok('Enter on a focused region selects it', (await region(p, 'chest').getAttribute('aria-checked')) === 'true')
await p.keyboard.press('Space')
ok('Space clears it again', (await region(p, 'chest').getAttribute('aria-checked')) === 'false')
await p.locator('.mlib-groups summary').click()
await p.locator('.mlib-gchk', { hasText: 'Glutes' }).locator('input').check()
await p.getByRole('button', { name: 'Back', exact: true }).click()
ok('the text list selects on the map', (await region(p, 'glutes').getAttribute('aria-checked')) === 'true')
await tap(p, 'glutes')
ok('the map clears the text list', !(await p.locator('.mlib-gchk', { hasText: 'Glutes' }).locator('input').isChecked()))
ok('result count is announced politely', (await p.locator('.mlib-count').getAttribute('aria-live')) === 'polite')
ok('regions have names for screen readers', (await p.locator('.mlib-figwrap g[role=checkbox][aria-label]').count()) >= 10)

// 7. Phone: count and first match visible after a tap, map can fold away, dark theme.
const ph = await session({ width: 390, height: 844 })
await ph.goto(`${B}/c/${ws}/train/library`, { waitUntil: 'networkidle' })
await ph.screenshot({ path: `${shots}/mm-05-phone.png` })
await tap(ph, 'chest')
ok('phone shows the count in view after a tap', await ph.locator('.mlib-count').isVisible() && (await ph.locator('.mlib-count').boundingBox()).y < 844)
ok('phone offers "View N exercises"', await ph.getByRole('button', { name: /View \d+ exercises/ }).isVisible())
await ph.screenshot({ path: `${shots}/mm-06-phone-chest.png` })
await ph.getByRole('button', { name: 'Hide map' }).click()
ok('the map folds away and the selection stays visible', !(await ph.locator('.mlib-figwrap').isVisible()) && await ph.locator('.mlib-chips .mchip', { hasText: 'Chest' }).isVisible())
const overflow = await ph.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
ok('no sideways scroll on a phone', overflow <= 0, String(overflow))
const dk = await session({ width: 390, height: 844 }, 'dark')
await dk.goto(`${B}/c/${ws}/train/library?m=glutes&v=back`, { waitUntil: 'networkidle' })
await dk.screenshot({ path: `${shots}/mm-07-phone-dark-glutes.png` })
ok('dark theme renders the selection', (await region(dk, 'glutes').getAttribute('class')).includes('is-on'))
const t360 = await session({ width: 360, height: 740 })
await t360.goto(`${B}/c/${ws}/train/library?m=chest`, { waitUntil: 'networkidle' })
ok('360px has no sideways scroll', (await t360.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0)

// 8. The exercise page is read-only and never shows another workspace's exercise.
if (other) {
  const sid = (await db.query(`select id from public.exercises where name = 'Zz other coach chest secret'`)).rows[0].id
  const r = await ph.goto(`${B}/c/${ws}/train/library/${sid}`, { waitUntil: 'networkidle' })
  ok('another coach\'s exercise page is not found', (await ph.locator('h1').innerText()).includes('Not found') || r.status() === 404)
}

ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close(); await db.end()
console.log(results.join('\n'))
console.log(`${results.filter((r) => r.startsWith('PASS')).length}/${results.length} passed`)
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
