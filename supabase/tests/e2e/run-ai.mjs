// AI-assisted coaching in a real browser (acceptance flow). Run after reset.sh and seed-ai.mjs, with stub-ai.mjs on
// 54340 and the app started with AI_PROVIDER=anthropic, ANTHROPIC_API_KEY=<any>, AI_PROVIDER_BASE=http://127.0.0.1:54340,
// AI_TIMEOUT_MS=4000 and CRON_SECRET. Invented people only; the stub never calls out.
// 1. Switched off: no entry points anywhere and no provider calls. 2. Switched on in Settings. 3. Today: Check now,
// Needs review lists the adherence drop, plateau and overdue check-ins; snooze one. 4. Weekly summary worded by the
// stub, then fallbacks for a wrong figure, malformed reply, timeout and rate limit. 5. Questions. 6. Training: plateau
// and programme suggestions, programme unchanged. 7. Draft reply inserted, confirmation required, sent once, client
// sees it. 8. Nightly job. 9. No client names reached the provider. 10. Switched off again.
// SHOTS=<dir> saves before/after screenshots at 390/768/1440 in both themes.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'

const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000', STUB = 'http://127.0.0.1:54340'
const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const stub = (path) => fetch(STUB + path).then((r) => r.json())
const browser = await chromium.launch()
const page = async (who, vp = { width: 1440, height: 900 }, scheme = 'light') => {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1 })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`) })
  return p
}
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
const one = (sql, params) => db.query(sql, params).then((r) => r.rows[0])
const avery = (await one("select id from public.client_profiles where workspace_id = $1 and display_name = 'Avery Example'", [ws])).id
const blake = (await one("select id from public.client_profiles where workspace_id = $1 and display_name = 'Blake Example'", [ws])).id
const checkin = (await one('select id from public.weekly_checkins where client_id = $1 order by week_start desc limit 1', [avery])).id
const URLS = { today: `/coach/${ws}`, clients: `/coach/${ws}/clients`, overview: `/coach/${ws}/clients/${avery}`, training: `/coach/${ws}/clients/${avery}?tab=training`, review: `/coach/${ws}/review/${checkin}` }
const go = async (p, path) => { await p.goto(B + path, { waitUntil: 'networkidle' }); await p.waitForTimeout(150) }
async function shots(tag) {
  if (!SHOTS) return
  for (const scheme of ['light', 'dark']) for (const width of [390, 768, 1440]) {
    const p = await page('coach', { width, height: width === 390 ? 844 : 1000 }, scheme)
    for (const [k, path] of Object.entries(URLS)) {
      await go(p, k === 'today' && tag === 'on' ? `${path}?attn=review` : path)
      await p.screenshot({ path: `${SHOTS}/${tag}-${k}-${width}-${scheme}.png`, fullPage: true })
    }
    await p.context().close()
  }
}
const programme = () => one("select count(*)::int n, string_agg(se.rep_low || '-' || se.rep_high || ':' || coalesce(se.start_kg, 0), ',' order by se.id) sig from public.session_exercises se join public.programme_sessions ps on ps.id = se.session_id join public.programme_versions v on v.id = ps.version_id join public.programmes pr on pr.id = v.programme_id where pr.workspace_id = $1 and pr.name = 'Strength block'", [ws])
const before = await programme()
await stub('/__reset'); await stub('/__mode?m=ok')

// 1. Off: the approved baseline, untouched.
const p = await page('coach')
await go(p, URLS.today)
ok('off: Today has no Needs review filter', (await p.getByRole('link', { name: /Needs review/ }).count()) === 0)
await go(p, URLS.clients)
ok('off: Clients has no question box', (await p.getByText('Ask about my clients').count()) === 0)
await go(p, URLS.overview)
ok('off: client record has no weekly summary', (await p.locator('[data-ai]').count()) === 0)
await go(p, URLS.training)
ok('off: Training has no plateau or programme review', (await p.locator('#ai-plateau, #ai-review').count()) === 0)
await go(p, URLS.review)
ok('off: review has no personal note or draft', (await p.getByText('Personal note').count()) === 0 && (await p.getByRole('button', { name: 'Draft reply' }).count()) === 0)
ok('off: send button keeps its old label', (await p.getByRole('button', { name: 'Send to client' }).count()) === 1)
const pc = await page('avery', { width: 390, height: 844 })
await go(pc, `/c/${ws}/checkin`)
ok('client side shows nothing about AI', !(await pc.locator('body').innerText()).match(/\bAI\b|summary|plateau/i))
ok('off: no provider calls', (await stub('/__calls')).length === 0)
await shots('off')

// 2. Switch on in Settings.
await go(p, `/coach/${ws}/settings`)
const box = p.getByLabel('Turn on AI assistance for this workspace')
ok('settings: AI section is there and off', (await box.count()) === 1 && !(await box.isChecked()))
ok('settings: says which wording is in use', (await p.locator('#ai-provider').innerText()).includes('AI model'))
await box.check()
await p.getByRole('button', { name: 'Save AI settings' }).click()
await p.getByText(/AI settings saved/).waitFor({ timeout: 10000 })
ok('settings: saved as on', (await one('select enabled from public.ai_settings where workspace_id = $1', [ws]))?.enabled === true)

// 3. Today: Needs review.
await go(p, URLS.today)
await p.getByRole('link', { name: /Needs review/ }).click()
await p.waitForURL(/attn=review/)
ok('today: not checked yet before the first run', (await p.getByText('Not checked yet').count()) >= 1)
await p.getByRole('button', { name: 'Check now' }).click()
await p.getByText(/Checked 2 clients/).waitFor({ timeout: 20000 })
await p.waitForTimeout(800)
const review = await p.locator('ul.aisig').innerText().catch(() => '')
ok('today: adherence drop with fractions and percentages', /Planned sessions logged down 75 points/.test(review) && /4\/4 \(100%\) to 1\/4 \(25%\)/.test(review), review.slice(0, 200))
ok('today: possible plateau on back squat', /Possible plateau: Back squat/.test(review))
ok('today: overdue check-ins, waiting on the client', /Two weekly check-ins overdue/.test(review) && /Awaiting client/.test(review))
ok('today: says plateau is not injury', /nothing about overtraining or injury/.test(review))
ok('today: signals have evidence links', (await p.locator('ul.aisig a[href*="tab=training"]').count()) >= 1)
const n0 = (await one("select count(*)::int n from public.ai_signals where workspace_id = $1", [ws])).n
await p.getByRole('button', { name: 'Check now' }).click()
await p.waitForTimeout(2500)
ok('today: checking again makes no duplicates', (await one("select count(*)::int n from public.ai_signals where workspace_id = $1", [ws])).n === n0)
await p.getByRole('button', { name: /^Snooze for a week: Two weekly check-ins overdue, Blake Example/ }).click()
await p.waitForTimeout(1500)
ok('today: a snoozed signal leaves the list', !(await p.locator('ul.aisig').innerText()).includes('Blake Example'))
ok('today: snooze is recorded, nothing sent', (await one("select status from public.ai_signals where client_id = $1", [blake])).status === 'snoozed'
  && (await one('select count(*)::int n from public.checkin_reviews r join public.weekly_checkins c on c.id = r.checkin_id where c.workspace_id = $1', [ws])).n === 0)
await p.setViewportSize({ width: 390, height: 844 })
ok('today: no sideways scroll at 390', await noOverflow(p))
await p.setViewportSize({ width: 1440, height: 900 })

// 4. Weekly summary.
await go(p, URLS.overview)
const sum = p.locator('#ai-summary')
ok('summary: shows on the client record when on', (await sum.count()) === 1)
await sum.getByRole('button', { name: /Summarise|Refresh/ }).click()
await sum.locator('.aimeta').waitFor({ timeout: 15000 })
let t = await sum.innerText()
ok('summary: worded by the provider, with model and source', /Worded by AI \(claude-opus-5-5\)/.test(t) && /Last updated/.test(t), t.slice(0, 160))
ok('summary: date range, win, change, ask, next', /Week:\s*14 Dec to 20 Dec/.test(t) && /Win:/.test(t) && /Change:/.test(t) && /Ask them:/.test(t) && /Next:/.test(t))
ok('summary: based on facts with links', (await sum.locator('details.aisrc a').count()) >= 1)
ok('summary: at most the word limit', (await one('select body from public.ai_summaries where client_id = $1', [avery])).body.split(/\s+/).length <= 120)
for (const [mode, re] of [['badnumber', /figure that is not in your records/], ['malformed', /not in the expected form/], ['ratelimit', /busy/], ['timeout', /too long/]]) {
  await stub(`/__mode?m=${mode}`)
  const t0 = Date.now()
  await sum.getByRole('button', { name: 'Refresh' }).click()
  await p.waitForFunction(() => !document.querySelector('#ai-summary button')?.textContent?.includes('Working'), null, { timeout: 25000 })
  t = await sum.innerText()
  ok(`summary: ${mode} falls back to the rules text`, /Written from your records by fixed rules/.test(t) && re.test(t), `${Date.now() - t0} ms`)
}
await stub('/__mode?m=ok')
ok('summary: one stored row for the week after five runs', (await one('select count(*)::int n from public.ai_summaries where client_id = $1', [avery])).n === 1)

// 5. Questions.
const askC = p.locator('[data-ai="ask"]')
await askC.locator('input, textarea').first().fill('Compare weight, steps and sleep over the last 4 weeks')
await askC.getByRole('button', { name: 'Ask' }).click()
await askC.getByText(/Period:/).waitFor({ timeout: 15000 })
t = await askC.innerText()
ok('ask (client): window, denominator and rows', /Period:/.test(t) && /Out of:/.test(t), t.slice(0, 200))
await go(p, URLS.clients)
await p.locator('summary', { hasText: 'Ask about my clients' }).click()
const askR = p.locator('[data-ai="ask"]')
await askR.locator('input, textarea').first().fill('Which clients trained below 70% of planned sessions in the last 14 days?')
await askR.getByRole('button', { name: 'Ask' }).click()
await askR.getByText(/Period:/).waitFor({ timeout: 15000 })
t = await askR.innerText()
ok('ask (roster): Avery listed with a link to the record', (await askR.locator(`a[href*="${avery}"]`).count()) >= 1 && /Avery Example/.test(t), t.slice(0, 200))
ok('ask (roster): Blake has no plan, so is not counted as missing', !/Blake Example/.test(await askR.locator('.ailist').innerText().catch(() => '')))
await askR.locator('input, textarea').first().fill('Who is owed a reply from me, like Avery Example?')
await askR.getByRole('button', { name: 'Ask' }).click()
await askR.getByText('Question read by AI; figures from your records').waitFor({ timeout: 15000 })
ok('ask (roster): wording the rules miss is read by the model, answered from records', /sent a check-in that still needs your feedback/.test(await askR.innerText()))
await askR.locator('input, textarea').first().fill('Who needs a new car?')
await askR.getByRole('button', { name: 'Ask' }).click()
await askR.getByText(/I can answer questions about/).waitFor({ timeout: 15000 })
ok('ask (roster): unsupported questions say so, no made-up answer', (await askR.locator('.ailist').count()) === 0)

// 6. Training.
await go(p, URLS.training)
const pl = await p.locator('#ai-plateau').innerText()
ok('training: back squat possible plateau, bench press progressing', /Back squat[\s\S]*Possible plateau/.test(pl) && /Bench press[\s\S]*Progressing/.test(pl), pl.slice(0, 200))
const rv = await p.locator('#ai-review').innerText()
ok('training: at most three suggestions, observed/check/consider/assess', (await p.locator('#ai-review .aisugg > li').count()) <= 3 && /Observed/.test(rv) && /Assess/.test(rv))
ok('training: Open programme goes to the programme', (await p.locator('#ai-review a', { hasText: 'Open programme' }).count()) >= 1)
ok('training: programme not changed by any of this', JSON.stringify(await programme()) === JSON.stringify(before))
await p.setViewportSize({ width: 390, height: 844 })
ok('training: no sideways scroll at 390', await noOverflow(p))
await p.setViewportSize({ width: 1440, height: 900 })

// 7. Draft reply.
await go(p, URLS.review)
ok('review: personal note section when on', (await p.getByText('Personal note').count()) === 1)
await p.getByRole('button', { name: 'Draft reply' }).click()
await p.locator('[data-ai="draft"] textarea, [data-ai="draft"] .aidrafttext').first().waitFor({ timeout: 15000 })
const draftText = await p.locator('[data-ai="draft"]').innerText()
ok('review: draft names the client, worded by AI', /Avery/.test(draftText) && /Worded by AI/.test(draftText))
await p.getByRole('button', { name: 'Warmer' }).click().catch(() => null)
await p.getByRole('button', { name: 'Insert draft' }).click()
const note = await p.getByLabel('Your note to Avery').inputValue()
ok('review: inserted into the note, editable', note.startsWith('Hi Avery'))
await p.getByLabel('Your note to Avery').fill(note + ' See you Thursday.')
ok('review: nothing sent by drafting or inserting', (await one('select count(*)::int n from public.checkin_reviews where checkin_id = $1', [checkin])).n === 0)
await p.getByRole('button', { name: 'Send to Avery' }).click()
await p.getByText(/Tick the box to confirm/).waitFor({ timeout: 5000 }).catch(() => null)
ok('review: send needs the confirmation box after inserting a draft', (await p.getByText(/Tick the box to confirm/).count()) === 1
  && (await one('select count(*)::int n from public.checkin_reviews where checkin_id = $1', [checkin])).n === 0)
await p.getByLabel(/I have read this note and it is right for Avery Example/).check()
await Promise.all([p.getByRole('button', { name: 'Send to Avery' }).click(), p.getByRole('button', { name: 'Send to Avery' }).click().catch(() => null)])
await p.waitForTimeout(3000)
const sent = await db.query('select note from public.checkin_reviews where checkin_id = $1', [checkin])
ok('review: sent once, with the edited note', sent.rows.length === 1 && sent.rows[0].note.endsWith('See you Thursday.'))
await go(pc, `/c/${ws}/checkin`)
ok('client sees the note as the coach’s reply', (await pc.locator('.fnote').innerText().catch(() => '')).includes('See you Thursday.'))

// 8. Nightly job.
const cron = process.env.CRON_SECRET
const bad = await fetch(`${B}/api/jobs/ai`, { headers: { authorization: 'Bearer wrong-' + 'x'.repeat(40) } })
ok('job: wrong token refused', bad.status === 401)
const j = await fetch(`${B}/api/jobs/ai`, { headers: { authorization: `Bearer ${cron}` } }).then((r) => r.json())
ok('job: writes the missing summary (Blake), skips the stored one', j.due === 1 && j.written === 1 && j.failed === 0, JSON.stringify(j))
const j2 = await fetch(`${B}/api/jobs/ai`, { headers: { authorization: `Bearer ${cron}` } }).then((r) => r.json())
ok('job: a second run has nothing to do', j2.due === 0, JSON.stringify(j2))

// 9. Privacy of provider calls.
const calls = await stub('/__calls')
const sentText = JSON.stringify(calls)
ok('provider: was called', calls.length >= 5, String(calls.length))
ok('provider: no client names, emails or ids in any request', !/Avery|Blake|Example|@example\.com/.test(sentText) && !sentText.includes(avery) && !sentText.includes(blake))
ok('usage recorded under the daily cap', (await one('select calls from public.ai_usage where workspace_id = $1', [ws]))?.calls >= 5)

await shots('on')

// 10. Off again.
await go(p, `/coach/${ws}/settings`)
await p.getByLabel('Turn on AI assistance for this workspace').uncheck()
await p.getByRole('button', { name: 'Save AI settings' }).click()
await p.getByText(/AI settings saved/).waitFor({ timeout: 10000 })
const nCalls = (await stub('/__calls')).length
for (const k of ['today', 'overview', 'training', 'review']) {
  await go(p, URLS[k])
  ok(`off again: no AI on ${k}`, (await p.locator('[data-ai], #ai-plateau, #ai-review, ul.aisig').count()) === 0)
}
ok('off again: no further provider calls', (await stub('/__calls')).length === nCalls)

ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close(); await db.end()
console.log(results.join('\n'))
const fails = results.filter((r) => r.startsWith('FAIL')).length
console.log(`\n${results.length - fails}/${results.length} passed`)
process.exit(fails ? 1 : 0)
