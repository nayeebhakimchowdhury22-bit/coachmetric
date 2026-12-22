'use client'
import { createContext, useCallback, useContext, useMemo, useState } from 'react'

// How many measurements are logged on a day, shared between the Daily log and the week above it, so the row, the
// count and the day's mark change together when something is saved (the server's own figures follow in the background).
type Ctx = { counts: Record<string, number>; report: (date: string, logged: number) => void }
const C = createContext<Ctx>({ counts: {}, report: () => {} })

export function DayCounts({ children }: { children: React.ReactNode }) {
  const [counts, setCounts] = useState<Record<string, number>>({})
  const report = useCallback((date: string, logged: number) => setCounts((c) => (c[date] === logged ? c : { ...c, [date]: logged })), [])
  return <C.Provider value={useMemo(() => ({ counts, report }), [counts, report])}>{children}</C.Provider>
}
export const useDayCounts = () => useContext(C)
