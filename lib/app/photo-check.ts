// Progress photo checks that need no image library, so the browser and node --test can use them too.
// Only the file's first bytes say what it is; its name and declared type are ignored.

export const PHOTO_MAX_BYTES = 2.5 * 1024 * 1024
export const PHOTO_MAX_PIXELS = 50_000_000
export const PHOTO_OUT = { w: 1200, h: 1600 }
export const THUMB_OUT = 320
export const POSES = [{ k: 'front', label: 'Front' }, { k: 'side', label: 'Side' }, { k: 'back', label: 'Back' }] as const
export type Pose = (typeof POSES)[number]['k']
export const isPose = (s: string): s is Pose => POSES.some((p) => p.k === s)

const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v)
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

export type PhotoSniff = { ok: true; kind: 'jpeg' | 'png' | 'webp' } | { ok: false; error: string }
export function sniffPhoto(b: Uint8Array): PhotoSniff {
  if (b.length === 0) return { ok: false, error: 'Choose a photo.' }
  if (b.length > PHOTO_MAX_BYTES) return { ok: false, error: 'That photo is too large. Try again: the app shrinks photos before sending them.' }
  if (starts(b, [0xff, 0xd8, 0xff])) return { ok: true, kind: 'jpeg' }
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { ok: true, kind: 'png' }
  if (starts(b, ascii('RIFF')) && starts(b, ascii('WEBP'), 8)) return { ok: true, kind: 'webp' }
  return { ok: false, error: 'Use a JPEG, PNG or WebP photo.' }
}

// Where a photo is shown. The route checks the signed-in person against the database on every request.
export const photoSrc = (ws: string, id: string, size: 'thumb' | 'full' = 'thumb') => `/progress-photo/${ws}/${id}${size === 'thumb' ? '?s=thumb' : ''}`
