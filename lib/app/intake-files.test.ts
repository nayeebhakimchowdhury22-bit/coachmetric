import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanName, fileProblem, fileType, INTAKE_MAX_BYTES } from './intake-files.ts'
import { fetchAttachments } from '../email/attachments.ts'
import { intakeFilesEmail } from '../email/activity.ts'

test('types come from the ending; names are made safe', () => {
  assert.equal(fileType('Plan.PDF'), 'application/pdf'); assert.equal(fileType('x.csv'), 'text/csv')
  for (const n of ['run.exe', 'page.html', 'noending', 'x.svg']) assert.equal(fileType(n), null)
  assert.equal(cleanName('../a\\b:c\n.pdf'), '.. a b c .pdf')
  const long = cleanName('n'.repeat(300) + '.docx'); assert.equal(long.length, 120); assert.ok(long.endsWith('.docx'))
})
test('limits', () => {
  assert.equal(fileProblem({ name: 'a.pdf', size: 10 }, []), null)
  assert.match(fileProblem({ name: 'a.exe', size: 10 }, [])!, /kind of file/)
  assert.match(fileProblem({ name: 'a.pdf', size: INTAKE_MAX_BYTES + 1 }, [])!, /10 MB/)
  assert.match(fileProblem({ name: 'a.pdf', size: 9e6 }, [{ size: 9e6 }])!, /15 MB/)
  assert.match(fileProblem({ name: 'a.pdf', size: 1 }, Array(5).fill({ size: 1 }))!, /up to 5/)
})
const f = { name: 'Guide.pdf', mime: 'application/pdf', size: 3, path: 'a1/b-2', token: 'tok&en' }
test('documents come only from our own Storage, all or none', async () => {
  const urls: string[] = []
  const ok = (async (u: string) => { urls.push(u); return new Response('abc') }) as unknown as typeof fetch
  assert.deepEqual(await fetchAttachments([f], 'https://db.example.com/', ok), [{ filename: 'Guide.pdf', content: 'YWJj', content_type: 'application/pdf' }])
  assert.equal(urls[0], 'https://db.example.com/storage/v1/object/sign/intake-files/a1/b-2?token=tok%26en')
  assert.equal(await fetchAttachments([f, { ...f, token: null }], 'https://db.example.com', ok), null)
  assert.equal(await fetchAttachments([{ ...f, path: '../../evil' }], 'https://db.example.com', ok), null)
  assert.equal(await fetchAttachments([{ ...f, size: 4 }], 'https://db.example.com', ok), null, 'a file cut short')
  assert.equal(await fetchAttachments([f], 'https://db.example.com', (async () => new Response('', { status: 400 })) as unknown as typeof fetch), null)
})
test('the email names the documents and escapes them', () => {
  const m = intakeFilesEmail('w1', 'Peak <b>Form</b>', [{ name: 'A & <i>.pdf' }, { name: 'B.pdf' }], true, 'https://x.example.com/')
  assert.match(m.subject, /has sent you 2 documents/); assert.ok(!m.html.includes('<i>.pdf')); assert.match(m.text, /https:\/\/x\.example\.com\/c\/w1\/intake/)
  assert.match(intakeFilesEmail('w1', null, [{ name: 'B.pdf' }], false, 'https://x.example.com').text, /Your coach has sent you a document[\s\S]*Open CoachMetric to download B\.pdf/)
})
