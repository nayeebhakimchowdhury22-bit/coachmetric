// Logo upload checks that need no image library, so the browser and node --test can use them too.
// The file's name and declared type are ignored: only its first bytes say what it is.

export const LOGO_MAX_BYTES = 2 * 1024 * 1024
// Decoding stops past this many pixels (a 6000 x 6000 photo), so a small file can't expand into a huge image.
export const LOGO_MAX_PIXELS = 36_000_000
export const LOGO_MIN_SIDE = 64
export const LOGO_OUT = 512
export const ICON_SIZES = [192, 512, 180] as const

export type LogoKind = 'png' | 'jpeg' | 'webp'
export type Sniff = { ok: true; kind: LogoKind } | { ok: false; error: string }

const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v)
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

export function sniffLogo(b: Uint8Array): Sniff {
  if (b.length === 0) return { ok: false, error: 'Choose a logo file.' }
  if (b.length > LOGO_MAX_BYTES) return { ok: false, error: 'That file is over 2 MB. Use a smaller logo.' }
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { ok: true, kind: 'png' }
  if (starts(b, [0xff, 0xd8, 0xff])) return { ok: true, kind: 'jpeg' }
  if (starts(b, ascii('RIFF')) && starts(b, ascii('WEBP'), 8)) return { ok: true, kind: 'webp' }
  // Named so the coach knows what to do. SVG can carry scripts, so it is never accepted.
  const head = new TextDecoder().decode(b.subarray(0, 256)).trimStart().toLowerCase()
  if (head.startsWith('<svg') || head.startsWith('<?xml')) return { ok: false, error: 'SVG logos are not accepted. Save it as a PNG and try again.' }
  if (starts(b, ascii('GIF8'))) return { ok: false, error: 'GIF files are not accepted. Use a PNG, JPEG or WebP file.' }
  if (starts(b, ascii('ftyp'), 4)) return { ok: false, error: 'HEIC and other phone photo formats are not accepted. Use a PNG, JPEG or WebP file.' }
  return { ok: false, error: 'Use a PNG, JPEG or WebP file.' }
}

export function checkDimensions(width: number | undefined, height: number | undefined, pages = 1): string | null {
  if (!width || !height) return 'That file could not be read as an image.'
  if (pages > 1) return 'Animated images are not accepted. Use a still logo.'
  if (width * height > LOGO_MAX_PIXELS) return 'That image is too large. Use one under 6000 by 6000 pixels.'
  if (Math.max(width, height) < LOGO_MIN_SIDE) return `That logo is too small. Use one at least ${LOGO_MIN_SIDE} pixels wide or tall.`
  if (Math.max(width, height) / Math.min(width, height) > 8) return 'That logo is very long and thin. Crop it closer, or use the square version of your logo.'
  return null
}

// Address of a stored image. The fingerprint changes with every upload, so browsers may keep it forever.
export const brandAssetPath = (ws: string, version: string, kind: 'logo' | '192' | '512' | '180') => `/brand/${ws}/${version}-${kind}.png`
const FILE = /^([0-9a-f]{16})-(logo|192|512|180)\.png$/
export function parseAssetFile(file: string): { version: string; kind: 'logo' | '192' | '512' | '180' } | null {
  const m = FILE.exec(file)
  return m ? { version: m[1]!, kind: m[2] as 'logo' | '192' | '512' | '180' } : null
}

// What the app shell needs to show a workspace's logo, or nothing when there isn't one.
export type ShellLogo = { src: string; width: number; height: number }
export function shellLogo(ws: string, w: { logo_version?: string | null; logo_ratio?: number | string | null }, height = 28): ShellLogo | undefined {
  if (!w.logo_version || !/^[0-9a-f]{16}$/.test(w.logo_version)) return undefined
  const ratio = Number(w.logo_ratio) > 0 ? Number(w.logo_ratio) : 1
  // Wide logos are capped so they never push the navigation aside.
  const width = Math.min(Math.round(height * ratio), height * 5)
  return { src: brandAssetPath(ws, w.logo_version, 'logo'), width, height: Math.round(width / ratio) }
}
