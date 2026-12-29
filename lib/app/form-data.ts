import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { toQuestions, type FormQuestion, type StoredAnswer } from './forms'

export type SentRequest = {
  id: string; client_id: string; questionnaire_id: string; sent_at: string; answered_at: string | null
  questionnaires: { name: string; version: number } | null; client_profiles: { display_name: string } | null; form_answers: StoredAnswer[]
}

// Forms sent to clients, newest first: one client's, or one form's. Access rules decide what the caller sees.
export async function loadRequests(supabase: SupabaseClient, ws: string, by: { client?: string; form?: string; id?: string }, limit = 50): Promise<SentRequest[]> {
  let q = supabase.from('form_requests')
    .select('id, client_id, questionnaire_id, sent_at, answered_at, questionnaires(name, version), client_profiles(display_name), form_answers(question_key, option_key, option_keys, num_value, text_value)')
    .eq('workspace_id', ws)
  if (by.client) q = q.eq('client_id', by.client)
  if (by.form) q = q.eq('form_id', by.form)
  if (by.id) q = q.eq('id', by.id)
  const { data, error } = await q.order('sent_at', { ascending: false }).order('id').limit(limit)
  if (error) throw new Error('load_failed')
  return (data ?? []) as unknown as SentRequest[]
}

// The questions of several form versions, by version.
export async function loadQuestions(supabase: SupabaseClient, ids: string[]): Promise<Map<string, FormQuestion[]>> {
  const list = [...new Set(ids)]
  const out = new Map<string, FormQuestion[]>()
  // Up to 15 questions of 8 options each: a few versions at a time stays well inside one read's row limit.
  for (let i = 0; i < list.length; i += 8) {
    const part = list.slice(i, i + 8)
    const [qs, os] = await Promise.all([
      supabase.from('questionnaire_questions').select('questionnaire_id, key, prompt, position, kind, required, min_value, max_value, unit').in('questionnaire_id', part),
      supabase.from('questionnaire_options').select('questionnaire_id, question_key, key, label, position').in('questionnaire_id', part),
    ])
    if (qs.error || os.error) throw new Error('load_failed')
    for (const id of part) out.set(id, toQuestions(qs.data.filter((x) => x.questionnaire_id === id), os.data.filter((x) => x.questionnaire_id === id)))
  }
  return out
}
