// Small pure helpers for the coach Programmes pages: the summary chips on each programme card,
// the per-session totals in the plan builder and the colour each session carries.
import { toneOf, type Tone } from './exercises.ts'

// Session colours, in order. Session 8+ wraps (the builder allows 7).
export const SESSION_TONES = ['emerald', 'blue', 'violet', 'amber', 'rose', 'cyan', 'slate'] as const
export type SessionTone = (typeof SESSION_TONES)[number]
export const sessionTone = (i: number): SessionTone => SESSION_TONES[((i % SESSION_TONES.length) + SESSION_TONES.length) % SESSION_TONES.length]

type Ex = { sets: number; rest_seconds?: number | null; muscle_group?: string | null; unit?: string; per_side?: boolean; rep_high?: number }

// Rough session length: about 40 s of work per set (its own time for a timed set, twice that when each side is
// done in turn) plus the rest after it (90 s when no rest is set).
export function sessionMinutes(exercises: Ex[]): number {
  const seconds = exercises.reduce((t, e) => {
    const sets = Number.isFinite(e.sets) && e.sets > 0 ? e.sets : 0
    const rest = e.rest_seconds == null || !Number.isFinite(e.rest_seconds) ? 90 : e.rest_seconds
    const work = (e.unit === 'seconds' && e.rep_high ? e.rep_high : 40) * (e.per_side ? 2 : 1)
    return t + sets * work + Math.max(0, sets - 1) * rest
  }, 0)
  return seconds ? Math.max(5, Math.round(seconds / 300) * 5) : 0
}

export const totalSets = (exercises: Ex[]) => exercises.reduce((t, e) => t + (Number.isFinite(e.sets) && e.sets > 0 ? e.sets : 0), 0)

// The muscle groups a programme works most, by number of sets, biggest first.
export function focusOf(exercises: Ex[], top = 4): Tone[] {
  const by = new Map<Tone, number>()
  for (const e of exercises) {
    if (!e.muscle_group) continue
    const t = toneOf(e.muscle_group)
    by.set(t, (by.get(t) ?? 0) + (e.sets || 0))
  }
  return [...by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, top).map(([t]) => t)
}

export type ProgFilter = 'all' | 'live' | 'draft' | 'unassigned'
export const PROG_FILTERS: { key: ProgFilter; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'live', label: 'Live' }, { key: 'draft', label: 'Drafts' }, { key: 'unassigned', label: 'No clients' },
]
export const parseFilter = (v: string | undefined): ProgFilter => (PROG_FILTERS.some((f) => f.key === v) ? (v as ProgFilter) : 'all')
export function matchesFilter(p: { live: boolean; draft: boolean; clients: number }, f: ProgFilter): boolean {
  if (f === 'live') return p.live
  if (f === 'draft') return p.draft
  if (f === 'unassigned') return p.clients === 0
  return true
}
