// Muscle map: the one shared mapping between the exercise catalogue's words and the anatomy drawing.
// Plain module (no React, no server imports) so the client page, the detail page, the admin report and
// the unit tests all use the same rules.
//
// Source of truth is the catalogue itself: `exercises.target` is a comma list whose first entry is the
// primary target ("Chest, Shoulders"). The 34 original built-ins have no target, only the coarse
// `muscle_group`, which is used when it names one region and left unmapped when it doesn't ("legs").
// Nothing here guesses: a word that could mean several regions ("Back") is reported, not mapped.

export type MuscleId =
  | 'chest' | 'shoulders' | 'biceps' | 'triceps' | 'forearms' | 'core' | 'neck' | 'traps'
  | 'lats' | 'middle_back' | 'lower_back' | 'glutes' | 'hip_flexors' | 'abductors' | 'adductors'
  | 'quads' | 'hamstrings' | 'calves'

export type View = 'front' | 'back'
export type MuscleDef = { id: MuscleId; label: string; plural: boolean; views: View[]; aliases: string[] }

// Order = the order of the text selector (top of the body to the bottom). `views` says where the region is drawn.
export const MUSCLE_DEFS: MuscleDef[] = [
  { id: 'neck', label: 'Neck', plural: false, views: ['front', 'back'], aliases: ['neck', 'sternocleidomastoid'] },
  { id: 'traps', label: 'Traps', plural: true, views: ['front', 'back'], aliases: ['traps', 'trap', 'trapezius', 'upper traps'] },
  { id: 'shoulders', label: 'Shoulders', plural: true, views: ['front', 'back'], aliases: ['shoulders', 'shoulder', 'delts', 'deltoids', 'deltoid', 'front delts', 'side delts', 'rear delts'] },
  { id: 'chest', label: 'Chest', plural: false, views: ['front'], aliases: ['chest', 'pecs', 'pec', 'pectorals', 'pectoralis major', 'pectoralis'] },
  { id: 'biceps', label: 'Biceps', plural: true, views: ['front'], aliases: ['biceps', 'bicep', 'biceps brachii'] },
  { id: 'triceps', label: 'Triceps', plural: true, views: ['back'], aliases: ['triceps', 'tricep', 'triceps brachii'] },
  { id: 'forearms', label: 'Forearms', plural: true, views: ['front', 'back'], aliases: ['forearms', 'forearm', 'grip', 'wrist flexors', 'wrist extensors'] },
  { id: 'core', label: 'Core', plural: false, views: ['front'], aliases: ['core', 'abs', 'abdominals', 'abdominal', 'obliques', 'oblique', 'rectus abdominis'] },
  { id: 'lats', label: 'Lats', plural: true, views: ['back'], aliases: ['lats', 'lat', 'latissimus dorsi', 'latissimus'] },
  { id: 'middle_back', label: 'Middle back', plural: false, views: ['back'], aliases: ['middle back', 'mid back', 'rhomboids', 'rhomboid', 'upper back'] },
  { id: 'lower_back', label: 'Lower back', plural: false, views: ['back'], aliases: ['lower back', 'erector spinae', 'erectors', 'spinal erectors'] },
  { id: 'glutes', label: 'Glutes', plural: true, views: ['back'], aliases: ['glutes', 'glute', 'gluteus maximus', 'gluteals', 'bum'] },
  { id: 'hip_flexors', label: 'Hip flexors', plural: true, views: ['front'], aliases: ['hip flexors', 'hip flexor', 'iliopsoas', 'psoas'] },
  { id: 'abductors', label: 'Abductors', plural: true, views: ['front', 'back'], aliases: ['abductors', 'abductor', 'outer thigh', 'outer hip', 'glute medius', 'gluteus medius'] },
  { id: 'adductors', label: 'Adductors', plural: true, views: ['front', 'back'], aliases: ['adductors', 'adductor', 'inner thigh', 'groin'] },
  { id: 'quads', label: 'Quads', plural: true, views: ['front'], aliases: ['quads', 'quad', 'quadriceps', 'thighs'] },
  { id: 'hamstrings', label: 'Hamstrings', plural: true, views: ['back'], aliases: ['hamstrings', 'hamstring', 'hams'] },
  { id: 'calves', label: 'Calves', plural: true, views: ['front', 'back'], aliases: ['calves', 'calf', 'gastrocnemius', 'soleus'] },
]

