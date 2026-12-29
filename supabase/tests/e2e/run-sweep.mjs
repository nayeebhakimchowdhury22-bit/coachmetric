// Whole-platform carry-through sweep for the immersive redesign: every public, coach, client and founder page at
// 360, 390, 768, 1024 and 1440px in light and dark. Checks no sideways scrolling, no page or console errors, a
// visible h1, and an axe WCAG 2.2 A/AA scan at 360 and 1440 in both themes. SHOTS=<dir> saves a viewport screenshot
// of every page, width and theme (for contact sheets). Run after reset.sh; CATALOGUE_PACK loads the catalogue.
// Invented people only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import pg from 'pg'
import { seedRoster } from './seed-roster.mjs'
import { seedClientHistory } from './seed-client-history.mjs'
import { seedCatalogue } from './seed-catalogue.mjs'
const require = createRequire(import.meta.url)
const AXE = require.resolve('axe-core/axe.min.js')
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const WIDTHS = [360, 390, 768, 1024, 1440]
const AXE_WIDTHS = [360, 1440]
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const one = async (sql, p) => (await db.query(sql, p)).rows[0]

if (process.env.CATALOGUE_PACK) await seedCatalogue(db)
const seeded = await seedClientHistory(db, ws)
const avery = seeded.client
await seedRoster(db, ws, 40)
const sentForm = { form: '', request: '' }
const coachId = (await one("select user_id from public.memberships where workspace_id = $1 and role = 'owner'", [ws])).user_id
{
  const ex = (await db.query("select id from public.exercises where workspace_id is null and name in ('Back squat', 'Bench press') order by name")).rows
  const row = (id) => ({ exercise_id: id, sets: 3, rep_low: 6, rep_high: 8, start_kg: 60, load_unit: 'kg', effort_kind: null, effort: null, rest_seconds: 90, tempo: null, alternatives: [], note: null })
  const c = await db.connect()
  await c.query('begin'); await c.query('set local role authenticated')
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: coachId, aal: 'aal2' })])
  const vid = (await c.query("select public.save_programme($1, null, 'Sweep plan', $2::jsonb, true) id", [ws, JSON.stringify([{ name: 'Day A', exercises: ex.map((e) => row(e.id)) }])])).rows[0].id
  await c.query('select public.assign_programme($1, $2, app.local_today($3))', [avery, vid, ws])
  // A form of the coach's own, sent to Avery with free text, and a few days from MyFitnessPal.
  sentForm.form = (await c.query("select public.save_custom_form($1, null, 'Injury report', $2::jsonb) id", [ws, JSON.stringify([{ prompt: 'What happened?', kind: 'text', required: true }, { prompt: 'Can you still train?', kind: 'yesno', required: true }])])).rows[0].id
  await c.query('select public.publish_custom_form($1, $2)', [ws, sentForm.form])
  await c.query('select public.send_custom_form($1, $2, $3::uuid[])', [ws, sentForm.form, [avery]])
  sentForm.request = (await c.query('select id from public.form_requests where form_id = $1', [sentForm.form])).rows[0].id
  await c.query('select public.import_nutrition($1, $2, (select jsonb_agg(jsonb_build_object(\'date\', app.local_today($1) - g, \'meal\', \'Dinner\', \'kcal\', 1800 + g * 20, \'protein_g\', 130, \'carbs_g\', 180, \'fat_g\', 60)) from generate_series(0, 20) g))', [ws, avery])
  await c.query('commit'); c.release()
}
await db.query('insert into public.platform_admins (user_id) values ($1) on conflict do nothing', [coachId])

const waiting = await one('select k.id from public.weekly_checkins k where k.workspace_id = $1 and not exists (select 1 from public.checkin_reviews r where r.checkin_id = k.id) order by k.submitted_at limit 1', [ws])
const client = await one(`select cp.id from public.client_profiles cp where cp.workspace_id = $1 and cp.archived_at is null
  and exists (select 1 from public.programme_assignments a where a.client_id = cp.id) limit 1`, [ws])
const prog = await one('select id from public.programmes where workspace_id = $1 limit 1', [ws])
const exId = (await one("select id from public.exercises where workspace_id is null and name = 'Back squat'")).id
const asset = await one('select id from public.motion_assets limit 1').catch(() => null)

