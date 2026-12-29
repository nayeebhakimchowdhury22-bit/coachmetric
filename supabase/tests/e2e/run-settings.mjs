// CM19 profile, branding and preferences in a real browser. Run after reset.sh.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
import { brandTheme, phoneAccent } from '../../../lib/app/brand.ts'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const B = 'http://localhost:3000'
const shots = '/mnt/project-files/coachmetric/redesign'
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e', max: 2 })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const row = async () => (await db.query('select * from public.workspaces where id = $1', [ws])).rows[0]
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`

const browser = await chromium.launch()
const open = async (who, viewport, opts = {}) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: opts.scale ?? 1, colorScheme: opts.scheme ?? 'light' })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`))
  // Going offline on purpose (step 6) logs a failed request; anything else is a real error.
  p.on('console', (m) => { if (m.type() === 'error' && !opts.quiet && !m.text().includes('ERR_INTERNET_DISCONNECTED')) errors.push(`${who} console: ${m.text()}`) })
  return p
}
// The colour var(--em) resolves to inside the app frame (light-dark() follows the page's colour scheme).
const accent = (p) => p.evaluate(() => { const s = document.createElement('span'); s.style.color = 'var(--em)'; document.querySelector('main').append(s); const c = getComputedStyle(s).color; s.remove(); return c })
const saved = (p) => p.getByText(/All changes saved at/).waitFor({ timeout: 8000 }).then(() => true, () => false)

// 1. Settings is in the coach menu and has three sections.
const q = await open('coach', { width: 1280, height: 900 }, { scale: 2 })
await q.goto(`${B}/coach/${ws}`, { waitUntil: 'networkidle' })
await q.getByRole('link', { name: 'Settings' }).click()
await q.waitForURL(/\/settings$/); await q.locator('main h2').first().waitFor()
ok('Settings page has Profile, Sign-in, Preferences, Nutrition, Emails, Messages, AI assistance, Logo and Branding', (await q.locator('main h2').allInnerTexts()).join('|') === 'Profile|Sign-in|Preferences|Nutrition|Emails to you|Messages|AI assistance|Logo and app icon|Branding', (await q.locator('main h2').allInnerTexts()).join('|'))

// 2. Profile saves only on Save, and the business name appears in the frame.
await q.getByRole('textbox', { name: 'Business name (optional)' }).fill('Northside Strength')
await q.getByLabel('Time zone').selectOption('America/New_York')
ok('changing the time zone explains that history keeps its dates', await q.getByText('Past check-ins, logs and planned sessions keep the dates').isVisible())
ok('nothing saved before Save', (await row()).business_name === null)
await q.getByRole('button', { name: 'Save profile' }).click()
await q.getByText('Profile saved.').waitFor()
let w = await row()
ok('profile saved explicitly', w.business_name === 'Northside Strength' && w.time_zone === 'America/New_York', `${w.business_name} ${w.time_zone}`)
await q.reload({ waitUntil: 'networkidle' })
ok('sidebar shows the business name', (await q.locator('.side .metext > span').innerText()) === 'Northside Strength')

// 3. Branding autosaves with a visible state.
const rev0 = w.brand_revision
await q.getByRole('button', { name: 'Use #1e3a8a' }).click()
ok('autosave shows saved', await saved(q))
w = await row()
ok('brand colour stored with a new revision', w.brand_color === '#1e3a8a' && w.brand_revision === rev0 + 1, `${w.brand_color} r${w.brand_revision}`)

// 4. A hex that isn't one is flagged and not saved.
await q.getByLabel('Brand colour as hex').fill('#zz')
ok('invalid hex is flagged', (await q.getByLabel('Brand colour as hex').getAttribute('aria-invalid')) === 'true' && await q.getByText('Use a hex colour such as #1e3a8a.').isVisible())
await q.waitForTimeout(900)
ok('invalid hex is not saved', (await row()).brand_color === '#1e3a8a')

// 5. A pale colour shows its ratio and the readable shade used instead.
await q.getByLabel('Brand colour as hex').fill('#facc15')
await saved(q)
const table = await q.locator('table.contrast').innerText()
const t = brandTheme('#facc15')
ok('contrast table shows ratios and the fallback', table.includes('Below 4.5:1') && table.includes(t.light.link) && /\d\.\d:1/.test(table), t.light.link)

// 6. Losing the connection leaves a clear failure with Retry; Retry saves.
await q.context().setOffline(true)
await q.getByRole('button', { name: 'Use #7c3aed' }).click()
const failed = await q.getByText(/^Not saved:/).waitFor({ timeout: 8000 }).then(() => true, () => false)
ok('offline save fails visibly with Retry', failed && await q.getByRole('button', { name: 'Retry' }).isVisible())
ok('nothing changed while offline', (await row()).brand_color === '#facc15')
await q.context().setOffline(false)
await q.getByRole('button', { name: 'Retry' }).click()
ok('Retry saves the change', await saved(q) && (await row()).brand_color === '#7c3aed')

