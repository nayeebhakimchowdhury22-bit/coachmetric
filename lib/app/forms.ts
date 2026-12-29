// Form field types, for check-ins, the intake and custom forms (CM06). Plain module: shared by server pages and client components.

export type FieldKind = 'choice' | 'multi' | 'yesno' | 'scale5' | 'scale10' | 'number' | 'text'
export const KINDS: { kind: FieldKind; label: string; hint: string }[] = [
  { kind: 'choice', label: 'Single choice', hint: 'Pick one option' },
  { kind: 'multi', label: 'Multiple choice', hint: 'Pick any that apply' },
  { kind: 'yesno', label: 'Yes or no', hint: 'Yes / No' },
  { kind: 'scale5', label: 'Scale 1 to 5', hint: 'Tap a number' },
  { kind: 'scale10', label: 'Scale 1 to 10', hint: 'Tap a number' },
  { kind: 'number', label: 'Number', hint: 'A number in a range' },
  { kind: 'text', label: 'Free text', hint: 'They write their own answer' },
]
export const TEXT_MAX = 1000
export const kindLabel = (k: string) => KINDS.find((x) => x.kind === k)?.label ?? k

export type FormQuestion = {
  key: string; prompt: string; kind: FieldKind; required: boolean
  options: { key: string; label: string }[]; min: number | null; max: number | null; unit: string | null
}
export type AnswerValue = string | string[] | number
export type StoredAnswer = { question_key: string; option_key: string | null; option_keys: string[] | null; num_value: number | string | null; text_value?: string | null }

type QRow = { key: string; prompt: string; position: number; kind?: string | null; required?: boolean | null; min_value?: number | string | null; max_value?: number | string | null; unit?: string | null }
type ORow = { question_key: string; key: string; label: string; position?: number }

export function toQuestions(qs: QRow[], opts: ORow[]): FormQuestion[] {
  return [...qs].sort((a, b) => a.position - b.position).map((q) => ({
    key: q.key, prompt: q.prompt, kind: (q.kind ?? 'choice') as FieldKind, required: q.required ?? true,
    options: opts.filter((o) => o.question_key === q.key).sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((o) => ({ key: o.key, label: o.label })),
    min: q.min_value == null ? null : Number(q.min_value), max: q.max_value == null ? null : Number(q.max_value), unit: q.unit ?? null,
  }))
}

// How an answer reads back to a person. Unknown or missing answers show a dash.
export function formatAnswer(q: FormQuestion | undefined, a: StoredAnswer | undefined): string {
  if (!a) return '–'
  if (a.text_value) return a.text_value
  if (a.num_value !== null && a.num_value !== undefined) {
    const n = Number(a.num_value)
    const s = n.toLocaleString('en-GB', { maximumFractionDigits: 2 })
    if (q?.kind === 'scale5') return `${s} / 5`
    if (q?.kind === 'scale10') return `${s} / 10`
    return q?.unit ? `${s} ${q.unit}` : s
  }
  const label = (k: string) => q?.options.find((o) => o.key === k)?.label ?? k
  if (a.option_keys) return a.option_keys.map(label).join(', ')
  return a.option_key ? label(a.option_key) : '–'
}

// True when an answer has been given for this question.
export const answered = (v: AnswerValue | undefined) => v !== undefined && !(typeof v === 'string' && v.trim() === '') && !(Array.isArray(v) && v.length === 0) && !(typeof v === 'number' && Number.isNaN(v))

// Why a filled-in form can't be sent yet, or null when it can.
export function fillProblem(questions: FormQuestion[], answers: Record<string, AnswerValue>): string | null {
  const missing = questions.filter((q) => q.required && !answered(answers[q.key])).length
  if (missing) return `Please answer every question that isn't optional (${missing} left).`
  const out = questions.find((q) => { const v = answers[q.key]; return q.kind === 'number' && typeof v === 'number' && (v < (q.min ?? -Infinity) || v > (q.max ?? Infinity)) })
  if (out) return `"${out.prompt}" needs a number between ${out.min} and ${out.max}.`
  const long = questions.find((q) => q.kind === 'text' && String(answers[q.key] ?? '').trim().length > TEXT_MAX)
  return long ? `"${long.prompt}" is over ${TEXT_MAX.toLocaleString('en-GB')} characters.` : null
}