export const MUSCLE_IDS = MUSCLE_DEFS.map((m) => m.id)
const BY_ID = new Map(MUSCLE_DEFS.map((m) => [m.id, m]))
const ALIAS = new Map<string, MuscleId>(MUSCLE_DEFS.flatMap((m) => m.aliases.map((a) => [a, m.id] as const)))

// Words the catalogue uses that are not one region. Broad ones never go on the map; ambiguous ones are reported.
const BROAD = new Set(['full body', 'upper body', 'lower body', 'cardiovascular system', 'cardio', 'mobility', 'total body'])
const AMBIGUOUS = new Set(['back', 'legs', 'arms', 'leg', 'arm'])

export const isMuscleId = (s: string): s is MuscleId => BY_ID.has(s as MuscleId)
export const muscleDef = (id: MuscleId) => BY_ID.get(id)!
export const muscleLabel = (id: MuscleId) => BY_ID.get(id)?.label ?? id

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, ' ')

// "pecs" -> chest, "Middle Back" -> middle_back, "Full Body" -> null.
export function resolveMuscle(word: string): MuscleId | null {
  const w = norm(word)
  if (!w || BROAD.has(w) || AMBIGUOUS.has(w)) return null
  return ALIAS.get(w) ?? (isMuscleId(w.replace(/ /g, '_')) ? (w.replace(/ /g, '_') as MuscleId) : null)
}

export type WordKind = 'mapped' | 'broad' | 'ambiguous' | 'unknown'
export function classifyWord(word: string): WordKind {
  const w = norm(word)
  if (BROAD.has(w)) return 'broad'
  if (AMBIGUOUS.has(w)) return 'ambiguous'
  return resolveMuscle(w) ? 'mapped' : 'unknown'
}

// Coarse groups of the original built-ins that name exactly one region.
const FROM_GROUP: Record<string, MuscleId> = { chest: 'chest', shoulders: 'shoulders', biceps: 'biceps', triceps: 'triceps', core: 'core' }

export type Targets = { primary: MuscleId | null; secondary: MuscleId[]; unmapped: string[] }

// The anatomy an exercise works, from its catalogue row. The first listed target is the primary one; a broad
// or ambiguous first word leaves the primary empty rather than promoting the next word.
export function targetsOf(row: { target?: string | null; muscle_group?: string | null }): Targets {
  const words = [...new Set((row.target ?? '').split(/[,;/]/).map((t) => t.trim()).filter(Boolean))]
  if (!words.length) {
    const g = FROM_GROUP[(row.muscle_group ?? '').toLowerCase()]
    return g ? { primary: g, secondary: [], unmapped: [] } : { primary: null, secondary: [], unmapped: row.muscle_group ? [row.muscle_group] : [] }
  }
  const first = resolveMuscle(words[0]!)
  const secondary: MuscleId[] = []
  const unmapped: string[] = first ? [] : [words[0]!]
  for (const w of words.slice(1)) {
    const m = resolveMuscle(w)
    if (m && m !== first && !secondary.includes(m)) secondary.push(m)
    else if (!m) unmapped.push(w)
  }
  return { primary: first, secondary, unmapped }
}

// ---------- the library's filtering ----------
export type LibraryItem = {
  id: string; name: string; aliases: string[]; equipment: string; equipment_detail: string | null; level: string | null
  category: string | null; target: string | null; muscle_group: string; animated: boolean; own: boolean
  video?: boolean // a catalogue video demonstration exists
}
export type Targeting = 'any' | 'primary'
export type LibraryQuery = { muscles: MuscleId[]; q: string; equipment: string[]; level: string; targeting: Targeting }
export type Hit = { item: LibraryItem; t: Targets; match: 'primary' | 'secondary' | null }

export const LEVELS = ['Beginner', 'Intermediate', 'Advanced'] as const

export function matchOf(t: Targets, muscles: MuscleId[]): 'primary' | 'secondary' | null {
  if (!muscles.length) return null
  if (t.primary && muscles.includes(t.primary)) return 'primary'
  return t.secondary.some((m) => muscles.includes(m)) ? 'secondary' : null
}

