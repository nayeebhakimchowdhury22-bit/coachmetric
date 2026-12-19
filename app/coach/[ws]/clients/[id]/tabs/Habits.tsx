import { HabitWeek } from '@/components/HabitWeek'
import { loadHabits, lockedText } from '@/lib/app/habit-data'
import { TIERS, ruleText } from '@/lib/app/habits'
import { AssignHabit, AssignmentButtons } from '../HabitControls'
import { label, type Ctx } from './ctx'

export async function HabitsTab({ supabase, ws, id, client, today }: Ctx) {
  const [habitCards, habitLib] = await Promise.all([
    loadHabits(supabase, id, today),
    supabase.from('habits').select('id, name, tier').eq('workspace_id', ws).is('archived_at', null).order('name').limit(300),
  ])
  return (
    <div className="tabgrid">
      <section className="card panel">
        <div className="panelbar"><h2>Habits</h2><span className="small muted">{habitCards.length ? `${habitCards.length} assigned` : ''}</span></div>
        {!habitCards.some((h) => h.tier === 'foundation') ? <p className="panelnote small muted">Assign a Foundation habit first. Growth and Mastery habits stay locked until every Foundation habit reaches 75% over the last 30 days.</p> : null}
        {!habitCards.length ? <p className="panelempty">No habits assigned.</p> : (
          <div className="habitlist">{habitCards.map((h) => (
            <div key={h.id} className="habitrow">
              <div className="spread">
                <span><strong>{h.name}</strong> <span className="pill grey">{TIERS.find((t) => t.k === h.tier)?.label}</span>{h.paused ? <> <span className="pill grey">Paused</span></> : null}{h.locked ? <> <span className="pill warn">Locked</span></> : null}</span>
                {!client.archived_at ? <AssignmentButtons ws={ws} clientId={id} id={h.id} paused={h.paused} /> : null}
              </div>
              <span className="small muted">{ruleText(h.rule)} · from {label(h.starts_on)}{h.ends_on ? ` to ${label(h.ends_on)}` : ''}</span>
              <HabitWeek markers={h.week.markers} rule={h.rule} done={h.week.done} due={h.week.due} />
              <span className="small">Last 30 days: {h.opportunities ? <><strong>{h.successes}/{h.opportunities}</strong> ({Math.floor((100 * h.successes) / h.opportunities)}%){h.met ? ' · reaches 75%' : ' · below 75%'}</> : 'not enough history yet'}</span>
              {h.locked ? <span className="small muted">{lockedText(habitCards, today, true)}</span> : null}
            </div>
          ))}</div>
        )}
      </section>
      {!client.archived_at ? (
        <section className="card panel">
          <div className="panelbar"><h2>Assign a habit</h2></div>
          <div className="panelbody">
            <AssignHabit ws={ws} clientId={id} today={today} habits={(habitLib.data ?? []).map((h) => ({ id: h.id, label: `${h.name} (${TIERS.find((t) => t.k === h.tier)?.label})` }))} />
          </div>
        </section>
      ) : null}
    </div>
  )
}
