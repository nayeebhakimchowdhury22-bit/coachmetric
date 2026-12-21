// The public price list. Prices and client limits set by the founder on 20 Dec 2026, wording on 21 Dec 2026.
// Every plan has every feature; plans differ only by how many active clients they hold.
export type Plan = {
  key: string; name: string
  price: number | null // pounds a month; null means agreed with the coach
  upTo: number | null // active clients included; null means no fixed limit
  blurb: string
  points: [string, string, string]
  allowance: string // the part of the first point shown in bold
  cta: string
}
export const PLANS: Plan[] = [
  { key: 'starter', name: 'Starter', price: 0, upTo: 5, cta: 'Start for free', allowance: '5 active clients',
    blurb: 'Start your coaching business with professional tools from day one.',
    points: ['Coach up to 5 active clients.', 'Deliver personalised training and nutrition plans.', 'Free forever within your client allowance.'] },
  { key: 'pro', name: 'Pro', price: 25, upTo: 40, cta: 'Grow your business', allowance: '40 active clients',
    blurb: 'Grow your client base without growing your admin.',
    points: ['Manage up to 40 active clients.', 'Streamline check-ins, feedback and progress tracking.', 'Grow your roster without per-client charges.'] },
  { key: 'elite', name: 'Elite', price: 50, upTo: 150, cta: 'Scale your coaching', allowance: '150 active clients',
    blurb: 'Deliver personalised coaching at scale.',
    points: ['Manage up to 150 active clients.', 'Identify declining adherence and clients needing attention.', 'Just 33p per client per month at full capacity.'] },
  // Says "client operations", not "coaching team": a workspace has one coach today, with no team accounts.
  { key: 'enterprise', name: 'Enterprise', price: null, upTo: null, cta: 'Speak to our team', allowance: '150 active clients',
    blurb: 'For established coaching businesses with ambitious growth plans.',
    points: ['Support over 150 active clients.', 'Centralise your client operations in one place.', 'Bespoke pricing tailored to your business.'] },
]

// The top of the client slider stands for "this many or more".
export const MAX_CLIENTS = 200

export const fitFor = (clients: number): Plan => PLANS.find((p) => p.upTo === null || clients <= p.upTo)!

export const clientsLabel = (clients: number) =>
  `${clients >= MAX_CLIENTS ? `${MAX_CLIENTS}+` : clients} ${clients === 1 ? 'client' : 'clients'}`

// Pounds per client each month to the nearest penny, or null when the plan is free or priced by agreement.
export function costPerClient(clients: number): number | null {
  const { price } = fitFor(clients)
  return price && clients > 0 ? Math.round((price * 100) / clients) / 100 : null
}

export function valueLine(clients: number): string {
  const plan = fitFor(clients)
  const cost = costPerClient(clients)
  if (cost !== null) return `Coach ${clientsLabel(clients)} for just £${cost.toFixed(2)} per client, per month.`
  if (plan.price === null) return 'Custom pricing for your coaching business.'
  return clients === 0 ? `Free until you have more than ${plan.upTo} clients.` : `Coach ${clientsLabel(clients)} for free.`
}
