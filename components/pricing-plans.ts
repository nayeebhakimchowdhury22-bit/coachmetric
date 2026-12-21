// The price list shown on the landing page and the billing page. Prices and client limits set by the founder on 20 Dec 2026.
// Every plan has every feature; plans differ only by how many active clients they hold.
type Plan = { key: string; name: string; price: number | null; upTo: number | null; blurb: string; points: string[]; cta: string }
export const PLANS: Plan[] = [
  { key: 'starter', name: 'Starter', price: 0, upTo: 5, blurb: 'Try it properly with your first few clients.', cta: 'Join now',
    points: ['Up to 5 active clients', 'Every feature included', 'Free for as long as you stay at 5'] },
  { key: 'pro', name: 'Pro', price: 25, upTo: 40, blurb: 'For a coaching business that is finding its feet.', cta: 'Join now',
    points: ['Up to 40 active clients', 'Every feature included', 'Room to grow from 6 to 40 clients'] },
  { key: 'elite', name: 'Elite', price: 50, upTo: 150, blurb: 'For a full roster and a busy Monday.', cta: 'Join now',
    points: ['Up to 150 active clients', 'Every feature included', 'Built to stay quick past 100 clients'] },
  { key: 'enterprise', name: 'Enterprise', price: null, upTo: null, blurb: 'Coaching more than 150 people? We will shape a plan around you.', cta: 'Get in touch',
    points: ['More than 150 active clients', 'Every feature included', 'Pricing agreed with you'] },
]
