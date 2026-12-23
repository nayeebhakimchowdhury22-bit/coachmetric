import { addDays } from '../domain/dates.ts'

export type StripDay = { d: string; logged: number; of: number; state: 'none' | 'some' | 'all' }

// The last seven days ending today, each with how many of the client's measurements were logged.
// `meals` adds the question about the coach's meals on the days it applies.
// "all" means every measurement they track; an empty day is "none", never zero.
export function dayStrip(today: string, entries: { local_date: string; metric_key: string }[], tracked: number,
  meals: { date: string; asked: boolean; answer: unknown }[] = []): StripDay[] {
  const out: StripDay[] = []
  for (let i = 6; i >= 0; i--) {
    const d = addDays(today, -i)
    const m = meals.find((x) => x.date === d)
    const of = tracked + (m?.asked ? 1 : 0)
    const logged = new Set(entries.filter((e) => e.local_date === d).map((e) => e.metric_key)).size + (m?.answer ? 1 : 0)
    out.push({ d, logged, of, state: logged === 0 ? 'none' : of > 0 && logged >= of ? 'all' : 'some' })
  }
  return out
}
