'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'

const TRIED = 'cm-build-tried'
const GAP = 20_000 // at most one check in this many ms
const EVERY = 10 * 60_000

// After a release, an open tab keeps talking to the old version until the page is loaded again, on phones for days.
// So the page asks which build is live when someone moves to another page, comes back to the tab, and every ten minutes.
// Right after moving to a page, with nothing typed yet, it loads the new version by itself. Otherwise it offers to.
export function NewVersion({ build }: { build: string }) {
  const path = usePathname()
  const [stale, setStale] = useState(false)
  const [hidden, setHidden] = useState(false)
  const last = useRef(0), typed = useRef(false), first = useRef(true)

  const check = useCallback(async (moved: boolean) => {
    if (!moved && Date.now() - last.current < GAP) return
    last.current = Date.now()
    try {
      const r = await fetch('/api/version', { cache: 'no-store' })
      const live = r.ok ? (await r.json()).build : null
      if (typeof live !== 'string' || live === build) return
      // One automatic try per release: if it still comes back old, the person is asked instead of looping.
      let tried: string | null = live
      try { tried = sessionStorage.getItem(TRIED); sessionStorage.setItem(TRIED, live) } catch { /* storage off: ask */ }
      if (moved && !typed.current && tried !== live && !document.querySelector('dialog[open]')) return location.reload()
      setStale(true); setHidden(false)
    } catch { /* offline: the next check will tell */ }
  }, [build])

  useEffect(() => {
    typed.current = false
    if (first.current) { first.current = false; return }
    void check(true)
  }, [path, check])

  useEffect(() => {
    const touched = () => { typed.current = true }
    const back = () => { if (document.visibilityState === 'visible') void check(false) }
    const t = setInterval(back, EVERY)
    document.addEventListener('input', touched, true)
    document.addEventListener('visibilitychange', back)
    window.addEventListener('pageshow', back)
    return () => { clearInterval(t); document.removeEventListener('input', touched, true); document.removeEventListener('visibilitychange', back); window.removeEventListener('pageshow', back) }
  }, [check])

  return (
    <div role="status" className={stale && !hidden ? 'newver' : undefined}>
      {stale && !hidden ? <><p>CoachMetric has been updated. Refresh to use the new version.</p>
        <button type="button" className="btn" onClick={() => location.reload()}>Refresh</button>
        <button type="button" className="newver-x" onClick={() => setHidden(true)}>Later</button></> : null}
    </div>
  )
}
