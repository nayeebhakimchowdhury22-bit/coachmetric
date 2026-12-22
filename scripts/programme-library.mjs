// Checks the programme library dataset against exercises.csv and writes the copy the app ships.
//   node scripts/programme-library.mjs CoachMetric-Programmes.json exercises.csv
// Every programme, scheduled session and prescription is read; nothing is written if any check fails.
import fs from 'node:fs'
import crypto from 'node:crypto'
import { checkLibrary } from '../lib/app/library-check.ts'

const [jsonPath, csvPath] = process.argv.slice(2)
if (!jsonPath || !csvPath) { console.error('Usage: node scripts/programme-library.mjs <programmes.json> <exercises.csv>'); process.exit(2) }
const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
const csv = fs.readFileSync(csvPath)

// A small CSV reader: quoted fields may hold commas, quotes ("") and new lines.
function parse(text) {
  const rows = [[]]; let cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') quoted = false; else cell += c }
    else if (c === '"') quoted = true
    else if (c === ',') { rows.at(-1).push(cell); cell = '' }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]) }
    else cell += c
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell)
  return rows.filter((r) => r.length > 1)
}
const [head, ...body] = parse(csv.toString('utf8').replace(/^\uFEFF/, ''))
const catalogue = new Map(body.map((r) => { const o = Object.fromEntries(head.map((h, i) => [h, r[i]])); return [o.exercise_id, o] }))

const { problems, counts } = checkLibrary(data)
if (crypto.createHash('sha256').update(csv).digest('hex') !== data.catalogue_sha256) problems.push('exercises.csv is not the file the dataset was made from')
for (const [id, x] of Object.entries(data.exercise_index)) {
  const row = catalogue.get(id)
  if (!row) problems.push(`${id} is not in exercises.csv`)
  else if (row.name !== x.name) problems.push(`${id} is "${x.name}" in the dataset and "${row.name}" in exercises.csv`)
}
console.log(counts, `${catalogue.size} catalogue rows`)
if (problems.length) { console.error(problems.join('\n')); process.exit(1) }
fs.writeFileSync(new URL('../lib/app/programme-library.json', import.meta.url), JSON.stringify(data) + '\n')
console.log('All checks passed. Wrote lib/app/programme-library.json')
