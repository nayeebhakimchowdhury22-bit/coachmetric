// LOCAL ONLY. Makes the link-preview picture (1200 x 630) from the captured screens, using the website's own
// typeface and colours. Run after capture.mjs, with the app running: node scripts/marketing/og.mjs
import { chromium } from 'playwright'
import sharp from 'sharp'

const browser = await chromium.launch()
const p = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
await p.goto('http://localhost:3000/', { waitUntil: 'networkidle' })
await p.evaluate(() => {
  const mk = document.querySelector('.mk'), mark = document.querySelector('.mk-brand svg, .mk-brand img').cloneNode(true)
  document.documentElement.style.overflow = 'hidden'
  mk.style.cssText = 'position:fixed;inset:0;z-index:99;background:#101513;color:#fff;overflow:hidden'
  mk.innerHTML = `<div style="position:absolute;left:56px;top:50px;display:flex;gap:12px;align-items:center;font-size:26px;font-weight:650;letter-spacing:-.02em"><span id="m"></span>CoachMetric</div>
    <h1 style="position:absolute;left:56px;top:128px;width:1060px;font-size:58px">Spend less time managing clients. More time coaching them.</h1>
    <img src="/photos/site/coach-dashboard-1600.webp" style="position:absolute;left:56px;top:296px;width:850px;border-radius:10px 10px 0 0">
    <img src="/photos/site/client-dashboard-800.webp" style="position:absolute;right:56px;top:296px;width:232px;border-radius:24px">`
  mk.querySelector('#m').append(mark)
  return Promise.all([...mk.querySelectorAll('img')].map((i) => i.decode()))
})
await sharp(await p.screenshot()).jpeg({ quality: 86, mozjpeg: true }).toFile('public/photos/site/coachmetric-og.jpg')
await browser.close()
console.log('✓ coachmetric-og')
