// CSV reading and writing for the client list import (P08). No dependencies, so the rules are visible.

export const MAX_BYTES = 102_400
export const MAX_ROWS = 200

export type ParseResult =
  | { ok: true; rows: { name: string; email: string }[]; bytes: number }
  | { ok: false; error: 'too_large' | 'not_utf8' | 'binary' | 'no_header' | 'columns' | 'too_many_rows' | 'empty' | 'unclosed_quote' }

// RFC 4180 style: commas, double quotes around fields, "" for a quote inside a quoted field,
// CRLF or LF line ends. Returns null when a quoted field never closes.
export function splitCsv(text: string): string[][] | null {
  const out: string[][] = []
  let row: string[] = [], field = '', quoted = false, i = 0
  while (i < text.length) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i += 2; continue } quoted = false; i++; continue }
      field += ch; i++; continue
    }
    if (ch === '"' && field === '') { quoted = true; i++; continue }
    if (ch === ',') { row.push(field); field = ''; i++; continue }
    if (ch === '\r' && text[i + 1] === '\n') i++
    if (ch === '\n' || ch === '\r') { row.push(field); out.push(row); row = []; field = ''; i++; continue }
    field += ch; i++
  }
  if (quoted) return null
  if (field !== '' || row.length) { row.push(field); out.push(row) }
  return out.filter((r) => r.some((c) => c.trim() !== ''))
}

const norm = (h: string) => h.trim().toLowerCase().replace(/[^a-z]/g, '')

// Only two columns are accepted: name and email (in either order, any capitalisation).
// Any other column means the file is refused, so nothing unapproved is ever read.
export function parseClientList(bytes: Uint8Array): ParseResult {
  if (bytes.byteLength > MAX_BYTES) return { ok: false, error: 'too_large' }
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return { ok: false, error: 'not_utf8' } }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1) // Excel's UTF-8 marker
  if (text.includes('\u0000')) return { ok: false, error: 'binary' }
  const grid = splitCsv(text)
  if (!grid) return { ok: false, error: 'unclosed_quote' }
  if (!grid.length) return { ok: false, error: 'empty' }
  const head = grid[0].map(norm)
  const ni = head.indexOf('name'), ei = head.indexOf('email')
  if (ni < 0 || ei < 0) return { ok: false, error: 'no_header' }
  if (head.length !== 2) return { ok: false, error: 'columns' }
  const body = grid.slice(1)
  if (!body.length) return { ok: false, error: 'empty' }
  if (body.length > MAX_ROWS) return { ok: false, error: 'too_many_rows' }
  return { ok: true, bytes: bytes.byteLength, rows: body.map((r) => ({ name: (r[ni] ?? '').trim(), email: (r[ei] ?? '').trim() })) }
}

// A cell that a spreadsheet would treat as a formula is written as text by prefixing a quote.
// Leading whitespace and control characters are ignored when deciding, because spreadsheets ignore them too.
export function csvCell(value: string): string {
  let v = value
  if (/^[\s\u0000-\u001f]*[=+\-@\t\r]/.test(v)) v = "'" + v
  return /[",\r\n]/.test(v) || v !== v.trim() ? `"${v.replace(/"/g, '""')}"` : v
}

export const toCsv = (rows: string[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
