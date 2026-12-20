// Loads the 1,500-movement exercise catalogue (CoachMetric-Exercise-Import/exercises.json) into the local test
// database straight through SQL, with the same row mapping the admin import uses. TEST ONLY.
//   CATALOGUE_PACK=/path/to/CoachMetric-Exercise-Import node supabase/tests/e2e/seed-catalogue.mjs
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { catalogueRow } from '../../../lib/app/motion.ts'

export async function seedCatalogue(db, pack = process.env.CATALOGUE_PACK) {
  if (!pack) throw new Error('Set CATALOGUE_PACK to the unzipped catalogue folder')
  const rows = JSON.parse(fs.readFileSync(path.join(pack, 'exercises.json'), 'utf8')).map(catalogueRow).filter(Boolean)
  const have = Number((await db.query('select count(*) from public.exercises where catalogue_id is not null')).rows[0].count)
  if (have >= rows.length) return have
  await db.query(`insert into public.exercises (name, muscle_group, equipment, catalogue_id, category, level, target, equipment_detail, catalogue_flag)
    select r.name, r.muscle_group, r.equipment, r.exercise_id, r.category, r.level, r.target, r.equipment_detail, r.flag
    from jsonb_to_recordset($1::jsonb) as r(name text, muscle_group text, equipment text, exercise_id text, category text, level text, target text, equipment_detail text, flag text)
    on conflict do nothing`, [JSON.stringify(rows)])
  return Number((await db.query('select count(*) from public.exercises where catalogue_id is not null')).rows[0].count)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
  console.log('catalogue rows', await seedCatalogue(db))
  await db.end()
}
