import test from 'node:test'
import assert from 'node:assert/strict'
import { PLANS } from '../components/pricing-plans.ts'
import { clientsLabel, costPerClient, fitFor, valueLine } from './pricing.ts'

test('each client count gets the right plan at every boundary', () => {
  const want: [number, string][] = [[0, 'Starter'], [1, 'Starter'], [5, 'Starter'], [6, 'Pro'], [25, 'Pro'], [39, 'Pro'], [40, 'Pro'],
    [41, 'Elite'], [75, 'Elite'], [100, 'Elite'], [149, 'Elite'], [150, 'Elite'], [151, 'Enterprise']]
  for (const [n, name] of want) assert.equal(fitFor(n).name, name, `${n} clients`)
})

test('prices, client limits and three selling points per plan', () => {
  assert.deepEqual(PLANS.map((p) => [p.name, p.price, p.upTo]), [['Starter', 0, 5], ['Pro', 25, 40], ['Elite', 50, 150], ['Enterprise', null, null]])
  for (const p of PLANS) {
    assert.equal(p.points.length, 3, p.name)
    assert.ok(p.points[0]!.includes(p.allowance), `${p.name}: the first point holds the client allowance`)
  }
})

test('cost per client is rounded to the nearest penny', () => {
  const want: [number, string][] = [[6, '4.17'], [10, '2.50'], [20, '1.25'], [25, '1.00'], [39, '0.64'], [40, '0.63'], [41, '1.22'], [50, '1.00'],
    [75, '0.67'], [100, '0.50'], [149, '0.34'], [150, '0.33']]
  for (const [n, cost] of want) assert.equal(costPerClient(n)!.toFixed(2), cost, `${n} clients`)
})

test('no cost per client where there is no price to divide', () => {
  for (const n of [0, 1, 5, 151, 200]) assert.equal(costPerClient(n), null, `${n} clients`)
})

test('the Elite 33p claim matches the price at full capacity', () => {
  const elite = PLANS.find((p) => p.key === 'elite')!
  assert.equal(Math.round((elite.price! / elite.upTo!) * 100), 33)
  assert.ok(elite.points.some((x) => x.includes('33p')))
})

test('client counts read correctly', () => {
  assert.equal(clientsLabel(0), '0 clients')
  assert.equal(clientsLabel(1), '1 client')
  assert.equal(clientsLabel(25), '25 clients')
  assert.equal(clientsLabel(200), '200+ clients')
})

test('the value line reads correctly for every kind of plan', () => {
  assert.equal(valueLine(0), 'Free until you have more than 5 clients.')
  assert.equal(valueLine(1), 'Coach 1 client for free.')
  assert.equal(valueLine(5), 'Coach 5 clients for free.')
  assert.equal(valueLine(25), 'Coach 25 clients for just £1.00 per client, per month.')
  assert.equal(valueLine(151), 'Custom pricing for your coaching business.')
})
