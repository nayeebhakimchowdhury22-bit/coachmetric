import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { brandAssetPath, checkDimensions, LOGO_MAX_BYTES, parseAssetFile, sniffLogo } from './logo-check.ts'
import { processLogo } from './logo-image.ts'

const solid = (w: number, h: number, fmt: 'png' | 'jpeg' | 'webp', alpha = false) =>
  sharp({ create: { width: w, height: h, channels: alpha ? 4 : 3, background: alpha ? { r: 10, g: 80, b: 200, alpha: 0.5 } : { r: 10, g: 80, b: 200 } } })[fmt]().toBuffer()
const size = async (b: Buffer) => { const m = await sharp(b).metadata(); return [m.width, m.height, m.format] }
const enc = (s: string) => new TextEncoder().encode(s)

test('only PNG, JPEG and WebP get through, judged by their bytes', async () => {
  assert.deepEqual(sniffLogo(await solid(80, 80, 'png')), { ok: true, kind: 'png' })
  assert.deepEqual(sniffLogo(await solid(80, 80, 'jpeg')), { ok: true, kind: 'jpeg' })
  assert.deepEqual(sniffLogo(await solid(80, 80, 'webp')), { ok: true, kind: 'webp' })
  assert.match((sniffLogo(enc('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')) as { error: string }).error, /SVG/)
  assert.match((sniffLogo(enc('  <?xml version="1.0"?><svg/>')) as { error: string }).error, /SVG/)
  assert.match((sniffLogo(enc('GIF89a....')) as { error: string }).error, /GIF/)
  assert.match((sniffLogo(enc('....ftypheic')) as { error: string }).error, /HEIC/)
  assert.match((sniffLogo(enc('<html>')) as { error: string }).error, /PNG, JPEG or WebP/)
  assert.match((sniffLogo(new Uint8Array(0)) as { error: string }).error, /Choose/)
  assert.match((sniffLogo(new Uint8Array(LOGO_MAX_BYTES + 1)) as { error: string }).error, /2 MB/)
})

test('size rules: not tiny, not huge, not animated, not a thin strip', () => {
  assert.equal(checkDimensions(400, 200), null)
  assert.match(checkDimensions(40, 40)!, /too small/)
  assert.match(checkDimensions(7000, 7000)!, /too large/)
  assert.match(checkDimensions(400, 400, 3)!, /Animated/)
  assert.match(checkDimensions(900, 100)!, /long and thin/)
  assert.match(checkDimensions(undefined, 10)!, /could not be read/)
})

test('a logo becomes a PNG of at most 512 pixels plus three square app icons', async () => {
  const r = await processLogo(await solid(1200, 600, 'jpeg'))
  assert.ok(r.ok)
  assert.deepEqual(await size(r.set.logo), [512, 256, 'png'])
  assert.deepEqual([r.set.width, r.set.height], [512, 256])
  assert.deepEqual(await size(r.set.icon192), [192, 192, 'png'])
  assert.deepEqual(await size(r.set.icon512), [512, 512, 'png'])
  assert.deepEqual(await size(r.set.icon180), [180, 180, 'png'])
  // App icons are opaque: no alpha channel for a phone to show as black.
  assert.equal((await sharp(r.set.icon512).metadata()).hasAlpha, false)
  // Small logos are not blown up; transparency in the logo itself is kept.
  const small = await processLogo(await solid(100, 100, 'png', true))
  assert.ok(small.ok)
  assert.deepEqual(await size(small.set.logo), [100, 100, 'png'])
  assert.equal((await sharp(small.set.logo).metadata()).hasAlpha, true)
})

test('nothing of the original file survives: metadata and data appended after the image are dropped', async () => {
  const tagged = await sharp(await solid(300, 300, 'jpeg')).withExif({ IFD0: { Copyright: 'SECRET-MARKER', Artist: 'SECRET-MARKER' } }).jpeg().toBuffer()
  const polyglot = Buffer.concat([tagged, Buffer.from('<script>alert("SECRET-MARKER")</script>PK\x03\x04')])
  const r = await processLogo(polyglot)
  assert.ok(r.ok)
  for (const b of [r.set.logo, r.set.icon192, r.set.icon512, r.set.icon180]) assert.equal(b.includes('SECRET-MARKER'), false)
  assert.equal((await sharp(r.set.logo).metadata()).exif, undefined)
})

test('a sideways phone photo is turned upright before its size is checked', async () => {
  const sideways = await sharp(await solid(400, 200, 'jpeg')).withMetadata({ orientation: 6 }).jpeg().toBuffer()
  const r = await processLogo(sideways)
  assert.ok(r.ok)
  assert.deepEqual([r.set.width, r.set.height], [200, 400])
})

test('broken, disguised, animated and oversized files are refused', async () => {
  const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 7)])
  assert.equal((await processLogo(fakePng)).ok, false)
  const truncated = (await solid(300, 300, 'png')).subarray(0, 60)
  assert.equal((await processLogo(truncated)).ok, false)
  // A real two-frame WebP.
  const frame = (c: string) => sharp({ create: { width: 100, height: 100, channels: 3, background: c } }).png().toBuffer()
  const two = await sharp([await frame('#ff0000'), await frame('#00ff00')], { join: { animated: true } }).webp().toBuffer()
  const a = await processLogo(two)
  assert.equal(a.ok, false)
  assert.match((a as { error: string }).error, /Animated/)
  // A decompression bomb: tiny on disk, 7000 x 7000 when decoded.
  const bomb = await sharp({ create: { width: 7000, height: 7000, channels: 3, background: '#ffffff' } }).png({ compressionLevel: 9 }).toBuffer()
  assert.ok(bomb.length < LOGO_MAX_BYTES)
  const b = await processLogo(bomb)
  assert.equal(b.ok, false)
  assert.match((b as { error: string }).error, /too large/)
})

test('image addresses carry the fingerprint and nothing else', () => {
  const ws = '6509c4a7-db94-47a9-946b-b9602de4b95f'
  assert.equal(brandAssetPath(ws, '0123456789abcdef', '512'), `/brand/${ws}/0123456789abcdef-512.png`)
  assert.deepEqual(parseAssetFile('0123456789abcdef-logo.png'), { version: '0123456789abcdef', kind: 'logo' })
  for (const bad of ['0123456789abcdef-999.png', '0123456789ABCDEF-logo.png', '../x-logo.png', '0123456789abcdef-logo.svg', '0123456789abcde-logo.png'])
    assert.equal(parseAssetFile(bad), null)
})
