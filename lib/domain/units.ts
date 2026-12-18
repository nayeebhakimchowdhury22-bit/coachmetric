// Body weight is always stored in kilograms. Conversion happens only for display and input.
export const KG_PER_LB = 0.45359237

export type Units = 'metric' | 'imperial'

// Input from a person, in their unit, to stored kilograms (one decimal place).
export function toKg(value: number, units: Units): number {
  const kg = units === 'imperial' ? value * KG_PER_LB : value
  return Math.round(kg * 10) / 10
}

// Stored kilograms to the person's unit (one decimal place).
export function fromKg(kg: number, units: Units): number {
  const v = units === 'imperial' ? kg / KG_PER_LB : kg
  return Math.round(v * 10) / 10
}

export function weightUnit(units: Units): string {
  return units === 'imperial' ? 'lb' : 'kg'
}

// How a metric value is shown. Missing (null) is never shown as zero.
export function formatMetric(key: string, value: number | null, units: Units): string {
  if (value === null || Number.isNaN(value)) return '–'
  switch (key) {
    case 'weight': return `${fromKg(value, units)} ${weightUnit(units)}`
    case 'steps': return Math.round(value).toLocaleString('en-GB')
    case 'sleep_hours': return `${Math.round(value * 10) / 10} h`
    default: return `${Math.round(value * 10) / 10}`
  }
}
