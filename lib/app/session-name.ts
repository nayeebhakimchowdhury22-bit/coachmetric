// "Day 3: Conditioning and mobility" reads better as a small label and a title. Only a clear "Day N" or
// "Session N" prefix followed by a separator and a name is split; anything else keeps the coach's full wording.
export function splitSessionName(name: string): { day: string | null; title: string } {
  const m = /^\s*(day|session)\s+(\d{1,2}|[a-h])\s*(?::|\s[-–—|·/]\s|[–—])\s*(\S.*)$/i.exec(name)
  if (!m || m[3]!.trim().length < 2) return { day: null, title: name.trim() }
  const word = m[1]!.toLowerCase() === 'day' ? 'Day' : 'Session'
  return { day: `${word} ${m[2]!.toUpperCase()}`, title: m[3]!.trim() }
}

export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
// "7 exercises · 19 sets"
export const sessionSize = (exercises: number, sets: number) => `${plural(exercises, 'exercise')} · ${plural(sets, 'set')}`