// Every filter applies together. With muscles selected, an exercise matches when ANY selected group is its primary
// target (or, with targeting 'any', a secondary one). Each exercise appears once; primary matches rank first.
export function searchLibrary(items: LibraryItem[], query: LibraryQuery, cache?: Map<string, Targets>): Hit[] {
  const q = norm(query.q)
  const out: Hit[] = []
  for (const item of items) {
    if (query.equipment.length && !query.equipment.includes(item.equipment)) continue
    if (query.level && item.level !== query.level) continue
    if (q && !norm(item.name).includes(q) && !item.aliases.some((a) => norm(a).includes(q)) && !(item.equipment_detail && norm(item.equipment_detail).includes(q))) continue
    let t = cache?.get(item.id)
    if (!t) { t = targetsOf(item); cache?.set(item.id, t) }
    const match = matchOf(t, query.muscles)
    if (query.muscles.length && (!match || (query.targeting === 'primary' && match !== 'primary'))) continue
    out.push({ item, t, match })
  }
  const rank = (h: Hit) => (h.match === 'secondary' ? 1 : 0)
  return out.sort((a, b) => rank(a) - rank(b) || a.item.name.localeCompare(b.item.name, 'en-GB', { sensitivity: 'base' }))
}

// Selection rules: single mode replaces (and a second tap on the same group clears); multi mode toggles.
export function toggleMuscle(current: MuscleId[], id: MuscleId, multi: boolean): MuscleId[] {
  if (current.includes(id)) return current.filter((m) => m !== id)
  return multi ? [...current, id] : [id]
}

// "Chest exercises", "Chest and lats exercises", "Chest, lats and glutes exercises".
export function selectionTitle(ids: MuscleId[]): string {
  if (!ids.length) return 'All exercises'
  const names = ids.map((id, i) => (i === 0 ? muscleLabel(id) : muscleLabel(id).toLowerCase()))
  const joined = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `${joined} exercises`
}

// URL state, so returning from an exercise restores the selection and filters exactly.
export function parseQuery(sp: Record<string, string | string[] | undefined>): LibraryQuery & { multi: boolean; view: View } {
  const one = (k: string) => { const v = sp[k]; return (Array.isArray(v) ? v[0] : v) ?? '' }
  const muscles = one('m').split(',').filter(isMuscleId)
  const equipment = one('eq').split(',').filter((e) => ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'other'].includes(e))
  const level = (LEVELS as readonly string[]).includes(one('lvl')) ? one('lvl') : ''
  return {
    muscles: [...new Set(muscles)], q: one('q').slice(0, 60), equipment, level,
    targeting: one('t') === 'primary' ? 'primary' : 'any', multi: one('multi') === '1' || muscles.length > 1,
    view: one('v') === 'back' ? 'back' : 'front',
  }
}
export function queryString(s: LibraryQuery & { multi: boolean; view: View }): string {
  const p = new URLSearchParams()
  if (s.muscles.length) p.set('m', s.muscles.join(','))
  if (s.q.trim()) p.set('q', s.q.trim())
  if (s.equipment.length) p.set('eq', s.equipment.join(','))
  if (s.level) p.set('lvl', s.level)
  if (s.targeting === 'primary') p.set('t', 'primary')
  if (s.multi) p.set('multi', '1')
  if (s.view === 'back') p.set('v', 'back')
  const out = p.toString()
  return out ? `?${out}` : ''
}

// ---------- review report ----------
export type MappingReport = { total: number; mapped: number; noPrimary: number; ambiguous: Map<string, number>; broad: Map<string, number>; unknown: Map<string, number> }
export function mappingReport(items: { target?: string | null; muscle_group?: string | null }[]): MappingReport {
  const r: MappingReport = { total: items.length, mapped: 0, noPrimary: 0, ambiguous: new Map(), broad: new Map(), unknown: new Map() }
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1)
  for (const it of items) {
    const t = targetsOf(it)
    if (t.primary || t.secondary.length) r.mapped++
    if (!t.primary) r.noPrimary++
    for (const w of t.unmapped) {
      const k = classifyWord(w)
      bump(k === 'ambiguous' ? r.ambiguous : k === 'broad' ? r.broad : r.unknown, w)
    }
  }
  return r
}
