import { STATE_TEXT, valueText, type Marker, type Rule } from '@/lib/app/habits'

const day = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })

// Seven labelled day markers. Each state has its own shape as well as colour, and a text label for
// screen readers, so nothing depends on colour alone.
export function HabitWeek({ markers, rule, done, due }: { markers: Marker[]; rule: Rule; done: number; due: number }) {
  return (
    <div className="habitweek">
      <ol aria-label="This week">
        {markers.map((m) => (
          <li key={m.date} className={`hm ${m.state}`} title={`${day(m.date)}: ${STATE_TEXT[m.state]}${m.value !== null ? ` (${valueText(rule, m.value)})` : ''}`}>
            <span aria-hidden="true">{m.label}</span>
            <span className="sr">{day(m.date)}: {STATE_TEXT[m.state]}{m.value !== null ? ` (${valueText(rule, m.value)})` : ''}</span>
          </li>
        ))}
      </ol>
      <span className="small"><strong>{done}</strong>/{due} {rule.per_week ? 'this week' : 'so far'}</span>
    </div>
  )
}
