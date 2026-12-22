// How one daily measurement is typed and shown on a phone. Pure, so the numbers can be checked by hand.
// A draft holds what is in the boxes: `a` is the number (or whole hours), `b` the minutes of a duration.
export type DailyField = { key: string; label: string; unit: string; min: number; max: number; step: number }
export type Draft = { a: string; b: string }
export type FieldKind = 'rating' | 'duration' | 'number'

export const fieldKind = (r: DailyField): FieldKind =>
  r.key === 'sleep_hours' ? 'duration' : r.unit === '' && r.step === 1 && r.max - r.min >= 1 && r.max - r.min <= 10 ? 'rating' : 'number'

const hm = (h: number) => { const m = Math.round(h * 60); return { h: Math.floor(m / 60), m: m % 60 } }

export function toDraft(r: DailyField, v: number | null): Draft {
  if (v === null) return { a: '', b: '' }
  if (fieldKind(r) === 'duration') { const t = hm(v); return { a: String(t.h), b: String(t.m) } }
  return { a: String(v), b: '' }
}

// The value typed, null when nothing was typed, or a reason it can't be saved.
export function fromDraft(r: DailyField, d: Draft): { value: number | null } | { error: string } {
  const a = d.a.trim().replace(',', '.'), b = d.b.trim().replace(',', '.')
  if (!a && !b) return { value: null }
  if (fieldKind(r) === 'duration') {
    const h = a ? Number(a) : 0, m = b ? Number(b) : 0
    if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || m < 0 || m >= 60 || (m > 0 && !Number.isInteger(h))) return { error: 'Enter whole hours, and minutes from 0 to 59.' }
    // Two decimals of an hour keep every whole minute.
    const v = Math.round((h + m / 60) * 100) / 100
    return v < r.min || v > r.max ? { error: `Enter a time from ${r.min} to ${r.max} hours.` } : { value: v }
  }
  const v = Number(a)
  if (!Number.isFinite(v) || v < r.min || v > r.max) return { error: `Enter a number from ${r.min.toLocaleString('en-GB')} to ${r.max.toLocaleString('en-GB')}.` }
  if (fieldKind(r) === 'rating' && !Number.isInteger(v)) return { error: `Choose a number from ${r.min} to ${r.max}.` }
  return { value: v }
}

// "8,421", "7 h 25 min", "80.6 kg", "4 of 5". Zero is a value and is shown as one.
export function dailyText(r: DailyField, v: number): string {
  const k = fieldKind(r)
  if (k === 'duration') { const t = hm(v); return `${t.h} h${t.m ? ` ${t.m} min` : ''}` }
  if (k === 'rating') return `${v} of ${r.max}`
  return `${(r.step >= 1 ? Math.round(v) : v).toLocaleString('en-GB')}${r.unit ? ` ${r.unit}` : ''}`
}
