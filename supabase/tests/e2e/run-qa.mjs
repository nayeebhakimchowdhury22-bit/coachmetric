// Portal-wide QA on a synthetic roster of 152 clients: an axe accessibility scan (WCAG 2.2 A and AA)
// of every coach page in light and dark, no sideways scrolling on phone, tablet and desktop, load time
// and console errors. Run after reset.sh. Invented people and values only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import pg from 'pg'
import { seedRoster } from './seed-roster.mjs'
const require = createRequire(import.meta.url)
const AXE = require.resolve('axe-core/axe.min.js')
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const errors = [], results = [], notes = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
await seedRoster(db, ws, 150)
const one = async (sql, p) => (await db.query(sql, p)).rows[0]

const waiting = await one('select k.id from public.weekly_checkins k where k.workspace_id = $1 and not exists (select 1 from public.checkin_reviews r where r.checkin_id = k.id) order by k.submitted_at limit 1', [ws])
const sent = await one('select k.id from public.weekly_checkins k join public.checkin_reviews r on r.checkin_id = k.id where k.workspace_id = $1 order by k.submitted_at desc limit 1', [ws])
const client = await one(`select cp.id from public.client_profiles cp where cp.workspace_id = $1 and cp.archived_at is null
  and exists (select 1 from public.client_phases p where p.client_id = cp.id) and exists (select 1 from public.programme_assignments a where a.client_id = cp.id) limit 1`, [ws])
const prog = await one('select id from public.programmes where workspace_id = $1 limit 1', [ws])
// Noticeboard items to scan: a live event with an answer, and a live poll with a vote.
const owner = await one("select id from public.memberships where workspace_id = $1 and role = 'owner'", [ws])
const bev = await one(`insert into public.board_items (workspace_id, kind, title, body, starts_at, time_zone, place, status, published_at, created_by)
  values ($1, 'event', 'QA park session', 'Bring water.', now() + interval '9 days', 'Europe/London', 'Main gate', 'published', now(), $2) returning id`, [ws, owner.id])
const bpoll = await one(`insert into public.board_items (workspace_id, kind, title, status, published_at, created_by)
  values ($1, 'poll', 'QA which evening?', 'published', now(), $2) returning id`, [ws, owner.id])
await db.query("insert into public.board_poll_options (item_id, position, label) values ($1, 1, 'Tuesday'), ($1, 2, 'Thursday')", [bpoll.id])
await db.query(`insert into public.board_rsvps (item_id, workspace_id, client_id, response) values ($1, $2, $3, 'going')`, [bev.id, ws, client.id])
await db.query(`insert into public.board_votes (item_id, workspace_id, client_id, option_id)
  select $1, $2, $3, id from public.board_poll_options where item_id = $1 and position = 2`, [bpoll.id, ws, client.id])
const pages = [
  '', '?preview=' + client.id, '/checkins', '/checkins?view=all', '/checkins?view=missing', '/checkins?view=skips', `/checkins?preview=${client.id}`,
  `/review/${waiting.id}`, `/review/${sent.id}`,
  '/clients', '/clients?view=cards', `/clients?preview=${client.id}`,
  ...['overview', 'progress', 'checkins', 'training', 'habits', 'goals', 'account'].map((t) => `/clients/${client.id}?tab=${t}`),
  '/programmes', `/programmes/${prog.id}`, '/programmes/new', '/exercises', '/habits', '/forms', '/forms?form=intake',
  '/calendar', '/calendar?view=month', '/alerts', '/settings', '/billing', '/requests', '/invite', '/help',
  '/messages', `/messages/${client.id}`,
  '/board', '/board?view=drafts', '/board/new?kind=event', '/board/new?kind=poll', `/board/${bev.id}`, `/board/${bpoll.id}`, '/board/preview', `/board/preview/${bpoll.id}`,
]

const browser = await chromium.launch()
const session = async (vp, scheme = 'light') => {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, reducedMotion: 'reduce', bypassCSP: true })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.coach, domain: 'localhost', path: '/' }])
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${page.url().replace(B, '')}: console ${m.text()}`) })
  return page
}
const go = async (p, path) => { const t = Date.now(); const r = await p.goto(`${B}/coach/${ws}${path}`, { waitUntil: 'networkidle' }); return { ms: Date.now() - t, status: r.status() } }

// 1. Accessibility, light and dark, desktop width.
for (const scheme of ['light', 'dark']) {
  const p = await session({ width: 1440, height: 900 }, scheme)
  const bad = [], slow = [], broken = []
  for (const path of pages) {
    const { ms, status } = await go(p, path)
    if (status !== 200) broken.push(`${path || '/'} ${status}`)
    if (ms > 4000) slow.push(`${path || '/'} ${ms} ms`)
    await p.addScriptTag({ path: AXE })
    const r = await p.evaluate(async () => {
      // eslint-disable-next-line no-undef
      const out = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })
      return out.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, where: v.nodes.slice(0, 3).map((x) => x.target.join(' ')) }))
    })
    for (const v of r) (v.impact === 'serious' || v.impact === 'critical' ? bad : notes).push(`${scheme} ${path || '/'}: ${v.id} (${v.impact}, ${v.n}) ${v.where.join(' | ')}`)
  }
  ok(`${scheme}: every page opens`, !broken.length, broken.join(', '))
  ok(`${scheme}: no serious or critical accessibility problems on ${pages.length} pages`, !bad.length, bad.slice(0, 12).join('\n   '))
  if (scheme === 'light') ok('every page loads in under 4 s with 152 clients', !slow.length, slow.join(', '))
  await p.context().close()
}

// 2. Layout: no sideways scrolling at phone, tablet and desktop widths.
for (const [name, vp] of [['phone', { width: 390, height: 844 }], ['tablet', { width: 820, height: 1180 }], ['desktop', { width: 1440, height: 900 }]]) {
  const p = await session(vp)
  const bad = []
  for (const path of pages) {
    await go(p, path)
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    if (wide > 1) bad.push(`${path || '/'} +${wide}px`)
  }
  ok(`${name}: no page scrolls sideways`, !bad.length, bad.join(', '))
  await p.context().close()
}

await browser.close(); await db.end()
console.log(results.join('\n'))
if (notes.length) console.log('NOTES (moderate or minor):\n ' + [...new Set(notes)].slice(0, 30).join('\n '))
console.log('ERRORS', errors.length ? [...new Set(errors)].slice(0, 10).join('\n') : 'none')
