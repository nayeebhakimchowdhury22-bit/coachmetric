// One line per waiting check-in for coach Today: the biggest supported change since that client's check-in before.
// Bounded to the rows on screen. If anything can't be read the row simply goes without a line; the queue still works.
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays } from '@/lib/domain/dates'
import { toQuestions } from './forms'
import { answerChanges } from './flags'
import { answerHighlights, topHighlights, type Highlight } from './highlights'

type Answer = Parameters<typeof answerChanges>[1][number]
type Row = { id: string; client_id: string; week_start: string; questionnaire_id: string; checkin_answers: Answer[] }
const COLS = 'id, client_id, week_start, questionnaire_id, checkin_answers(question_key, option_key, option_keys, num_value, text_value)'

export async function reviewSignals(supabase: SupabaseClient, ws: string, checkinIds: string[]): Promise<Map<string, Highlight>> {
  const out = new Map<string, Highlight>()
  if (!checkinIds.length) return out
  const now = await supabase.from('weekly_checkins').select(COLS).eq('workspace_id', ws).in('id', checkinIds)
  const rows = (now.data ?? []) as unknown as Row[]
  if (!rows.length) return out
  const weeks = rows.map((r) => r.week_start).sort()
  const past = await supabase.from('weekly_checkins').select(COLS).eq('workspace_id', ws).in('client_id', rows.map((r) => r.client_id))
    .gte('week_start', addDays(weeks[0]!, -35)).lt('week_start', weeks[weeks.length - 1]!).order('week_start', { ascending: false }).limit(200)
  const before = (past.data ?? []) as unknown as Row[]
  const forms = [...new Set([...rows, ...before].map((r) => r.questionnaire_id))]
  const [qs, os] = await Promise.all([
    supabase.from('questionnaire_questions').select('questionnaire_id, key, prompt, position, kind, required, min_value, max_value, unit').in('questionnaire_id', forms),
    supabase.from('questionnaire_options').select('questionnaire_id, question_key, key, label, position').in('questionnaire_id', forms),
  ])
  if (qs.error || os.error) return out
  const formOf = (id: string) => toQuestions((qs.data ?? []).filter((q) => q.questionnaire_id === id), (os.data ?? []).filter((o) => o.questionnaire_id === id))
  for (const r of rows) {
    const prior = before.find((b) => b.client_id === r.client_id && b.week_start < r.week_start)
    if (!prior) continue
    const form = formOf(r.questionnaire_id)
    const top = topHighlights(answerHighlights(answerChanges(form, r.checkin_answers, formOf(prior.questionnaire_id), prior.checkin_answers), form), 1)[0]
    if (top) out.set(r.id, top)
  }
  return out
}
