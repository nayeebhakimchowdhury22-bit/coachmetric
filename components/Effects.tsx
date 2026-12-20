'use client'
import { useEffect } from 'react'

// Scroll state only: `scrolled` once the page has moved (the sticky bars gain a hairline) and `far` once it is
// well down (the back-to-top button appears). The decorative layer that used to live here (magnetic buttons,
// tilting cards, pointer spotlight, scroll reveal and a custom cursor) was removed in the Dec 2026 redesign:
// the interface should respond to what people do, not move on its own.
export function Effects({ scope }: { scope: 'landing' | 'portal' | 'client' }) {
  useEffect(() => {
    const root = document.documentElement
    let ticking = false
    const onScroll = () => {
      if (ticking) return
      ticking = true
      requestAnimationFrame(() => { root.classList.toggle('scrolled', scrollY > 8); root.classList.toggle('far', scrollY > 600); ticking = false })
    }
    onScroll()
    addEventListener('scroll', onScroll, { passive: true })
    return () => removeEventListener('scroll', onScroll)
  }, [scope])
  return null
}

// Back to top: appears once the page has scrolled well down (the `far` class set by Effects).
export function BackToTop() {
  return (
    <button type="button" className="totop" aria-label="Back to top" title="Back to top"
      onClick={() => { scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); const m = document.getElementById('main'); if (m) { if (!m.hasAttribute('tabindex')) m.setAttribute('tabindex', '-1'); m.focus({ preventScroll: true }) } }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
    </button>
  )
}
