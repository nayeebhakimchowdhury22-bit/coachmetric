import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { TIERS, ruleText, type Rule } from '@/lib/app/habits'
import { HabitBuilder, ArchiveHabit, BLANK } from './HabitBuilder'

export const dynamic = 'force-dynamic'

// CM15 habit library, grouped by tier. Editing opens the same builder with the phone preview.
export default async function Habits({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ edit?: string }> }) {
  const { ws } = await params
  const { edit } = await searchParams
  const { supabase, today } = await loadCoach(ws)
  const [habits, assigned] = await Promise.all([
    supabase.from('habits').select('id, name, kind, unit, rule_min, rule_max, per_week, tier, cue, metric_key, archived_at').eq('workspace_id', ws).order('name').limit(300),
    supabase.from('habit_assignments').select('habit_id').eq('workspace_id', ws).or(`ends_on.is.null,ends_on.gte.${today}`).limit(2000),
  ])
  const count = (id: string) => (assigned.data ?? []).filter((a) => a.habit_id === id).length
  const rule = (h: { kind: string; rule_min: number | null; rule_max: number | null; per_week: number | null; unit: string | null }): Rule =>
    ({ kind: h.kind as Rule['kind'], lo: h.rule_min === null ? null : Number(h.rule_min), hi: h.rule_max === null ? null : Number(h.rule_max), per_week: h.per_week, unit: h.unit })
  const editing = (habits.data ?? []).find((h) => h.id === edit)
  const live = (habits.data ?? []).filter((h) => !h.archived_at)
  const archived = (habits.data ?? []).filter((h) => h.archived_at)
  return (
    <>
      <h1 style={{ marginBottom: 4 }}>Habits</h1>
      <p className="muted" style={{ marginTop: 0 }}>Small daily behaviours your clients tick off on their Today page. Assign them from a client's page.</p>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>{editing ? `Edit ${editing.name}` : 'New habit'}</h2>
        <HabitBuilder key={editing?.id ?? 'new'} ws={ws} today={today} initial={editing ? { id: editing.id, name: editing.name, kind: editing.kind, unit: editing.unit ?? '',
          lo: editing.rule_min === null ? null : Number(editing.rule_min), hi: editing.rule_max === null ? null : Number(editing.rule_max), perWeek: editing.per_week,
          tier: editing.tier, cue: editing.cue ?? '', metric: editing.metric_key } : BLANK} />
        {editing ? <p className="small"><Link href={`/coach/${ws}/habits`}>Cancel editing</Link></p> : null}
      </section>
      {TIERS.map((t) => {
        const list = live.filter((h) => h.tier === t.k)
        return (
          <details key={t.k} className="card" open={t.k === 'foundation' || list.length > 0}>
            <summary className="tierhead"><h2 style={{ margin: 0 }}>{t.label}</h2> <span className="small muted">{list.length} {list.length === 1 ? 'habit' : 'habits'}</span></summary>
            <p className="small muted">{t.hint}</p>
            {!list.length ? <p className="empty">None yet.</p> : (
              <ul className="list">{list.map((h) => (
                <li key={h.id}>
                  <span><strong>{h.name}</strong><br /><span className="small muted">{ruleText(rule(h))}{h.metric_key ? ` · from their ${h.metric_key === 'steps' ? 'steps' : 'sleep'}` : ''} · {count(h.id)} assigned</span></span>
                  <span><Link className="btn small secondary" href={`/coach/${ws}/habits?edit=${h.id}`}>Edit</Link> <ArchiveHabit ws={ws} id={h.id} archived={false} /></span>
                </li>
              ))}</ul>
            )}
          </details>
        )
      })}
      {archived.length ? (
        <details className="card"><summary><h2 style={{ display: 'inline', margin: 0 }}>Archived</h2></summary>
          <ul className="list">{archived.map((h) => <li key={h.id}><span>{h.name}</span><ArchiveHabit ws={ws} id={h.id} archived /></li>)}</ul>
        </details>
      ) : null}
    </>
  )
}
