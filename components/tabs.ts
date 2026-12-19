// Navigation. Plain data, so server layouts can build it.
// `mobile` items also appear in the phone's bottom bar (five at most); the rest show in the desktop sidebar only.
import type { IconName } from './Icon'

export type Tab = { href: string; label: string; icon: IconName; exact?: boolean; mobile?: boolean; badge?: number; short?: string }
export type NavSection = { title: string; tabs: Tab[] }

export const clientTabs = (ws: string, alerts = 0): NavSection[] => [
  {
    title: 'My coaching',
    tabs: [
      { href: `/c/${ws}`, label: 'Today', icon: 'home', exact: true, mobile: true },
      { href: `/c/${ws}/train`, label: 'Train', icon: 'dumbbell', mobile: true },
      { href: `/c/${ws}/checkin`, label: 'Check-in', icon: 'check', mobile: true },
      { href: `/c/${ws}/progress`, label: 'Progress', icon: 'chart', mobile: true },
    ],
  },
  { title: 'Account', tabs: [{ href: `/c/${ws}/alerts`, label: 'Alerts', icon: 'bell', badge: alerts || undefined }, { href: `/c/${ws}/settings`, label: 'Settings', icon: 'settings', mobile: true }, { href: `/c/${ws}/help`, label: 'Help', icon: 'help' }] },
]

export const coachTabs = (ws: string, badges: { reviews?: number; skips?: number; requests?: number; imports?: boolean; alerts?: number } = {}): NavSection[] => [
  {
    title: 'Workspace',
    tabs: [
      { href: `/coach/${ws}`, label: 'Today', icon: 'home', exact: true, mobile: true },
      { href: `/coach/${ws}/alerts`, label: 'Alerts', icon: 'bell', badge: badges.alerts || undefined },
      { href: `/coach/${ws}/checkins`, label: 'Check-ins', icon: 'clipboard', mobile: true, badge: (badges.reviews ?? 0) + (badges.skips ?? 0) || undefined },
      { href: `/coach/${ws}/clients`, label: 'Clients', icon: 'users', mobile: true },
      { href: `/coach/${ws}/calendar`, label: 'Calendar', icon: 'calendar' },
      { href: `/coach/${ws}/requests`, label: 'Data requests', icon: 'shield', badge: badges.requests },
    ],
  },
  {
    title: 'Coaching',
    tabs: [
      { href: `/coach/${ws}/programmes`, label: 'Programmes', icon: 'dumbbell', mobile: true },
      { href: `/coach/${ws}/exercises`, label: 'Exercises', icon: 'activity' },
      { href: `/coach/${ws}/habits`, label: 'Habits', icon: 'flame' },
      { href: `/coach/${ws}/forms`, label: 'Forms', icon: 'check' },
      { href: `/coach/${ws}/invite`, label: 'Invite clients', short: 'Invite', icon: 'mail', mobile: true },
      // Shown only while the import switch is on: a switched-off feature is not advertised.
      ...(badges.imports ? [{ href: `/coach/${ws}/import`, label: 'Import a list', icon: 'upload' as const }] : []),
    ],
  },
  { title: 'Manage', tabs: [{ href: `/coach/${ws}/settings`, label: 'Settings', icon: 'settings' }, { href: `/coach/${ws}/billing`, label: 'Billing', icon: 'card' }, { href: `/coach/${ws}/help`, label: 'Help', icon: 'help' }] },
]
