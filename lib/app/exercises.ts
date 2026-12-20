// CM10 catalogue: shared lists and the filtering used by the library page. Plain module (no React).
export const MUSCLES = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'legs', 'core', 'cardio', 'mobility'] as const
export const EQUIPMENT = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'other'] as const
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export type CatalogueRow = {
  id: string; name: string; aliases: string[]; muscle_group: string; equipment: string; source: 'built_in' | 'workspace'
  review_status: 'ok' | 'needs_review'; archived_at: string | null; video_url: string | null
  favourite: boolean; recent: boolean; in_plan: boolean
  catalogue_id?: string | null; equipment_detail?: string | null; animated?: boolean
}
export type View = 'all' | 'workspace' | 'built_in' | 'favourites' | 'review' | 'recent' | 'in_plan' | 'archived'
export const VIEWS: { k: View; label: string }[] = [
  { k: 'all', label: 'All' }, { k: 'workspace', label: 'Yours' }, { k: 'built_in', label: 'Built-in' }, { k: 'favourites', label: 'Favourites' },
  { k: 'review', label: 'Needs review' }, { k: 'recent', label: 'Recently used' }, { k: 'in_plan', label: 'In a client plan' }, { k: 'archived', label: 'Archived' },
]
export type Filters = { q: string; muscle: string; equipment: string; video: 'any' | 'yes' | 'no' | 'animated' }

export function inView(r: CatalogueRow, v: View): boolean {
  if (v === 'archived') return r.archived_at !== null
  if (r.archived_at !== null) return false
  switch (v) {
    case 'workspace': return r.source === 'workspace'
    case 'built_in': return r.source === 'built_in'
    case 'favourites': return r.favourite
    case 'review': return r.review_status === 'needs_review'
    case 'recent': return r.recent
    case 'in_plan': return r.in_plan
    default: return true
  }
}

export function matches(r: CatalogueRow, f: Filters): boolean {
  const q = f.q.trim().toLowerCase()
  if (q && !r.name.toLowerCase().includes(q) && !r.aliases.some((a) => a.toLowerCase().includes(q))) return false
  if (f.muscle && r.muscle_group !== f.muscle) return false
  if (f.equipment && r.equipment !== f.equipment) return false
  if (f.video === 'yes' && !r.video_url) return false
  if (f.video === 'no' && r.video_url) return false
  if (f.video === 'animated' && !r.animated) return false
  return true
}

// Counts follow the current search and filters, so a shortcut never promises rows it then hides.
export function counts(rows: CatalogueRow[], f: Filters): Record<View, number> {
  const seen = rows.filter((r) => matches(r, f))
  return Object.fromEntries(VIEWS.map((v) => [v.k, seen.filter((r) => inView(r, v.k)).length])) as Record<View, number>
}

// A–Z groups; anything not starting with a letter goes under '#'.
export function groupAZ(rows: CatalogueRow[]): [string, CatalogueRow[]][] {
  const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name, 'en-GB', { sensitivity: 'base' }))
  const out = new Map<string, CatalogueRow[]>()
  for (const r of sorted) {
    const c = r.name.charAt(0).toUpperCase()
    const k = /[A-Z]/.test(c) ? c : '#'
    out.set(k, [...(out.get(k) ?? []), r])
  }
  return [...out]
}

// Colour family for a muscle group or a catalogue target ("Quads", "Middle Back"), so each tag reads at a glance.
// The word is always shown too: colour only helps tell tags apart.
export type Tone = (typeof MUSCLES)[number] | 'full'
const TONE_WORDS: [Tone, RegExp][] = [
  ['cardio', /cardio|heart|conditioning/], ['full', /full body|total body/], ['mobility', /mobility|stretch|flexib|hip flexor/],
  ['biceps', /bicep|brachialis|forearm|grip/], ['triceps', /tricep/], ['shoulders', /shoulder|delt|rotator/],
  ['chest', /chest|pec/], ['back', /\bback\b|\blats?\b|trap|rhomboid|erector/], ['core', /\bcore\b|\babs?\b|abdominal|oblique|waist/],
  ['legs', /leg|quad|glute|hamstring|calf|calves|adductor|abductor|hip|shin/],
]
export function toneOf(word: string): Tone {
  const w = word.trim().toLowerCase()
  if ((MUSCLES as readonly string[]).includes(w)) return w as Tone
  return TONE_WORDS.find(([, re]) => re.test(w))?.[0] ?? 'full'
}
// "Core, Cardiovascular System" -> ['Core', 'Cardiovascular System'], duplicates dropped.
export const splitTargets = (s: string | null | undefined): string[] =>
  [...new Set((s ?? '').split(/[,;/]/).map((t) => t.trim()).filter(Boolean))]
// Cues and instructions as short lines: one per line break, or per sentence when written as one paragraph.
export function toLines(s: string | null | undefined): string[] {
  const t = (s ?? '').trim()
  if (!t) return []
  const lines = t.split(/\r?\n+/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean)
  if (lines.length > 1) return lines
  const sentences = t.split(/(?<=[.!?])\s+(?=[A-Z0-9])/).map((l) => l.trim()).filter(Boolean)
  return sentences.length > 1 ? sentences : [t]
}
