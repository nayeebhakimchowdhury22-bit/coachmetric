// In-app alerts (CM18). Pure, so node --test can run it. The database writes alerts; this decides what
// they say and where they open. Links are built from the stored record ids, never from anything the
// browser sends, and the page they open checks access again.
import type { IconName } from '../../components/Icon.tsx'

export type AlertRow = { id: string; kind: string; created_at: string; read_at: string | null; client_id: string | null; subject_id: string | null }
export type Role = 'coach' | 'client'

export const KINDS: Record<string, { role: Role | 'both'; icon: IconName; setting: string }> = {
  checkin_submitted: { role: 'coach', icon: 'clipboard', setting: 'A client sends a check-in' },
  skip_requested: { role: 'coach', icon: 'calendar', setting: 'A client asks to skip a check-in' },
  rights_requested: { role: 'coach', icon: 'shield', setting: 'A client makes a data request' },
  client_joined: { role: 'coach', icon: 'userPlus', setting: 'A client accepts your invitation' },
  intake_completed: { role: 'coach', icon: 'check', setting: 'A client finishes their starting questions' },
  form_answered: { role: 'coach', icon: 'clipboard', setting: 'A client answers a form you sent' },
  feedback_sent: { role: 'client', icon: 'mail', setting: 'Your coach sends feedback' },
  form_sent: { role: 'client', icon: 'clipboard', setting: 'Your coach sends you a form' },
  programme_assigned: { role: 'client', icon: 'dumbbell', setting: 'Your coach gives you a programme' },
  board_posted: { role: 'client', icon: 'megaphone', setting: 'Your coach posts on the board' },
  reminder: { role: 'client', icon: 'bell', setting: 'Reminders' },
  message_received: { role: 'both', icon: 'message', setting: 'A new message arrives' },
}
export const kindsFor = (role: Role) => Object.entries(KINDS).filter(([k, v]) => (v.role === role || v.role === 'both') && k !== 'reminder').map(([k]) => k)

const weekText = (iso?: string) => iso ? ` for the week of ${new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}` : ''

export function alertText(kind: string, name: string | null, week?: string, title?: string): string {
  const who = name ?? 'A client'
  switch (kind) {
    case 'checkin_submitted': return `${who} sent their check-in${weekText(week)}`
    case 'skip_requested': return `${who} asked to skip a check-in${weekText(week)}`
    case 'rights_requested': return `${who} made a data request`
    case 'client_joined': return `${who} accepted your invitation`
    case 'intake_completed': return `${who} finished their starting questions`
    case 'form_answered': return title ? `${who} answered ${title}` : `${who} answered your form`
    case 'form_sent': return title ? `Your coach sent you a form: ${title}` : 'Your coach sent you a form'
    case 'feedback_sent': return `Your coach sent feedback on your check-in${weekText(week)}`
    case 'programme_assigned': return 'Your coach gave you a programme'
    case 'board_posted': return title ? `New on the board: ${title}` : 'Your coach posted on the board'
    case 'reminder': return 'Your weekly check-in is open'
    // The coach's alert carries the client's name; the client's has none.
    case 'message_received': return name ? `${name} sent you a message` : 'Your coach sent you a message'
    default: return 'Something changed'
  }
}

export function alertLink(ws: string, a: Pick<AlertRow, 'kind' | 'client_id' | 'subject_id'>, role?: Role): string {
  const coach = `/coach/${ws}`, client = `/c/${ws}`
  switch (a.kind) {
    case 'checkin_submitted': return a.subject_id ? `${coach}/review/${a.subject_id}` : `${coach}/checkins`
    case 'skip_requested': return `${coach}/checkins?view=skips`
    case 'rights_requested': return `${coach}/requests`
    case 'client_joined': return a.client_id ? `${coach}/clients/${a.client_id}` : `${coach}/clients`
    case 'intake_completed': return a.client_id ? `${coach}/clients/${a.client_id}#intake` : `${coach}/clients`
    case 'form_answered': return a.client_id ? `${coach}/clients/${a.client_id}?tab=checkins#forms` : `${coach}/forms`
    case 'form_sent': return a.subject_id ? `${client}/forms/${a.subject_id}` : `${client}/checkin`
    case 'feedback_sent': return `${client}/checkin`
    case 'programme_assigned': return `${client}/train`
    case 'board_posted': return a.subject_id ? `${client}/board/${a.subject_id}` : `${client}/board`
    case 'reminder': return `${client}/checkin`
    case 'message_received': return role === 'coach' ? (a.client_id ? `${coach}/messages/${a.client_id}` : `${coach}/messages`) : `${client}/messages`
    default: return KINDS[a.kind]?.role === 'client' ? client : coach
  }
}

// Unread first, then recent read ones; both newest first, like any inbox. (Check-ins that still need a
// reply wait in the Check-ins queue, oldest first, so nothing is lost at the bottom of this list.)
export function splitAlerts<T extends AlertRow>(rows: T[]) {
  const unread = rows.filter((r) => !r.read_at).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
  const earlier = rows.filter((r) => r.read_at).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
  return { unread, earlier }
}
