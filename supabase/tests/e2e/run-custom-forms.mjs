// The coach's own forms and the documents on the intake (migration 0052), in a real browser: make a form with free
// text, publish, send, answer, read; attach documents, answer the intake, and check the email that goes out.
// Needs the same email settings as run-emails.mjs (CRON_SECRET, a captured Resend, the job_tokens digest). Run after
// reset.sh. Invented people only. SHOTS=<dir> saves screenshots.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
import { startCheckin } from './phone.mjs'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000', SHOTS = process.env.SHOTS, wait = (ms) => new Promise((r) => setTimeout(r, ms))
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const results = [], errors = [], ok = (n, c, x = '') => results.push(`${c ? 'PASS' : 'FAIL'} ${n}${x && !c ? ' — ' + x : ''}`)
const browser = await chromium.launch()
const page = async (who, width = 1280, scheme = 'light') => {
  const c = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true })
  await c.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await c.newPage(); p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`${who} console: ${m.text()}`) })
  return p
}
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }) }
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
const sees = (l, t = 10000) => l.first().waitFor({ timeout: t }).then(() => true, () => false)
const sent = () => (fs.existsSync('/tmp/sent.jsonl') ? fs.readFileSync('/tmp/sent.jsonl', 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
const job = async () => { const r = await fetch(`${B}/api/jobs/email?run=waiting`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } }); if (!r.ok) throw new Error(`job ${r.status}`) }
const idOf = async (n) => (await db.query('select id from public.client_profiles where workspace_id = $1 and display_name = $2', [ws, n])).rows[0].id
const avery = await idOf('Avery Example')

// 1. A new form from the "New form" tab, free text first.
const q = await page('coach')
await q.goto(`${B}/coach/${ws}/forms`, { waitUntil: 'networkidle' })
const tabs = q.getByRole('navigation', { name: 'Which form' })
ok('New form sits beside the two standard forms', (await tabs.getByRole('link').allInnerTexts()).map((s) => s.trim()).join('|') === 'Weekly check-in|New client intake|New form')
ok('the old "not available yet" note is gone', !(await q.getByText(/Free-text answers/).count()))
await shot(q, 'f1-forms')
await tabs.getByRole('link', { name: 'New form' }).click(); await q.waitForURL(/form=new/)
await q.getByLabel('Form name').fill('Injury report')
await q.getByLabel('Question 1 wording').fill('What happened?')
ok('a new form starts with a free text question', await q.locator('.qcard').first().getByLabel('Answer type').inputValue() === 'text' && await q.locator('.preview textarea').isVisible())
await q.getByRole('button', { name: '+ Add question' }).click()
await q.getByLabel('Question 2 wording').fill('Can you still train?')
await q.locator('.qcard').nth(1).getByLabel('Answer type').selectOption('yesno')
await q.getByRole('button', { name: '+ Add free text question' }).click()
await q.getByLabel('Question 3 wording').fill('Anything else?')
await q.locator('.qcard').nth(2).getByLabel('Required').uncheck()
await q.getByRole('button', { name: 'Save draft' }).click()
await q.waitForURL(/form=[0-9a-f-]{36}/)
ok('the draft opens on its own tab and can’t be sent yet', await sees(tabs.getByRole('link', { name: 'Injury report' })) && await sees(q.getByText('Not published yet')) && !(await q.getByRole('heading', { name: 'Send to clients' }).count()))
await q.getByRole('button', { name: 'Publish form' }).click()
ok('publishing opens the send panel', await sees(q.getByRole('heading', { name: 'Send to clients' })))

// 2. Send it to one client.
await q.getByLabel('Search clients').fill('aver')
await q.locator('.sendlist').getByText('Avery Example').click()
await shot(q, 'f2-send')
await q.getByRole('button', { name: 'Send to 1 client' }).click()
ok('it shows as sent and can’t be sent twice', await sees(q.locator('.respwait', { hasText: 'Avery Example' })) && await q.getByRole('checkbox', { name: /Avery Example/ }).isDisabled())
await job()
const mail = sent().find((m) => /sent you a form/.test(m.subject))
ok('the client is emailed a link to the form, not its questions', !!mail && !/What happened/.test(JSON.stringify(mail)) && /\/c\/[0-9a-f-]+\/forms\/[0-9a-f-]+/.test(mail.text), JSON.stringify(sent().map((m) => m.subject)))

