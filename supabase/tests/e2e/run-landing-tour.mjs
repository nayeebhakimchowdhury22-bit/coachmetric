// Landing page tour, pricing and FAQs in a real browser: every tour stop shows a loaded screenshot, the tour
// advances on its own and stops when a stop is picked, the client slider picks the right plan and cost per client, prices
// match the founder's price list, cards line up, FAQs open one at a time, and nothing scrolls sideways on phone, tablet or desktop.
// Signed-out page; needs only the app running. Run after reset.sh like the other suites.
import { chromium } from 'playwright'
const B = 'http://localhost:3000'
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const browser = await chromium.launch()

for (const [vp, tag] of [[{ width: 1440, height: 900 }, 'desktop'], [{ width: 820, height: 1180 }, 'tablet'], [{ width: 390, height: 844 }, 'phone']]) {
  const ctx = await browser.newContext({ viewport: vp })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
  await p.goto(B + '/', { waitUntil: 'networkidle' })
  ok(`${tag}: nav links to tour, pricing and FAQs`, tag === 'phone' || (await p.locator('.lnavlinks a[href="#tour"], .lnavlinks a[href="#pricing"], .lnavlinks a[href="#faq"]').count()) === 3)

  // Tour
  await p.locator('#tour').scrollIntoViewIfNeeded()
  const stops = p.locator('.tourrail button')
  ok(`${tag}: nine tour stops`, (await stops.count()) === 9)
  const imgs = await p.evaluate(async () => {
    const all = [...document.querySelectorAll('.tourshot img')]
    for (const i of all) i.loading = 'eager'
    await Promise.all(all.map((i) => i.complete ? null : new Promise((r) => { i.onload = i.onerror = r })))
    return { n: all.length, broken: all.filter((i) => !i.naturalWidth).map((i) => i.currentSrc) }
  })
  ok(`${tag}: tour screenshots load`, imgs.n === 10 && !imgs.broken.length, `${imgs.n} images ${imgs.broken.join(' ')}`)
  ok(`${tag}: tour starts on the first stop`, (await stops.nth(0).getAttribute('aria-current')) === 'step')
  await p.waitForTimeout(7200)
  ok(`${tag}: tour moves on by itself`, (await stops.nth(1).getAttribute('aria-current')) === 'step')
  await stops.nth(8).click()
  ok(`${tag}: picking a stop shows it`, (await p.locator('.tourshot.on.phones').count()) === 1 && /phone/.test(await p.locator('.tourstage figcaption').innerText()))
  ok(`${tag}: picking a stop pauses the tour`, /Play the tour/.test(await p.locator('.tourplay').innerText()))
  await p.waitForTimeout(7000)
  ok(`${tag}: paused tour stays put`, (await stops.nth(8).getAttribute('aria-current')) === 'step')
  await stops.nth(8).press('ArrowRight')
  ok(`${tag}: arrow keys move between stops`, (await stops.nth(0).getAttribute('aria-current')) === 'step')

  // Pricing
  await p.locator('#pricing').scrollIntoViewIfNeeded(); await p.waitForTimeout(1300)
  const prices = (await p.locator('.plan2 .pprice').allInnerTexts()).map((t) => t.replace(/\s+/g, ''))
  ok(`${tag}: prices match the price list`, prices.join('|') === 'Free|£25/month|£50/month|Let’stalk', prices.join('|'))
  const badge = p.locator('.pfit'), value = p.locator('.psvalue .sr')
  ok(`${tag}: headline`, (await p.locator('#price-h').innerText()) === 'Every feature. Every plan.')
  ok(`${tag}: opens on 25 clients and Pro`, (await badge.innerText()) === 'Best for 25 clients' && (await p.locator('.plan2.fit h3').innerText()) === 'Pro')
  const boxes = () => p.locator('.plans, .plan2, .plan2 .btn, .pperks').evaluateAll((els) => els.map((e) => `${e.offsetTop},${e.offsetHeight},${e.offsetWidth}`).join('|'))
  const before = await boxes()
  const wrong = [], moved = []
  for (const [n, plan, line] of [
    [0, 'Starter', 'Free until you have more than 5 clients.'], [1, 'Starter', 'Coach 1 client for free.'], [5, 'Starter', 'Coach 5 clients for free.'],
    [6, 'Pro', '£4.17'], [25, 'Pro', '£1.00'], [39, 'Pro', '£0.64'], [40, 'Pro', '£0.63'], [41, 'Elite', '£1.22'], [75, 'Elite', '£0.67'],
    [100, 'Elite', '£0.50'], [149, 'Elite', '£0.34'], [150, 'Elite', '£0.33'], [151, 'Enterprise', 'Custom pricing for your coaching business.']]) {
    await p.locator('#clients-n').fill(String(n))
    const want = line.startsWith('£') ? `Coach ${n} clients for just ${line} per client, per month.` : line
    const got = [await p.locator('.plan2.fit h3').allInnerTexts(), await badge.allInnerTexts(), await value.textContent()]
    if (got[0].join() !== plan || got[1].join() !== `Best for ${n} ${n === 1 ? 'client' : 'clients'}` || got[2] !== want) wrong.push(`${n}: ${JSON.stringify(got)}`)
    if ((await boxes()) !== before) moved.push(n)
  }
  ok(`${tag}: plan, badge and cost per client right at 13 client counts`, !wrong.length, wrong.join(' '))
  ok(`${tag}: nothing moves as the recommendation changes`, !moved.length, moved.join(' '))
  const mail = decodeURIComponent(await p.locator('.plan2 a.btn').nth(3).getAttribute('href'))
  ok(`${tag}: Enterprise enquiry carries the client count`, mail.startsWith('mailto:') && mail.includes('Roughly how many clients: 151'), mail)
  await p.locator('#clients-n').fill('40'); await p.waitForTimeout(500)
  ok(`${tag}: shown cost settles on the right figure`, (await p.locator('.psvalue [aria-hidden]').innerText()) === 'Coach 40 clients for just £0.63 per client, per month.')
  ok(`${tag}: three selling points on every card`, (await p.locator('.plan2').evaluateAll((c) => c.map((x) => x.querySelectorAll('.pticks li').length))).join() === '3,3,3,3')
  const buttons = await p.locator('.plan2 a.btn').evaluateAll((a) => a.map((x) => `${x.textContent.trim()} ${x.getAttribute('href').split('&')[0].split('?subject')[0]}`))
  ok(`${tag}: plan buttons keep their destinations`, buttons.join('|') === 'Start for free /start?plan=starter|Grow your business /start?plan=pro|Scale your coaching /start?plan=elite|Speak to our team mailto:info@coachmetric.com', buttons.join('|'))
  ok(`${tag}: four advantages listed`, (await p.locator('.pperk').count()) === 4)
  // Cards sharing a row line up part by part: name, price, description, divider, each point, button.
  const uneven = await p.evaluate(() => {
    const rows = {}
    for (const c of document.querySelectorAll('.plan2')) (rows[c.offsetTop] ??= []).push(c)
    const bad = []
    for (const cards of Object.values(rows)) for (const s of ['h3', '.pprice', '.pblurb', '.pticks', '.pticks li:nth-child(1)', '.pticks li:nth-child(2)', '.pticks li:nth-child(3)', '.btn']) {
      const tops = cards.map((c) => Math.round(c.querySelector(s).getBoundingClientRect().top - c.getBoundingClientRect().top))
      if (Math.max(...tops) - Math.min(...tops) > 1) bad.push(`${s} ${tops}`)
    }
    return bad
  })
  ok(`${tag}: card parts line up`, !uneven.length, uneven.join(' '))

  // FAQs
  const faqs = p.locator('.faq')
  ok(`${tag}: FAQs listed`, (await faqs.count()) >= 10)
  await faqs.nth(0).locator('summary').click(); await faqs.nth(2).locator('summary').click()
  ok(`${tag}: one FAQ open at a time`, (await p.locator('.faq[open]').count()) === 1 && (await faqs.nth(2).getAttribute('open')) !== null)

  ok(`${tag}: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await ctx.close()
}

// Reduced motion: the tour does not play by itself.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const p = await ctx.newPage()
  await p.goto(B + '/#tour', { waitUntil: 'networkidle' }); await p.waitForTimeout(7200)
  ok('reduced motion: tour stays on the first stop', (await p.locator('.tourrail button').nth(0).getAttribute('aria-current')) === 'step')
  await ctx.close()
}
await browser.close()
ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
const failed = results.filter((r) => r.startsWith('FAIL')).length
console.log(`${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
