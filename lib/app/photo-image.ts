import sharp from 'sharp'
import { PHOTO_MAX_PIXELS, PHOTO_OUT, THUMB_OUT, sniffPhoto } from './photo-check.ts'

// Turns an uploaded progress photo into two fresh WebPs (full and thumbnail). Nothing of the original file is
// kept: it is decoded with a pixel limit, turned upright, and drawn again, which drops location and camera data
// and anything hidden after the image.
export type PhotoSet = { image: Buffer; thumb: Buffer; width: number; height: number }
export type PhotoResult = { ok: true; set: PhotoSet } | { ok: false; error: string }
const BAD = 'That photo could not be read. Try another one.'

export async function processPhoto(input: Uint8Array): Promise<PhotoResult> {
  const sniff = sniffPhoto(input)
  if (!sniff.ok) return sniff
  const buf = Buffer.from(input)
  try {
    const meta = await sharp(buf, { limitInputPixels: PHOTO_MAX_PIXELS, failOn: 'error' }).metadata()
    if (meta.format !== sniff.kind || (meta.pages ?? 1) > 1 || !meta.width || !meta.height) return { ok: false, error: BAD }
    const decode = () => sharp(buf, { limitInputPixels: PHOTO_MAX_PIXELS, failOn: 'error', pages: 1 }).rotate()
    let full = await decode().resize(PHOTO_OUT.w, PHOTO_OUT.h, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true })
    if (full.data.length > 680_000) full = await decode().resize(PHOTO_OUT.w, PHOTO_OUT.h, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 62 }).toBuffer({ resolveWithObject: true })
    if (full.data.length > 680_000) return { ok: false, error: BAD }
    const thumb = await sharp(full.data).resize(THUMB_OUT, Math.round(THUMB_OUT * 4 / 3), { fit: 'cover', position: 'attention' }).webp({ quality: 70 }).toBuffer()
    return { ok: true, set: { image: full.data, thumb, width: full.info.width, height: full.info.height } }
  } catch {
    return { ok: false, error: BAD }
  }
}
