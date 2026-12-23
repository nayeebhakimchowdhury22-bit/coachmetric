// LOCAL ONLY. Signs in as the invented coach and client, and loads the exercise catalogue and its approved
// animations the way the admin pages do, so the exercise screens look as they do for a real coach.
//   CATALOGUE_PACK=<folder> MOTION_PACK=<folder> node scripts/marketing/prepare.mjs
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { sign } from '../../supabase/tests/e2e/sign.mjs'
import { seedCatalogue } from '../../supabase/tests/e2e/seed-catalogue.mjs'

const B = 'http://localhost:3000'
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const file = '/tmp/e2e-sessions.json'
const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
const one = async (sql, p) => (await db.query(sql, p)).rows[0]

// A browser session for the client in the story, signed with the throwaway local secret.
const uma = await one("select u.id, u.email from auth.users u join public.memberships m on m.user_id = u.id join public.client_profiles c on c.membership_id = m.id where c.display_name = 'Uma Patel'")
const exp = Math.floor(Date.now() / 1000) + 8 * 3600
const access_token = sign({ sub: uma.id, email: uma.email, role: 'authenticated', aud: 'authenticated', aal: 'aal1', exp, iat: exp - 8 * 3600, session_id: crypto.randomUUID() })
saved.cookies.uma = 'base64-' + Buffer.from(JSON.stringify({ access_token, token_type: 'bearer', expires_in: 8 * 3600, expires_at: exp, refresh_token: 'e2e-not-used',
  user: { id: uma.id, email: uma.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } })).toString('base64url')
fs.writeFileSync(file, JSON.stringify(saved))

const { CATALOGUE_PACK: CP, MOTION_PACK: MP } = process.env
if (!CP || !MP) throw new Error('Set CATALOGUE_PACK and MOTION_PACK to the unzipped folders')
console.log('catalogue movements', await seedCatalogue(db, CP))
const coach = await one("select user_id from public.memberships where workspace_id = $1 and role = 'owner'", [saved.ws])
await db.query('insert into public.platform_admins (user_id) values ($1) on conflict do nothing', [coach.user_id])
if (!(await one('select count(*)::int n from public.motion_assets')).n) {
  const browser = await chromium.launch()
  const ctx = await browser.newContext()
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: saved.cookies.coach, domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  await p.goto(`${B}/admin/motion/import`, { waitUntil: 'networkidle' })
  await p.setInputFiles('#mfiles', [path.join(CP, 'exercises.json'), path.join(MP, 'source/vector.js'), path.join(MP, 'source/press.js'), path.join(MP, 'manifest.json')])
  await p.getByRole('button', { name: /^Import 4 files$/ }).click()
  await p.getByText(/^Manifest:/).waitFor({ timeout: 120000 })
  await browser.close()
}
// Every animation in the pack has been reviewed and approved on the live site; mirror that here.
await db.query("update public.motion_assets set status = 'approved', reviewed_at = now(), reviewed_by = $1 where status = 'pending_review'", [coach.user_id])
await db.query('delete from public.platform_admins')
console.log('animations', (await one("select count(*)::int n from public.motion_assets where status = 'approved'")).n)
await db.end()
