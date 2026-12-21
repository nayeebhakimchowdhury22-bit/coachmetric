import '@/app/ai.css'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays, weekStart } from '@/lib/domain/dates'
import { AiSummary } from './AiSummary'
import { AskBox } from './AskBox'

// Weekly summary and "Ask about this client", for the preview drawer and the full record. Coach-only.
// Keyed by workspace and client, so moving to the next or previous client starts both afresh.
export async function ClientAiSection({ supabase, ws, clientId, clientName, today, compact, titled = true }: { supabase: SupabaseClient; ws: string; clientId: string; clientName: string; today: string; compact?: boolean; titled?: boolean }) {
  const { data } = await supabase.from('ai_summaries').select('period_start, period_end, body, source, model, generated_at, coverage, facts')
    .eq('workspace_id', ws).eq('client_id', clientId).order('period_start', { ascending: false }).limit(1).maybeSingle()
  const last = addDays(weekStart(today), -7)
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(last, -7 * i))
  const key = `${ws}:${clientId}`
  return (
    <div className="aibox" key={key}>
      <AiSummary key={`s-${key}`} ws={ws} clientId={clientId} stored={data as Parameters<typeof AiSummary>[0]['stored']} weeks={weeks} compact={compact} titled={titled} />
      <AskBox key={`a-${key}`} ws={ws} clientId={clientId} contextKey={key} label="Ask about this client"
        scopeText={`Answers use only ${clientName}'s records that you can see.`} placeholder="For example: compare weight, steps and sleep over the last four weeks"
        examples={['Compare weight, steps and sleep over the last 4 weeks', 'How is their adherence?']} />
    </div>
  )
}
