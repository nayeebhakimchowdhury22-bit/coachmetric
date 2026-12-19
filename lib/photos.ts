// Stock photography for the look of the app (landing, sign-in, headers, empty states).
// Every file is an AI-generated image made for CoachMetric: no real people, no client data.
// Each photo ships as WebP in two widths: /photos/<name>-800.webp and /photos/<name>-1600.webp (the larger is the full
// generated size, up to 1600 px wide).
// Photos are decoration: they sit behind or beside text that already says everything.
export const PHOTO = {
  heroCoach: { name: 'hero-coach', w: 1248, h: 832 },
  authCoach: { name: 'auth-coach', w: 832, h: 1248 },
  authClient: { name: 'auth-client', w: 832, h: 1248 },
  authSetup: { name: 'auth-setup', w: 832, h: 1248 },
  todayCoach: { name: 'today-coach', w: 1248, h: 832 },
  clientToday: { name: 'client-today', w: 1248, h: 832 },
  checkins: { name: 'feat-checkins', w: 1024, h: 1024 },
  strength: { name: 'feat-strength', w: 1024, h: 1024 },
  habits: { name: 'feat-habits', w: 1024, h: 1024 },
  progress: { name: 'feat-progress', w: 1024, h: 1024 },
  endurance: { name: 'aud-endurance', w: 1024, h: 1024 },
  mobility: { name: 'aud-mobility', w: 1024, h: 1024 },
  together: { name: 'empty-together', w: 1024, h: 1024 },
  group: { name: 'cta-group', w: 1248, h: 832 },
} as const

export type PhotoKey = keyof typeof PHOTO

// A cover photo for a programme, picked from its name so the same programme always gets the same one.
export function programmePhoto(name: string, id: string): PhotoKey {
  const n = name.toLowerCase()
  if (/mobil|yoga|stretch|recover|pilates|flex/.test(n)) return 'mobility'
  if (/run|cardio|condition|hiit|endur|cycl|row|metcon|engine/.test(n)) return 'endurance'
  if (/strength|power|upper|lower|push|pull|leg|lift|hypertroph|muscle|full body/.test(n)) return 'strength'
  const pool: PhotoKey[] = ['strength', 'endurance', 'mobility', 'progress']
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return pool[h % pool.length]!
}
