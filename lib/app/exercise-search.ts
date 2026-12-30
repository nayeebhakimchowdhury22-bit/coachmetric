// Search for the programme builder's exercise picker. Every word typed has to match somewhere in the exercise's name,
// other names, muscle group or equipment, so "chest dumbbell" and "press inc" both work.
export type Findable = { name: string; muscle_group: string; aliases?: string[] | null; equipment_detail?: string | null }

// Short forms for equipment, read the same in a name and in what is typed.
const SHORT: Record<string, string> = { db: 'dumbbell', bb: 'barbell', kb: 'kettlebell', bw: 'bodyweight' }
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map((w) => SHORT[w] ?? w).join(' ')
const squash = (s: string) => s.replace(/ /g, '')

export function findExercises<T extends Findable>(items: T[], q: string): T[] {
  const words = plain(q).split(' ').filter(Boolean)
  if (!words.length) return items
  const phrase = words.join(' ')
  const scored: { x: T; s: number; i: number }[] = []
  items.forEach((x, i) => {
    const name = plain(x.name), other = (x.aliases ?? []).map(plain)
    const all = [name, ...other, plain(x.muscle_group), plain(x.equipment_detail ?? '')].join(' ')
    // "pullup" and "pull up" both find "Pull-Up".
    const joined = [name, ...other].some((n) => squash(n).includes(squash(phrase)))
    if (!joined && !words.every((w) => all.includes(w))) return
    const tight = squash(phrase)
    const s = [name, ...other].some((n) => squash(n) === tight) ? 0 : squash(name).startsWith(tight) ? 1 : words.every((w) => name.split(' ').some((n) => n.startsWith(w))) ? 2 : joined ? 3 : 4
    scored.push({ x, s, i })
  })
  return scored.sort((a, b) => a.s - b.s || a.i - b.i).map((r) => r.x)
}
