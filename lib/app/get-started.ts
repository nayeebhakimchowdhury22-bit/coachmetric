import type { StartStep } from '@/components/GetStarted'

// The steps for a coach who has not replied to a check-in yet; nothing once they have.
export function startSteps(ws: string, s: { invited: boolean; joined: string[]; assigned: boolean; replied: boolean; waiting: string | null }): StartStep[] | null {
  if (s.replied) return null
  const c = `/coach/${ws}`
  return [
    { key: 'invite', title: 'Invite your first client', body: 'Enter their email address. We send them a link to join.', done: s.invited || s.joined.length > 0, href: `${c}/invite`, cta: 'Invite a client' },
    { key: 'programme', title: 'Give them a programme', body: s.joined.length ? 'Pick one of the ready-made templates, or build your own, then assign it.' : 'You can choose or build one now, and assign it once they join.', done: s.assigned,
      href: `${c}/programmes/templates`, cta: 'Choose a programme' },
    { key: 'reply', title: 'Reply to their first check-in', body: s.waiting ? 'One is waiting for you now.' : 'Clients check in once a week. We’ll show it here when the first one arrives.', done: false,
      href: s.waiting ? `${c}/review/${s.waiting}` : `${c}/checkins`, cta: s.waiting ? 'Reply now' : 'See check-ins' },
  ]
}
