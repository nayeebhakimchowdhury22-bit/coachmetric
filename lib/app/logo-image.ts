import sharp from 'sharp'
import { checkDimensions, LOGO_MAX_PIXELS, LOGO_OUT, sniffLogo } from './logo-check.ts'

// Turns an uploaded logo into fresh PNGs. Nothing of the original file is kept: it is decoded (with a pixel
// limit and errors treated as failures), turned upright, and drawn again, which drops metadata such as
// location and any data hidden after the image.
export type LogoSet = { logo: Buffer; icon192: Buffer; icon512: Buffer; icon180: Buffer; width: number; height: number }
export type LogoResult = { ok: true; set: LogoSet } | { ok: false; error: string }

const LOGO_BUDGET = 380_000
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 }

const decode = (b: Buffer) => sharp(b, { limitInputPixels: LOGO_MAX_PIXELS, failOn: 'error', pages: 1, sequentialRead: true })

// A square, opaque app icon: the logo centred on white with a margin (phones show transparency as black).
async function icon(logo: Buffer, size: number) {
  const inner = Math.round(size * 0.8)
  const pad = Math.floor((size - inner) / 2)
  const fitted = await sharp(logo).resize(inner, inner, { fit: 'contain', background: WHITE }).flatten({ background: WHITE }).toBuffer()
  return sharp(fitted)
    .extend({ top: pad, left: pad, bottom: size - inner - pad, right: size - inner - pad, background: WHITE })
    .png({ compressionLevel: 9, palette: true, quality: 95 })
    .toBuffer()
}

export async function processLogo(input: Uint8Array): Promise<LogoResult> {
  const sniff = sniffLogo(input)
  if (!sniff.ok) return sniff
  const buf = Buffer.from(input)
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>
  try {
    // Read without the one-frame option, so the frame count is the file's own.
    meta = await sharp(buf, { limitInputPixels: LOGO_MAX_PIXELS, failOn: 'error' }).metadata()
  } catch (e) {
    if (e instanceof Error && /pixel limit/i.test(e.message)) return { ok: false, error: checkDimensions(6001, 6001)! }
    return { ok: false, error: 'That file could not be read as an image.' }
  }
  // The decoder must agree with the first bytes; anything else is refused.
  if (meta.format !== sniff.kind) return { ok: false, error: 'That file could not be read as an image.' }
  const turned = (meta.orientation ?? 1) >= 5
  const problem = checkDimensions(turned ? meta.height : meta.width, turned ? meta.width : meta.height, meta.pages ?? 1)
  if (problem) return { ok: false, error: problem }
  try {
    const base = decode(buf).rotate().resize(LOGO_OUT, LOGO_OUT, { fit: 'inside', withoutEnlargement: true })
    let out = await base.clone().png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true })
    if (out.data.length > LOGO_BUDGET) out = await base.clone().png({ compressionLevel: 9, palette: true, quality: 90 }).toBuffer({ resolveWithObject: true })
    if (out.data.length > LOGO_BUDGET) return { ok: false, error: 'That logo has too much detail to store. Use a simpler version of it.' }
    const [icon192, icon512, icon180] = await Promise.all([icon(out.data, 192), icon(out.data, 512), icon(out.data, 180)])
    return { ok: true, set: { logo: out.data, icon192, icon512, icon180, width: out.info.width, height: out.info.height } }
  } catch {
    return { ok: false, error: 'That file could not be read as an image.' }
  }
}
