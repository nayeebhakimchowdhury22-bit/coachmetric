'use client'
import { useEffect, useRef } from 'react'

// Places a native popover next to whichever of its buttons is visible. On phones a popover with the
// `sheet` class rises from the bottom instead (CSS). Keeps aria-expanded on the buttons in step.
export function useAnchored(popId: string, opts: { align?: 'start' | 'end'; side?: 'below' | 'above'; onOpen?: () => void } = {}) {
  const ref = useRef(opts)
  useEffect(() => { ref.current = opts })
  useEffect(() => {
    const pop = document.getElementById(popId)
    if (!pop) return
    const before = (e: Event) => {
      const open = (e as ToggleEvent).newState === 'open'
      const btns = [...document.querySelectorAll<HTMLElement>(`[popovertarget="${popId}"]`)]
      btns.forEach((b) => b.setAttribute('aria-expanded', String(open)))
      if (!open) return
      const { align = 'end', side = 'below', onOpen } = ref.current
      for (const k of ['top', 'right', 'bottom', 'left', 'inset'] as const) pop.style.removeProperty(k)
      const btn = btns.find((b) => b.offsetParent !== null)
      const sheet = pop.classList.contains('sheet') && window.innerWidth < 768
      if (btn && !sheet) {
        const r = btn.getBoundingClientRect()
        pop.style.inset = 'auto'
        if (side === 'above') pop.style.bottom = `${Math.max(8, window.innerHeight - r.top + 6)}px`
        else pop.style.top = `${r.bottom + 6}px`
        if (align === 'start') pop.style.left = `${Math.max(8, r.left)}px`
        else pop.style.right = `${Math.max(8, window.innerWidth - r.right)}px`
      }
      onOpen?.()
    }
    pop.addEventListener('beforetoggle', before)
    return () => pop.removeEventListener('beforetoggle', before)
  }, [popId])
}

export const closePopovers = () => {
  document.querySelectorAll<HTMLElement>('[popover]').forEach((p) => { try { if (p.matches(':popover-open')) p.hidePopover() } catch { /* not open */ } })
}
