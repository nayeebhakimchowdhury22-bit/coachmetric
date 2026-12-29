import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { inBatches, parseCsv, readDiary, readMfpFile } from './mfp.ts'

const T = '2026-12-29'
const HEAD = 'Date,Meal,Calories,Fat (g),Saturated Fat,Polyunsaturated Fat,Cholesterol,Sodium (mg),Potassium,Carbohydrates (g),Fiber,Sugar,Protein (g),Vitamin A,Note'
const row = (d: string, m: string, k: string, f: string, c: string, p: string, note = '') => `${d},${m},${k},${f},1,1,0,5,0,${c},2,3,${p},0,${note}`
const enc = (s: string) => new TextEncoder().encode(s)

// A minimal ZIP: local headers, then the list of contents.
function zip(files: Record<string, string>, method = 8) {
  const parts: Buffer[] = [], list: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const data = method ? deflateRawSync(text) : Buffer.from(text), n = Buffer.from(name)
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(method, 8); l.writeUInt16LE(n.length, 26)
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(method, 10); c.writeUInt32LE(data.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42)
    parts.push(l, n, data); list.push(c, n); at += 30 + n.length + data.length
  }
  const dir = Buffer.concat(list), e = Buffer.alloc(22)
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16)
  return new Uint8Array(Buffer.concat([...parts, dir, e]))
}

test('CSV: quotes, commas inside quotes, line endings and a byte order mark', () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\n\n1,2'), [['a', 'b'], ['x, y', 'say "hi"'], ['1', '2']])
  assert.deepEqual(parseCsv('a;b;c\n1,5;2;3'), [['a', 'b', 'c'], ['1,5', '2', '3']])
})

test('a food diary: plain fat not saturated fat, meals added up, blanks stay blank', () => {
  const r = readDiary([HEAD, row('2026-12-28', 'Breakfast', '350.4', '10', '40', '25'), row('2026-12-28', 'Breakfast', '100', '', '5', '2'), row('2026-12-27', 'Dinner', '"1,200"', '50', '90', '', '"x, y"')].join('\n'), T)
  assert.ok(r.ok)
  assert.deepEqual(r.items, [
    { date: '2026-12-28', meal: 'Breakfast', kcal: 450.4, protein_g: 27, carbs_g: 45, fat_g: 10 },
    { date: '2026-12-27', meal: 'Dinner', kcal: 1200, protein_g: null, carbs_g: 90, fat_g: 50 }])
  assert.deepEqual([r.days, r.from, r.to, r.skipped], [2, '2026-12-27', '2026-12-28', 0])
})

test('dates: day or month first is worked out, never guessed; future and old days are left out', () => {
  const at = (...d: string[]) => readDiary([HEAD, ...d.map((x) => row(x, 'Lunch', '1', '1', '1', '1'))].join('\n'), T)
  const uk = at('28/12/2026', '01/12/2026'), us = at('12/28/2026', '12/01/2026')
  assert.ok(uk.ok && us.ok)
  assert.deepEqual([uk.from, uk.to], ['2026-12-01', '2026-12-28']); assert.deepEqual([us.from, us.to], ['2026-12-01', '2026-12-28'])
  assert.equal(at('01/12/2026').ok, false)
  const mixed = at('2027-01-05', '2024-01-01', '2026-12-01', '2026-02-31')
  assert.ok(mixed.ok); assert.deepEqual([mixed.days, mixed.skipped], [1, 3])
})

test('kilojoules become calories; other files are refused in plain words', () => {
  const kj = readDiary('Date,Meal,Energy (kJ),Fat (g),Carbohydrates (g),Protein (g)\n2026-12-01,Lunch,4184,1,1,1', T)
  assert.ok(kj.ok); assert.equal(kj.items[0]!.kcal, 1000)
  for (const bad of ['', 'hello', 'Date,Exercise,Type,Exercise Calories\n2026-12-01,Run,Cardio,300', 'Date,Weight\n2026-12-01,80']) {
    const r = readDiary(bad, T); assert.ok(!r.ok); assert.match(r.error, /MyFitnessPal/)
  }
})

test('the ZIP: finds the food diary among the other files, packed or not', async () => {
  const files = { 'Exercise-Summary.csv': 'Date,Exercise,Exercise Calories\n2026-12-01,Run,300', 'Nutrition-Summary.csv': `${HEAD}\n${row('2026-12-01', 'Lunch', '500', '10', '50', '30')}` }
  for (const m of [8, 0]) { const r = await readMfpFile(zip(files, m), T); assert.ok(r.ok, String(m)); assert.equal(r.items[0]!.kcal, 500) }
  assert.ok((await readMfpFile(enc(files['Nutrition-Summary.csv']), T)).ok)
  const none = await readMfpFile(zip({ 'a.csv': 'x,y\n1,2' }), T); assert.ok(!none.ok)
  const broken = await readMfpFile(enc('PK broken'), T); assert.ok(!broken.ok); assert.match(broken.error, /ZIP/)
})

test('saving in parcels never splits a day', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ date: `2026-12-0${1 + (i >> 1)}`, meal: `m${i % 2}`, kcal: 1, protein_g: null, carbs_g: null, fat_g: null }))
  const b = inBatches(items, 3)
  assert.equal(b.flat().length, 10)
  assert.ok(b.every((x) => x.length === 2))
})
