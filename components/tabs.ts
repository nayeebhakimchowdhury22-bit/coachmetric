// Navigation. Plain data, so server layouts can build it.
// `mobile` items also appear in the phone's bottom bar (five at most; coaches get four plus More); the rest show in the sidebar,
// and on phones in the account menu.
import type { IconName } from './Icon'

// `key` is the letter for the G-then-letter keyboard shortcut (coach portal).
// `hide` keeps a page out of the sidebar and More sheet (it is reached another way, such as the bell or the New menu)
// but leaves it in search and the G-then-letter shortcuts.
export type Tab = { href: string; label: string; icon: IconName; exact?: boolean; mobile?: boolean; badge?: number; short?: string; also?: string[]; key?: string; hide?: boolean }
export type NavSection = { title: string; tabs: Tab[] }

// `messages` is the unread count when the coach has turned messages on for this client, otherwise null.
export const clientTabs = (ws: string, alerts = 0, messages: number | null = null, nutrition = true): NavSection[] => [
  {
    title: 'My coaching',
    tabs: [
      { href: `/c/${ws}`, label: 'Today', icon: 'home', exact: true, mobile: true },
      { href: `/c/${ws}/train`, label: 'Train', icon: 'dumbbell', mobile: true },
      { href: `/c/${ws}/checkin`, label: 'Check-in', icon: 'check', mobile: true },
      { href: `/c/${ws}/progress`, label: 'Progress', icon: 'chart', mobile: true },
      ...(messages === null ? [] : [{ href: `/c/${ws}/messages`, label: 'Messages', icon: 'message' as const, badge: messages || undefined }]),
      ...(nutrition ? [{ href: `/c/${ws}/nutrition`, label: 'Nutrition', icon: 'utensils' as const }] : []),
      { href: `/c/${ws}/photos`, label: 'Photos', icon: 'image' },
      { href: `/c/${ws}/board`, label: 'Board', icon: 'megaphone' },
    ],
  },
  // On phones these sit in the "More" sheet; the bell in the top bar also opens Alerts.
  { title: 'Account', tabs: [{ href: `/c/${ws}/alerts`, label: 'Alerts', icon: 'bell', badge: alerts || undefined }, { href: `/c/${ws}/devices`, label: 'Connected devices', short: 'Devices', icon: 'watch' }, { href: `/c/${ws}/settings`, label: 'Settings', icon: 'settings' }, { href: `/c/${ws}/help`, label: 'Help', icon: 'help' }] },
]

// Coach portal. Admin pages (billing, data requests, list import) live inside Settings, so the sidebar
// stays short; Settings carries the data-request counter so an open request is never hidden.
export const coachTabs = (ws: string, badges: { reviews?: number; skips?: number; requests?: number; alerts?: number; messages?: number } = {}, nutrition = true): NavSection[] => [
  {
    title: 'Workspace',
    tabs: [
      { href: `/coach/${ws}`, label: 'Today', icon: 'home', exact: true, mobile: true, key: 't' },
      // Alerts live behind the bell in the top bar, so the sidebar doesn't repeat them with a second 99+ counter.
      { href: `/coach/${ws}/alerts`, label: 'Alerts', icon: 'bell', badge: badges.alerts || undefined, key: 'a', hide: true },
      { href: `/coach/${ws}/checkins`, label: 'Check-ins', icon: 'clipboard', mobile: true, badge: badges.reviews || undefined, also: [`/coach/${ws}/review`], key: 'k' },
      { href: `/coach/${ws}/clients`, label: 'Clients', icon: 'users', mobile: true, key: 'c' },
      { href: `/coach/${ws}/messages`, label: 'Messages', icon: 'message', mobile: true, badge: badges.messages || undefined, key: 'm' },
      // Inviting starts from the New menu, Today and Clients; the page stays reachable by search and G then I.
      { href: `/coach/${ws}/invite`, label: 'Invite clients', short: 'Invite', icon: 'userPlus', key: 'i', hide: true },
      { href: `/coach/${ws}/calendar`, label: 'Calendar', icon: 'calendar', key: 'l' },
    ],
  },
  {
    title: 'Coaching',
    tabs: [
      { href: `/coach/${ws}/programmes`, label: 'Programmes', icon: 'dumbbell', key: 'p' },
      { href: `/coach/${ws}/exercises`, label: 'Exercises', icon: 'activity', key: 'e' },
      { href: `/coach/${ws}/habits`, label: 'Habits', icon: 'flame', key: 'h' },
      // Switched off, it leaves the sidebar; search and Settings still lead to the switch.
      { href: `/coach/${ws}/nutrition`, label: 'Nutrition Planning', short: 'Nutrition', icon: 'utensils', key: 'n', hide: !nutrition },
      { href: `/coach/${ws}/wearables`, label: 'Wearable insights', short: 'Wearables', icon: 'watch', key: 'w' },
      { href: `/coach/${ws}/forms`, label: 'Forms', icon: 'check', key: 'f' },
      { href: `/coach/${ws}/board`, label: 'Noticeboard', short: 'Board', icon: 'megaphone', key: 'b' },
    ],
  },
  {
    title: 'Manage',
    tabs: [
      { href: `/coach/${ws}/settings`, label: 'Settings', icon: 'settings', badge: badges.requests || undefined, key: 's',
        also: [`/coach/${ws}/billing`, `/coach/${ws}/requests`, `/coach/${ws}/import`] },
      { href: `/coach/${ws}/help`, label: 'Help', icon: 'help' },
    ],
  },
]
