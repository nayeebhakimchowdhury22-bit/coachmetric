// Reads a client's own MyFitnessPal export (the CSV, or the ZIP it comes in), in their browser. Only the day, the
// meal name, calories, protein, carbs and fat leave it. MyFitnessPal has no public API for new apps, so this is the
// client's own download. Pure, so node --test can run it. Column names are matched loosely: they have changed before.

export type MfpItem = { date: string; meal: string; kcal: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null }
export type MfpResult = { ok: true; items: MfpItem[]; days: number; from: string; to: string; skipped: number } | { ok: false; error: string }
export const MFP_MAX_BYTES = 10 * 1024 * 1024
export const MFP_BACK_DAYS = 400
const NOT_IT = "That isn't a MyFitnessPal food diary. In MyFitnessPal's website choose Reports, then Export Data, and upload the file it sends you."

// CSV with quoted fields, doubled quotes, and commas or semicolons between columns.
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, '')
  const first = s.slice(0, s.search(/[\r\n]/) < 0 ? undefined : s.search(/[\r\n]/))
  const sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0]!
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += '"'; i++ } else quoted = false }
    else if (c === '"') quoted = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((x) => x.trim()))
}

function columns(head: string[]) {
  const h = head.map((x) => x.trim().toLowerCase())
  const at = (re: RegExp) => h.findIndex((x) => re.test(x))
  const kcal = at(/^calories\b/), kj = at(/^(energy|kilojoules)\b/)
  return { date: at(/^date$/), meal: at(/^meal$/), kcal: kcal >= 0 ? kcal : kj, kj: kcal < 0 || /\(kj\)/.test(h[kcal]!), protein: at(/^protein\b/), carbs: at(/^(total )?carb/), fat: at(/^(total )?fat\b/) }
}
const isDiary = (c: ReturnType<typeof columns>) => c.date >= 0 && c.kcal >= 0 && c.protein >= 0 && c.carbs >= 0 && c.fat >= 0

const iso = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null
}
// 2026-12-29 is clear. 29/12/2026 and 12/29/2026 are told apart by any day over 12 in the file; if there is none, we
// don't guess.
function dateReader(raw: string[]): ((s: string) => string | null) | null {
  const slash = raw.map((s) => /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s)).filter((m): m is RegExpExecArray => !!m)
  const dayFirst = slash.some((m) => +m[1]! > 12), monthFirst = slash.some((m) => +m[2]! > 12)
  if (slash.length && dayFirst === monthFirst) return null
  return (s) => {
    const a = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s)
    if (a) return iso(+a[1]!, +a[2]!, +a[3]!)
    const b = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s)
    return b ? (dayFirst ? iso(+b[3]!, +b[2]!, +b[1]!) : iso(+b[3]!, +b[1]!, +b[2]!)) : null
  }
}

const TOP = { kcal: 20000, protein_g: 2000, carbs_g: 3000, fat_g: 2000 } as const

export function readDiary(text: string, today: string): MfpResult {
  const rows = parseCsv(text)
  const c = columns(rows[0] ?? [])
  if (!isDiary(c)) return { ok: false, error: NOT_IT }
  const body = rows.slice(1)
  const day = dateReader(body.map((r) => (r[c.date] ?? '').trim()))
  if (!day) return { ok: false, error: "We can't tell which part of the dates in that file is the day and which is the month. Export a longer period and try again." }
  const oldest = new Date(Date.parse(today) - MFP_BACK_DAYS * 86400000).toISOString().slice(0, 10)
  const sums = new Map<string, MfpItem>()
  let skipped = 0
  const num = (r: string[], i: number): number | null | undefined => {
    const s = (r[i] ?? '').trim()
    if (s === '' || s === '--') return null
    const n = Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.'))
    return Number.isFinite(n) && n >= 0 ? n : undefined
  }
  for (const r of body) {
    const date = day((r[c.date] ?? '').trim())
    const meal = ((c.meal >= 0 ? r[c.meal] : '') ?? '').trim().replace(/\s+/g, ' ').slice(0, 60) || 'All meals'
    if (/^totals?$/i.test(meal)) continue
    const v = { kcal: num(r, c.kcal), protein_g: num(r, c.protein), carbs_g: num(r, c.carbs), fat_g: num(r, c.fat) }
    if (!date || date > today || date < oldest || Object.values(v).includes(undefined)) { skipped++; continue }
    if (v.kcal && c.kj) v.kcal = v.kcal / 4.184
    const key = `${date}|${meal}`, was = sums.get(key) ?? { date, meal, kcal: null, protein_g: null, carbs_g: null, fat_g: null }
    for (const k of ['kcal', 'protein_g', 'carbs_g', 'fat_g'] as const) if (v[k] !== null) was[k] = Math.round(((was[k] ?? 0) + v[k]!) * 10) / 10
    sums.set(key, was)
  }
  const items = [...sums.values()].filter((x) => {
    const fine = (['kcal', 'protein_g', 'carbs_g', 'fat_g'] as const).every((k) => x[k] === null || x[k]! <= TOP[k])
    if (!fine) skipped++
    return fine
  })
  if (!items.length) return { ok: false, error: 'There are no days we can use in that file. It needs food logged in the last 12 months.' }
  const dates = [...new Set(items.map((x) => x.date))].sort()
  return { ok: true, items, days: dates.length, from: dates[0]!, to: dates.at(-1)!, skipped }
}

// ---------- the ZIP ----------
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const parts: Uint8Array[] = []
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    n += value.length
    // A small file that unpacks into an enormous one isn't an export.
    if (n > MFP_MAX_BYTES * 5) { await reader.cancel(); throw new Error('too big') }
    parts.push(value)
  }
  const out = new Uint8Array(n)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

// The CSV files in a ZIP, read from its list of contents at the end.
export async function unzipCsvs(buf: Uint8Array): Promise<{ name: string; text: string }[]> {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let end = buf.length - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('not a zip')
  const out: { name: string; text: string }[] = []
  let p = v.getUint32(end + 16, true)
  for (let i = v.getUint16(end + 10, true); i > 0 && out.length < 20; i--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('bad zip')
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true)
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true)
    if (!/\.csv$/i.test(name) || (method !== 0 && method !== 8)) continue
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    const raw = buf.subarray(start, start + size)
    out.push({ name, text: new TextDecoder().decode(method === 8 ? await inflate(raw) : raw) })
  }
  return out
}

export async function readMfpFile(buf: Uint8Array, today: string): Promise<MfpResult> {
  if (buf.length > MFP_MAX_BYTES) return { ok: false, error: 'That file is over 10 MB. Export a shorter period and try again.' }
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) return readDiary(new TextDecoder().decode(buf), today)
  try {
    const files = await unzipCsvs(buf)
    const diary = files.find((f) => isDiary(columns(parseCsv(f.text.slice(0, 5000))[0] ?? [])))
    return diary ? readDiary(diary.text, today) : { ok: false, error: NOT_IT }
  } catch {
    return { ok: false, error: "We couldn't open that ZIP file. Unzip it and upload the nutrition CSV inside." }
  }
}

// Parcels of whole days for saving: a day is replaced as one, so it must never be split across two.
export function inBatches(items: MfpItem[], max = 1500): MfpItem[][] {
  const days = new Map<string, MfpItem[]>()
  for (const x of items) days.set(x.date, [...(days.get(x.date) ?? []), x])
  const out: MfpItem[][] = [[]]
  for (const d of days.values()) { if (out.at(-1)!.length && out.at(-1)!.length + d.length > max) out.push([]); out.at(-1)!.push(...d) }
  return out
}