// 7. A second tab that saved first makes this one stop and ask for a reload.
const q2 = await open('coach', { width: 1280, height: 900 })
await q2.goto(`${B}/coach/${ws}/settings`, { waitUntil: 'networkidle' })
await q2.getByRole('button', { name: 'Use #0f766e' }).click()
await saved(q2)
await q.getByRole('button', { name: 'Use #be123c' }).click()
const conflict = await q.getByText(/changed in another tab/).waitFor({ timeout: 8000 }).then(() => true, () => false)
ok('older tab is told to reload, not overwritten', conflict && (await row()).brand_color === '#0f766e')
await q.getByRole('button', { name: 'Reload' }).click()
await q.waitForLoadState('networkidle')

// 8. Dark accent, dashboard opt-in and invitation settings.
await q.getByRole('button', { name: 'Use #1e3a8a' }).click()
await saved(q)
await q.getByLabel('Choose my own accent for dark mode').check()
await q.getByLabel('Dark-mode accent as hex').fill('#93c5fd')
await q.getByLabel('Use my brand on my own dashboard too').check()
await q.getByLabel('Let clients reply to invitation emails').check()
await saved(q)
w = await row()
ok('dark accent, dashboard and reply-to saved', w.dark_accent === '#93c5fd' && w.brand_on_dashboard && w.invite_reply_to, JSON.stringify([w.dark_accent, w.brand_on_dashboard, w.invite_reply_to]))
const mailDoc = () => q.locator('iframe.mailframe').getAttribute('srcdoc')
const mail = (await q.locator('figure.mailpv').innerText()) + (await mailDoc())
ok('invite preview shows business, reply-to and the reply note', mail.includes('Northside Strength invited you to CoachMetric') && mail.includes('e2e-coach@example.com') && mail.includes('You can reply to this email to reach Northside Strength.'))
ok('invite preview uses the brand colour', mail.includes('background-color:#1e3a8a'))
await q.getByLabel('Plain CoachMetric style').check()
await saved(q)
ok('plain style drops the brand colour', !(await mailDoc()).includes('#1e3a8a') && (await row()).invite_theme === 'plain')
await q.getByLabel('Your brand colour and logo, under the CoachMetric logo').check()
await saved(q)
ok('previews render light and dark', (await q.locator('figure.bpv').count()) === 2)
ok('light preview and dark preview differ', await q.locator('figure.bpv').nth(0).locator('.bpv-link').evaluate((e) => getComputedStyle(e).color) !== await q.locator('figure.bpv').nth(1).locator('.bpv-link').evaluate((e) => getComputedStyle(e).color))
await q.reload({ waitUntil: 'networkidle' })
ok('coach dashboard uses the brand once opted in', (await accent(q)) === rgb('#1e3a8a'))
await q.locator('section[aria-labelledby=s-brand]').screenshot({ path: `${shots}/41-settings-branding.png` })

// 9. The client sees the business identity and brand, in both themes, after a reload.
for (const scheme of ['light', 'dark']) {
  const c = await open('avery', { width: 390, height: 844 }, { scale: 2, scheme })
  await c.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
  await c.reload({ waitUntil: 'networkidle' })
  await c.locator('.tb-phone[popovertarget=cm-account]').click()
  ok(`client ${scheme}: business name in the account menu`, (await c.locator('#cm-account .accthead small').innerText()).startsWith('Northside Strength'))
  await c.keyboard.press('Escape')
  ok(`client ${scheme}: accent follows the brand`, (await accent(c)) === rgb(phoneAccent(scheme, scheme === 'light' ? '#1e3a8a' : '#93c5fd').accent), await accent(c))
  ok(`client ${scheme}: page fits the phone`, await c.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await c.screenshot({ path: `${shots}/${scheme === 'light' ? 42 : 43}-client-branded-${scheme}.png` })
  await c.context().close()
}

// 10. Units default new programme loads.
await q.getByLabel('Imperial (lb)').check()
await q.getByRole('button', { name: 'Save preferences' }).click()
await q.getByText('Preferences saved.').waitFor()
await q.goto(`${B}/coach/${ws}/programmes/new`, { waitUntil: 'networkidle' })
await q.getByRole('button', { name: /Add exercise/ }).first().click().catch(() => {})
const unit = await q.locator('select[aria-label^="Load unit for"]').first().inputValue().catch(() => '')
ok('new programme loads start in lb after choosing imperial', unit === 'lb', unit)

// 11. Another business keeps its own look and cannot open these settings.
const o = await open('other', { width: 1280, height: 900 }, { quiet: true })
const otherWs = (await db.query("select id from public.workspaces where name = 'Other Coaching Co'")).rows[0].id
await o.goto(`${B}/coach/${otherWs}`, { waitUntil: 'networkidle' })
ok('other business keeps the default look', (await o.locator('.app').getAttribute('style')) === null && (await accent(o)) === rgb('#047857'))
await o.goto(`${B}/coach/${ws}/settings`, { waitUntil: 'networkidle' })
ok('other coach cannot open these settings', await o.getByRole('heading', { name: 'Not found' }).isVisible())

// 12. Phone layout.
const ph = await open('coach', { width: 390, height: 844 }, { scale: 2 })
await ph.goto(`${B}/coach/${ws}/settings`, { waitUntil: 'networkidle' })
ok('settings fit a phone', await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
await ph.locator('section[aria-labelledby=s-brand]').screenshot({ path: `${shots}/44-settings-phone.png` })

await browser.close(); await db.end()
console.log(results.join('\n')); console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
process.exit(results.some((x) => x.startsWith('FAIL')) || errors.length ? 1 : 0)
