// Column preferences for the Clients table: which columns show, in what order, and how wide. Saved in
// the browser per coach and workspace. The name column is always first and always shown (it stays put
// while the table scrolls sideways). Anything unknown or out of range falls back to the defaults, so a
// stale or hand-edited preference can never break the table.
export type ColKey = 'name' | 'status' | 'programme' | 'goal' | 'logged' | 'rate' | 'last' | 'next' | 'joined'
export const COLUMNS: { k: ColKey; label: string; width: number; min: number; hidden?: boolean; locked?: boolean }[] = [
  { k: 'name', label: 'Client', width: 240, min: 180, locked: true },
  { k: 'status', label: 'Status', width: 210, min: 140 },
  { k: 'programme', label: 'Programme', width: 190, min: 120 },
  { k: 'goal', label: 'Goal', width: 160, min: 110, hidden: true },
  { k: 'logged', label: 'Logged, 7 days', width: 140, min: 110 },
  { k: 'rate', label: 'Check-ins, 4 wks', width: 140, min: 110 },
  { k: 'last', label: 'Last logged', width: 130, min: 100 },
  { k: 'next', label: 'Next check-in', width: 140, min: 110 },
  { k: 'joined', label: 'Coaching since', width: 140, min: 110, hidden: true },
]
export const MAX_WIDTH = 480
export type ColPrefs = { order: ColKey[]; hidden: ColKey[]; widths: Partial<Record<ColKey, number>> }
export const DEFAULT_PREFS: ColPrefs = { order: COLUMNS.map((c) => c.k), hidden: COLUMNS.filter((c) => c.hidden).map((c) => c.k), widths: {} }
const known = new Set<string>(COLUMNS.map((c) => c.k))
export const colOf = (k: ColKey) => COLUMNS.find((c) => c.k === k)!

export function readPrefs(raw: unknown): ColPrefs {
  if (!raw || typeof raw !== 'object') return DEFAULT_PREFS
  const r = raw as Record<string, unknown>
  const seen = new Set<string>()
  const order = (Array.isArray(r.order) ? r.order : []).filter((k): k is ColKey => typeof k === 'string' && known.has(k) && k !== 'name' && !seen.has(k) && !!seen.add(k))
  for (const c of COLUMNS) if (c.k !== 'name' && !seen.has(c.k)) order.push(c.k) // columns added since the preference was saved
  const hidden = (Array.isArray(r.hidden) ? r.hidden : DEFAULT_PREFS.hidden).filter((k): k is ColKey => typeof k === 'string' && known.has(k) && k !== 'name')
  const widths: ColPrefs['widths'] = {}
  if (r.widths && typeof r.widths === 'object') {
    for (const [k, v] of Object.entries(r.widths as Record<string, unknown>)) {
      if (known.has(k) && typeof v === 'number' && Number.isFinite(v)) widths[k as ColKey] = clampWidth(k as ColKey, v)
    }
  }
  return { order: ['name', ...order], hidden: [...new Set(hidden)], widths }
}

export const clampWidth = (k: ColKey, w: number) => Math.round(Math.min(MAX_WIDTH, Math.max(colOf(k).min, w)))
export const visibleCols = (p: ColPrefs) => p.order.filter((k) => !p.hidden.includes(k))
export const widthOf = (p: ColPrefs, k: ColKey) => p.widths[k] ?? colOf(k).width

// Moves a column one place earlier (-1) or later (+1). The name column never moves.
export function move(p: ColPrefs, k: ColKey, by: -1 | 1): ColPrefs {
  const i = p.order.indexOf(k), j = i + by
  if (k === 'name' || i < 1 || j < 1 || j >= p.order.length) return p
  const order = [...p.order]
  ;[order[i], order[j]] = [order[j]!, order[i]!]
  return { ...p, order }
}
export function toggle(p: ColPrefs, k: ColKey): ColPrefs {
  if (k === 'name') return p
  return { ...p, hidden: p.hidden.includes(k) ? p.hidden.filter((x) => x !== k) : [...p.hidden, k] }
}
export const prefsKey = (userId: string, ws: string) => `cm-cols:${userId}:${ws}`