const pages = [
  ['public', '/'], ['public', '/sign-in'], ['public', '/reset'], ['public', '/start'], ['public', '/join'], ['public', '/privacy'], ['public', '/terms'], ['public', '/demo'],
  ...['', '?view=feedback', '/checkins', `/review/${waiting?.id}`, '/clients', '/clients?layout=cards', `/clients?preview=${client.id}`,
    ...['overview', 'progress', 'checkins', 'training', 'nutrition', 'habits', 'goals', 'account'].map((t) => `/clients/${client.id}?tab=${t}`),
    `/clients/${client.id}/report`, '/programmes', `/programmes/${prog.id}`, '/programmes/new', '/programmes/templates', '/programmes/templates/big-three', `/programmes/${prog.id}/preview`, '/exercises', `/exercises/${exId}`, '/exercises/new',
    '/habits', '/forms', '/forms?form=intake', '/forms?form=new', `/forms?form=${sentForm.form}`, `/clients/${avery}?tab=nutrition`, `/clients/${avery}?tab=progress`, `/clients/${avery}?tab=checkins`, '/calendar', '/calendar?view=month', '/alerts', '/settings', '/billing', '/requests', '/import', '/invite', '/help',
    '/messages', '/messages/new', `/messages/${client.id}`, '/board', '/board/new?kind=event', '/wearables', '/nutrition', `/nutrition/${client.id}`,
  ].filter((p) => !p.includes('undefined') && p !== '?view=feedback').map((p) => ['coach', `/coach/${ws}${p}`]),
  ...['', '/train', '/train/library', '/train/library?m=chest', `/train/library/${exId}`, '/progress', '/progress/weight', '/nutrition', '/checkin',
    '/photos', '/messages', '/board', '/alerts', '/devices', '/settings', '/help', '/intake', `/forms/${sentForm.request}`].map((p) => ['client', `/c/${ws}${p}`]),
  ['admin', '/admin/coaches'], ['admin', '/admin/motion'], ['admin', '/admin/muscle-map'],
  ...(asset ? [['admin', `/admin/motion/${asset.id}`]] : []),
].filter(([, p]) => !ONLY || ONLY.test(p))

const slug = (s) => s.replace(`/coach/${ws}`, '/coach').replace(`/c/${ws}`, '/c').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'id').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'home'
const browser = await chromium.launch()
const run = async (scheme) => {
  const out = []
  const ctxs = {}
  for (const who of ['public', 'coach', 'client', 'admin']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, reducedMotion: 'reduce', bypassCSP: true })
    const cookie = who === 'client' ? cookies.avery : who === 'public' ? null : cookies.coach
    if (cookie) await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookie, domain: 'localhost', path: '/' }])
    const p = await ctx.newPage()
    p.on('pageerror', (e) => errors.push(`${scheme} ${p.url().replace(B, '')}: ${e.message}`))
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*(404|youtube)/.test(m.text())) errors.push(`${scheme} ${p.url().replace(B, '')}: console ${m.text()}`) })
    ctxs[who] = p
  }
  for (const [who, path] of pages) {
    const p = ctxs[who]
    for (const w of WIDTHS) {
      await p.setViewportSize({ width: w, height: w < 768 ? 800 : 900 })
      let status = 0
      try { status = (await p.goto(B + path, { waitUntil: 'networkidle', timeout: 30000 })).status() } catch (e) { out.push({ path, w, scheme, err: e.message.split('\n')[0] }); continue }
      const m = await p.evaluate(() => {
        const d = document.documentElement
        const wide = [...document.querySelectorAll('body *')].filter((el) => {
          const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false
          const cs = getComputedStyle(el); if (cs.position === 'fixed' || cs.visibility === 'hidden') return false
          let a = el.parentElement
          while (a && a !== document.body) { const s = getComputedStyle(a); if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) return false; a = a.parentElement }
          return r.right > innerWidth + 1
        }).slice(0, 3).map((el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${[...el.classList].join('.')}`)
        const h1 = [...document.querySelectorAll('h1')].some((h) => h.getBoundingClientRect().height > 0 || h.classList.contains('sr-only'))
        return { sw: d.scrollWidth, cw: d.clientWidth, wide, h1 }
      })
      const row = { path, w, scheme, status, over: m.sw > m.cw + 1, wide: m.wide, h1: m.h1 }
      if (AXE_WIDTHS.includes(w)) {
        await p.addScriptTag({ path: AXE })
        row.axe = await p.evaluate(async () => {
          const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })
          return r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`)
        })
      }
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/${slug(path)}__${w}__${scheme}.jpg`, type: 'jpeg', quality: 70 })
      out.push(row)
    }
  }
  return out
}
const rows = (await Promise.all([run('light'), run('dark')])).flat()
await browser.close()
await db.query('delete from public.platform_admins where user_id = $1', [coachId])
await db.end()

for (const r of rows) {
  const tag = `${r.path.replace(`/coach/${ws}`, '/coach').replace(`/c/${ws}`, '/c')} @${r.w} ${r.scheme}`
  if (r.err) { ok(`${tag} loads`, false, r.err); continue }
  if (r.status >= 400) ok(`${tag} status`, false, String(r.status))
  if (r.over) ok(`${tag} no sideways scroll`, false, r.wide.join(', '))
  if (!r.h1) ok(`${tag} has a visible h1`, false)
  if (r.axe?.length) ok(`${tag} axe`, false, r.axe.join(' ; '))
}
const total = rows.length
ok(`swept ${total} page/width/theme combinations`, total > 0)
if (SHOTS) fs.writeFileSync(`${SHOTS}/sweep.json`, JSON.stringify(rows, null, 1))
for (const r of results) console.log(r)
for (const e of [...new Set(errors)].slice(0, 40)) console.log('ERROR', e)
const fails = results.filter((r) => r.startsWith('FAIL')).length
console.log(`\n${results.length - fails} passed, ${fails} failed, ${new Set(errors).size} page errors`)
process.exit(fails || errors.length ? 1 : 0)
