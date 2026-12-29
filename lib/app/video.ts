// Video check-in replies: limits and small helpers shared by the recorder, the server actions and the player.
// The database checks the same limits again (migration 0038).

export const VIDEO_BUCKET = 'checkin-videos'
export const VIDEO_MAX_BYTES = 50 * 1024 * 1024
export const VIDEO_MAX_SECONDS = 600
// In-app recordings stop on their own at five minutes, which at the bitrates below stays well under 50 MB.
export const RECORD_MAX_SECONDS = 300
export const VIDEO_BITS = 1_000_000
export const AUDIO_BITS = 64_000
export const VIDEO_TYPES = ['video/mp4', 'video/webm'] as const
export type VideoType = (typeof VIDEO_TYPES)[number]
export type VideoKind = 'camera' | 'screen' | 'upload'

// The recording formats to ask the browser for, best first. MP4 (H.264) plays everywhere, including iPhones,
// so it wins where the browser can record it (Safari, and Chrome from version 126); otherwise WebM.
export const RECORDER_TYPES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,opus',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
]

export function pickRecorderType(supported: (t: string) => boolean): string | null {
  return RECORDER_TYPES.find((t) => supported(t)) ?? null
}

// 'video/webm;codecs=vp9,opus' -> 'video/webm'. Anything else is not a video we keep.
export function baseType(t: string | null | undefined): VideoType | null {
  const b = (t ?? '').split(';')[0]!.trim().toLowerCase()
  return (VIDEO_TYPES as readonly string[]).includes(b) ? (b as VideoType) : null
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function sizeText(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

// Why a chosen file can't be used, or null when it can.
export function fileProblem(f: { type: string; size: number }, durationS: number | null): string | null {
  if (!baseType(f.type)) return 'Choose an MP4 or WebM video. iPhone videos (MOV) can be recorded here instead.'
  if (f.size > VIDEO_MAX_BYTES) return `That video is ${sizeText(f.size)}. Videos can be up to 50 MB: record here, or trim it first.`
  if (f.size < 1000) return 'That file is empty.'
  if (durationS !== null && durationS > VIDEO_MAX_SECONDS) return 'Videos can be up to 10 minutes long.'
  return null
}

// The upload address Storage gives for a signed upload, made absolute.
export function signedUploadUrl(supabaseUrl: string, path: string, token: string, bucket: string = VIDEO_BUCKET): string {
  const base = supabaseUrl.replace(/\/+$/, '')
  return `${base}/storage/v1/object/upload/sign/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}?token=${encodeURIComponent(token)}`
}
