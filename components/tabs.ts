// Navigation tabs. Plain data, so server layouts can build them.
export type Tab = { href: string; label: string; exact?: boolean }

export const clientTabs = (ws: string): Tab[] => [
  { href: `/c/${ws}`, label: 'Today', exact: true },
  { href: `/c/${ws}/train`, label: 'Train' },
  { href: `/c/${ws}/checkin`, label: 'Check-in' },
  { href: `/c/${ws}/progress`, label: 'Progress' },
  { href: `/c/${ws}/settings`, label: 'Settings' },
]

export const coachTabs = (ws: string): Tab[] => [
  { href: `/coach/${ws}`, label: 'Today', exact: true },
  { href: `/coach/${ws}/clients`, label: 'Clients' },
  { href: `/coach/${ws}/programmes`, label: 'Programmes' },
  { href: `/coach/${ws}/invite`, label: 'Invite' },
  { href: `/coach/${ws}/billing`, label: 'Billing' },
]
