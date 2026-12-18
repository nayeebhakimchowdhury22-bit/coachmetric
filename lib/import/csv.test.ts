import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseClientList, splitCsv, csvCell, toCsv, MAX_ROWS } from './csv.ts'

const enc = (s: string) => new TextEncoder().encode(s)

test('quoted commas, escaped quotes and both line endings', () => {
  assert.deepEqual(splitCsv('a,"b, c","say ""hi"""\r\nd,e,f\n'), [['a', 'b, c', 'say "hi"'], ['d', 'e', 'f']])
  assert.deepEqual(splitCsv('"line\nbreak",x'), [['line\nbreak', 'x']])
  assert.equal(splitCsv('"never closed,x'), null)
  assert.deepEqual(splitCsv('a,b\n\n , \n'), [['a', 'b']], 'blank lines are skipped')
})

test('a valid client list, either column order, Excel BOM', () => {
  const r = parseClientList(enc('\ufeffEmail,Name\r\njo@example.com,"Park, Jo"\r\n'))
  assert.deepEqual(r, { ok: true, bytes: 42, rows: [{ name: 'Park, Jo', email: 'jo@example.com' }] })
})

test('refuses files that are not a plain two-column client list', () => {
  assert.deepEqual(parseClientList(enc('name,email,weight\nA,a@example.com,80\n')), { ok: false, error: 'columns' })
  assert.deepEqual(parseClientList(enc('first,last\nA,B\n')), { ok: false, error: 'no_header' })
  assert.deepEqual(parseClientList(enc('name,email\n')), { ok: false, error: 'empty' })
  assert.deepEqual(parseClientList(new Uint8Array([0x6e, 0x61, 0xff, 0xfe])), { ok: false, error: 'not_utf8' })
  assert.deepEqual(parseClientList(enc('name,email\nA\u0000,a@example.com\n')), { ok: false, error: 'binary' })
  assert.deepEqual(parseClientList(new Uint8Array(102_401)), { ok: false, error: 'too_large' })
  const many = 'name,email\n' + Array.from({ length: MAX_ROWS + 1 }, (_, i) => `P${i},p${i}@example.com`).join('\n')
  assert.deepEqual(parseClientList(enc(many)), { ok: false, error: 'too_many_rows' })
})

test('cells a spreadsheet would run as formulas are written as text', () => {
  for (const bad of ['=1+1', '+44 7700', '-2', '@SUM(A1)', '\t=1', '  =HYPERLINK("x")', '\r=1'])
    assert.ok(csvCell(bad).replace(/^"/, '').startsWith("'"), JSON.stringify(bad))
  assert.equal(csvCell('Jo Park'), 'Jo Park')
  assert.equal(csvCell('Park, Jo'), '"Park, Jo"')
  assert.equal(toCsv([['name', 'email'], ['=cmd', 'a@b.co']]), "name,email\r\n'=cmd,a@b.co\r\n")
})
