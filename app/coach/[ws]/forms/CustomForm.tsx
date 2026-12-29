import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { kindLabel } from '@/lib/app/forms'
import { loadQuestions, loadRequests } from '@/lib/app/form-data'
import { EmptyState } from '@/components/PageHeader'
import { SendForm } from '@/components/forms/SendForm'
import { Responses } from '@/components/forms/Responses'
import { RemoveForm } from '@/components/forms/FormActions'
import { FormBuilder } from './FormBuilder'

const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// One form the coach made: what is live, who to send it to, the questions, and the answers so far.
export async function CustomForm({ supabase, ws, form, timeZone }: { supabase: SupabaseClient; ws: string; form: { id: string; name: string }; timeZone: string }) {
  const [versions, people, waiting, sent, count] = await Promise.all([
    supabase.from('questionnaires').select('id, name, version, status, published_at').eq('workspace_id', ws).eq('form_id', form.id).in('status', ['draft', 'published']),
    supabase.from('client_profiles').select('id, display_name').eq('workspace_id', ws).is('archived_at', null).order('display_name').limit(500),
    supabase.from('form_requests').select('client_id').eq('workspace_id', ws).eq('form_id', form.id).is('answered_at', null).limit(1000),
    loadRequests(supabase, ws, { form: form.id }, 100),
    supabase.from('form_requests').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).eq('form_id', form.id).not('answered_at', 'is', null),
  ])
  if (versions.error || people.error || waiting.error) throw new Error('load_failed')
  const draft = versions.data.find((f) => f.status === 'draft'), live = versions.data.find((f) => f.status === 'published')
  const source = (draft ?? live)?.id
  const questions = await loadQuestions(supabase, [...(source ? [source] : []), ...sent.map((r) => r.questionnaire_id)])
  const mine = source ? questions.get(source) ?? [] : []
  const has = new Set(waiting.data.map((r) => r.client_id as string))
  return (
    <>
      <p className="muted">Send this form to any client, whenever you need it. You see their answers here and on their profile.</p>
      <div className="formstatus">
        <div className="card mini"><span className="small muted">Live now</span><strong>{live ? `${live.name} · v${live.version}` : 'Not published yet'}</strong>
          <span className="small muted">{live ? `Published ${when(live.published_at!)}` : 'Publish it to send it'}</span></div>
        <div className="card mini"><span className="small muted">Answers</span><strong>{count.count ?? 0}</strong>
          <span className="small muted">{has.size ? `Waiting for ${has.size} ${has.size === 1 ? 'client' : 'clients'}` : 'Nobody has it to answer'}</span></div>
        <div className="card mini"><span className="small muted">Questions</span><strong>{mine.length}</strong>
          <span className="small muted">{[...new Set(mine.map((q) => kindLabel(q.kind)))].join(', ')}</span></div>
      </div>
      {live ? (
        <div className="formuse">
          <section className="card panel" aria-labelledby="send-h">
            <div className="panelbar"><h2 id="send-h">Send to clients</h2>{draft ? <span className="small muted">They get v{live.version}, not your draft</span> : null}</div>
            {people.data.length ? <SendForm ws={ws} form={form.id} people={people.data.map((p) => ({ id: p.id, name: p.display_name, waiting: has.has(p.id) }))} />
              : <EmptyState icon="users" title="No active clients yet" action={<Link className="btn" href={`/coach/${ws}/invite`}>Invite a client</Link>}>Once a client joins, you can send them this form.</EmptyState>}
          </section>
          <section className="card panel" aria-labelledby="ans-h">
            <div className="panelbar"><h2 id="ans-h">Sent and answered</h2>{sent.length === 100 ? <span className="small muted">Latest 100</span> : null}</div>
            {sent.length ? <Responses ws={ws} rows={sent} questions={questions} heading="client" timeZone={timeZone} /> : <p className="panelempty">Nothing sent yet.</p>}
          </section>
        </div>
      ) : null}
      <FormBuilder key={form.id} ws={ws} purpose="custom" formId={form.id} initialName={draft?.name ?? live?.name ?? form.name} initial={mine} hasDraft={!!draft} liveVersion={live?.version ?? null} />
      <section className="card"><RemoveForm ws={ws} form={form.id} name={form.name} /></section>
    </>
  )
}
