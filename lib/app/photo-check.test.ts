import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sniffPhoto, isPose, photoSrc, PHOTO_MAX_BYTES } from './photo-check.ts'

test('only JPEG, PNG and WebP pass, by their first bytes', () => {
  assert.deepEqual(sniffPhoto(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1])), { ok: true, kind: 'jpeg' })
  assert.equal(sniffPhoto(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])).ok, true)
  const webp = new Uint8Array([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')])
  assert.deepEqual(sniffPhoto(webp), { ok: true, kind: 'webp' })
  assert.equal(sniffPhoto(new Uint8Array(Buffer.from('<svg xmlns'))).ok, false)
  assert.equal(sniffPhoto(new Uint8Array(Buffer.from('GIF89a'))).ok, false)
  assert.equal(sniffPhoto(new Uint8Array()).ok, false)
  assert.equal(sniffPhoto(new Uint8Array(PHOTO_MAX_BYTES + 1).fill(0xff)).ok, false)
})

test('poses and addresses', () => {
  assert.ok(isPose('front') && isPose('side') && isPose('back') && !isPose('selfie'))
  assert.equal(photoSrc('w', 'p'), '/progress-photo/w/p?s=thumb')
  assert.equal(photoSrc('w', 'p', 'full'), '/progress-photo/w/p')
})