// 3. The client answers on a phone.
const p = await page('avery', 390)
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
ok('Today shows the form', await sees(p.getByText('Injury report.')))
await shot(p, 'f3-today')
await p.getByText('Injury report.').click(); await p.waitForURL(/\/forms\//)
await p.getByRole('button', { name: 'Send to my coach' }).click()
ok('required questions are asked for', await sees(p.getByText('2 left')))
await p.getByRole('textbox', { name: 'What happened?' }).fill('Twisted my ankle.\nIt is <b>swollen</b> today.')
await p.locator('fieldset', { hasText: 'Can you still train?' }).getByText('No', { exact: true }).click()
ok('the form fits a phone', await fits(p)); await shot(p, 'f4-answer')
await p.getByRole('button', { name: 'Send to my coach' }).click()
ok('it reads back what they wrote', await sees(p.getByText('your coach has your answers')) && await p.getByText('It is <b>swollen</b> today.').isVisible())
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
ok('and leaves Today', !(await p.getByText('Injury report.').count()))
await p.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' })
ok('but stays under Check-in', await sees(p.getByText('You answered this on')))

// 4. The coach reads it, from the alert, the form and the profile.
await q.goto(`${B}/coach/${ws}/alerts`, { waitUntil: 'networkidle' })
await q.getByRole('button', { name: /^Open: Avery Example answered Injury report/ }).click(); await q.waitForURL(/tab=checkins/)
await q.locator('#forms summary').click()
ok('the profile shows the answers with their line breaks', await q.locator('#forms dd').first().evaluate((e) => e.innerText.includes('Twisted my ankle.\nIt is <b>swollen</b> today.')))
await shot(q, 'f5-profile')
await q.goto(`${B}/coach/${ws}/forms`, { waitUntil: 'networkidle' })
await tabs.getByRole('link', { name: 'Injury report' }).click()
await sees(q.locator('.responses summary'))
ok('the form counts the answer', await sees(q.locator('.card.mini', { hasText: 'Answers' }).getByText('1', { exact: true })))
ok('strangers can’t open a client’s form', await (async () => { const o = await page('blake'); await o.goto(mail.text.match(/http\S+\/forms\/\S+/)[0]); return await sees(o.getByText(/isn’t here any more|Not found/)) })())

// 5. Send again, withdraw, then remove the form. Past answers stay.
await q.locator('.sendlist').getByText('Avery Example').click()
await q.getByRole('button', { name: 'Send to 1 client' }).click()
await q.getByRole('button', { name: /Withdraw the form from Avery/ }).click()
ok('an unanswered form can be taken back', await q.locator('.respwait').waitFor({ state: 'detached', timeout: 10000 }).then(() => true, () => false))
await q.getByRole('button', { name: 'Remove this form' }).click()
await q.getByRole('button', { name: 'Remove form' }).click()
await q.waitForURL(/\/forms$/)
ok('removing it takes its tab away and keeps the answers', await tabs.getByRole('link', { name: 'Injury report' }).waitFor({ state: 'detached', timeout: 10000 }).then(() => true, () => false)
  && (await db.query('select count(*)::int n from public.form_answers')).rows[0].n === 2)

// 6. Free text on the weekly check-in.
await q.goto(`${B}/coach/${ws}/forms`, { waitUntil: 'networkidle' })
await q.getByRole('button', { name: '+ Add free text question' }).click()
const last = await q.locator('.qcard').count()
await q.getByLabel(`Question ${last} wording`).fill('How was your week, in your own words?')
await q.getByRole('button', { name: /^Publish/ }).click()
await sees(q.getByText('Published. Clients see this form'))
await p.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' }); await startCheckin(p)
for (const f of await p.locator('form fieldset').all()) { if (await f.locator('textarea').count()) await f.locator('textarea').fill('Busy but good.'); else if (await f.locator('input[type=number]').count()) await f.locator('input[type=number]').fill('3'); else await f.locator('label').first().click() }
await p.getByRole('button', { name: 'Send to my coach' }).click()
await sees(p.getByText(/Your check-in is with your coach|is done/))
const ck = (await db.query('select c.id from public.weekly_checkins c join public.checkin_answers a on a.checkin_id = c.id where c.client_id = $1 and a.text_value = $2', [avery, 'Busy but good.'])).rows[0]
ok('the weekly check-in takes free text', !!ck)
if (ck) { await q.goto(`${B}/coach/${ws}/review/${ck.id}`, { waitUntil: 'networkidle' }); ok('and the review shows it', await sees(q.locator('.answers').getByText('Busy but good.'))) }

// 7. Documents on the intake.
await q.goto(`${B}/coach/${ws}/forms?form=intake`, { waitUntil: 'networkidle' })
const files = q.locator('.attach input[type=file]')
await files.setInputFiles({ name: 'setup.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') })
ok('a program can’t be attached', await sees(q.getByText(/isn't a kind of file/)))
const pdf = Buffer.from('%PDF-1.4\n% Invented welcome pack\n%%EOF\n')
await files.setInputFiles([{ name: 'Welcome pack.pdf', mimeType: 'application/pdf', buffer: pdf }, { name: 'Food swaps.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK invented') }])
ok('two documents are attached at once', await sees(q.locator('.filelist').getByText('Food swaps.docx'), 20000) && await q.locator('.filelist li').count() === 2, await q.locator('.attach').innerText())
await q.locator('.attach').scrollIntoViewIfNeeded(); await shot(q, 'f6-attachments')
await files.setInputFiles({ name: 'Old.txt', mimeType: 'text/plain', buffer: Buffer.from('old') })
await sees(q.getByRole('button', { name: 'Remove Old.txt' }))
await q.getByRole('button', { name: 'Remove Old.txt' }).click()
ok('a document can be removed', await q.getByText('Old.txt', { exact: true }).waitFor({ state: 'detached', timeout: 10000 }).then(() => true, () => false)
  && (await db.query("select count(*)::int n from storage.objects where bucket_id = 'intake-files'")).rows[0].n === 2)
const fileId = (await db.query("select id from public.intake_files where name = 'Welcome pack.pdf'")).rows[0]?.id
ok('a client can’t have a document before they finish', (await p.request.get(`${B}/intake-file/${ws}/${fileId}`)).status() === 404)

// 8. The client finishes the intake: the documents arrive by email and stay in the portal.
await p.goto(`${B}/c/${ws}/intake`, { waitUntil: 'networkidle' })
for (const f of await p.locator('form fieldset').all()) { if (await f.locator('input[type=number]').count()) await f.locator('input[type=number]').fill('3'); else if (await f.locator('textarea').count()) await f.locator('textarea').fill('Nothing to add.'); else await f.locator('label').first().click() }
await p.getByRole('button', { name: 'Send my answers' }).click()
await p.waitForURL(/intake=done/)
await wait(31000); await job()
const docs = sent().filter((m) => /has sent you 2 documents/.test(m.subject))
ok('one email carries both documents', docs.length === 1 && docs[0].attachments?.length === 2, JSON.stringify(sent().map((m) => m.subject)))
ok('the PDF arrives exactly as uploaded', docs[0]?.attachments?.find((a) => a.filename === 'Welcome pack.pdf')?.content === pdf.toString('base64'))
await p.goto(`${B}/c/${ws}/intake`, { waitUntil: 'networkidle' })
ok('the portal lists them too', await p.locator('.filelist li').count() === 2 && await fits(p)); await shot(p, 'f7-documents')
const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }).catch(() => null), p.getByRole('link', { name: 'Welcome pack.pdf' }).click()])
const got = await p.request.get(`${B}/intake-file/${ws}/${fileId}`)
ok('and they download', got.status() === 200 && Buffer.compare(await got.body(), pdf) === 0, String(!!dl))
ok('nobody else can download them', (await (await page('blake')).request.get(`${B}/intake-file/${ws}/${fileId}`)).status() === 404 && (await (await page('other')).request.get(`${B}/intake-file/${ws}/${fileId}`)).status() === 404)

// 9. Phones and dark mode.
const bad = []
for (const [w, s] of [[360, 'light'], [768, 'dark']]) for (const f of ['new', 'intake']) { const o = await page('coach', w, s); await o.goto(`${B}/coach/${ws}/forms?form=${f}`, { waitUntil: 'networkidle' }); if (!(await fits(o))) bad.push(`${f} ${w}`); if (w === 360) await shot(o, `f8-${f}-360`); await o.context().close() }
ok('the forms pages fit phones and tablets', !bad.length, bad.join(', '))
// A 404 logged by the browser for a page that is meant to be missing isn't a fault.
const real = errors.filter((e) => !/status of 404/.test(e))
ok('no page errors', !real.length, real.slice(0, 3).join(' | '))
console.log(results.join('\n')); console.log(results.some((r) => r.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close(); await db.end()
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
