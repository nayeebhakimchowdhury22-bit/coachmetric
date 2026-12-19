// Benchmark, not a pass/fail suite: on a phone with 150 ms latency, how long a tab tap takes to show something
// (loading screen or page) and to finish, for the client app and the coach portal, plus a daily check-in save.
// Run after reset.sh: node supabase/tests/e2e/bench-client-nav.mjs
import { chromium } from 'playwright'
import fs from 'node:fs'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const B = 'http://localhost:3000'
const browser = await chromium.launch()
const run = async (who, start, steps) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  const cdp = await ctx.newCDPSession(p)
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.5e6, uploadThroughput: 750e3 })
  let t = performance.now()
  await p.goto(B + start, { waitUntil: 'load' })
  console.log(`${who} first load ${start.replace(ws, 'WS')}: ${Math.round(performance.now() - t)} ms`)
  await p.waitForTimeout(2500)
  for (const [label, href] of steps) {
    t = performance.now()
    await p.locator(`nav a[href="${href}"]`).first().click()
    const fb = await p.waitForFunction((h) => location.pathname === h || document.querySelector('[aria-busy=true]'), href, { polling: 10 }).then(() => performance.now() - t)
    await p.waitForURL('**' + href)
    await p.waitForFunction(() => !document.querySelector('[aria-busy=true].skpage'), null, { polling: 10 })
    console.log(`${who} ${label.padEnd(10)} feedback ${Math.round(fb)} ms, ready ${Math.round(performance.now() - t)} ms`)
    await p.waitForTimeout(1500)
  }
  if (who === 'avery') {
    for (const v of ['4', '2']) {
      const row = p.locator('.dmetric:has(.scale5)').first()
      const lab = row.locator('label').filter({ hasText: v }).first()
      t = performance.now()
      await lab.click()
      await row.getByText('Saved', { exact: true }).waitFor()
      console.log(`${who} daily save (${v})   ${Math.round(performance.now() - t)} ms`)
      await p.waitForTimeout(500)
    }
  }
  await ctx.close()
}
await run('avery', `/c/${ws}`, [['Train', `/c/${ws}/train`], ['Check-in', `/c/${ws}/checkin`], ['Progress', `/c/${ws}/progress`], ['Today', `/c/${ws}`]])
await run('coach', `/coach/${ws}`, [['Check-ins', `/coach/${ws}/checkins`], ['Clients', `/coach/${ws}/clients`], ['Calendar', `/coach/${ws}/calendar`], ['Today', `/coach/${ws}`]])
await browser.close()
