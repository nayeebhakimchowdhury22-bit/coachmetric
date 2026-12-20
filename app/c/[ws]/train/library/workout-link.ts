// The workout in progress on this device, if any, so the library can offer a way straight back to it.
// Reads the logger's own drafts (WorkoutLogger keeps them in localStorage for 12 hours); browsing never writes them.
export function usableWorkout(ws: string, now = Date.now()): string | null {
  const prefix = `cm-workout-draft:${ws}:`
  let best: { id: string; at: number } | null = null
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k?.startsWith(prefix)) continue
      const at = Date.parse((JSON.parse(localStorage.getItem(k) ?? '{}') as { savedAt?: string }).savedAt ?? '')
      if (Number.isFinite(at) && now - at < 12 * 3600 * 1000 && (!best || at > best.at)) best = { id: k.slice(prefix.length), at }
    }
  } catch { return null }
  return best?.id ?? null
}
