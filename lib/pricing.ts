// Which plan fits a number of clients, and what it works out at per client. The price list is in
// components/pricing-plans.ts.
import { PLANS, type Plan } from '../components/pricing-plans.ts'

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
