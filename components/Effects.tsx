'use client'
import { useEffect } from 'react'
import { usePathname } from 'next/navigation'

// Premium interaction layer, opt-in by data attributes so server pages stay plain HTML:
//   data-magnetic   button drifts toward the pointer (a few px), springs back on leave
//   data-tilt       card tilts toward the pointer in 3D (max a few degrees)
//   data-spotlight  a soft light follows the pointer inside the card (CSS reads --mx/--my)
//   data-reveal     fades and rises into view once, when scrolled to
// plus, for scope="landing" and "client", a custom cursor ring and the nav that tightens on scroll.
// Everything is decoration: with reduced motion, touch-only screens, or no JavaScript, the page is the same
// page without the movement. Pointer work runs once per animation frame.
// Cards that get the pointer spotlight without needing the attribute: the portal's KPI cards and panels.
const SPOT = '[data-spotlight], .app .statcard, .app .card.panel, .app .welcome, .app.client .content .card'
// Client portal: its cards rise into view as they are scrolled to, without each page marking them.
const CLIENT_REVEAL = '.app.client .content .card:not(.card .card):not(.tasklist *)'

export function Effects({ scope }: { scope: 'landing' | 'portal' | 'client' }) {
  const path = usePathname()

  // Scroll reveal: re-scan on every navigation, since client navigation swaps the page content.
  useEffect(() => {
    const root = document.documentElement
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (scope === 'client') document.querySelectorAll<HTMLElement>(CLIENT_REVEAL).forEach((el) => { if (!el.hasAttribute('data-reveal')) el.setAttribute('data-reveal', '') })
    const els = [...document.querySelectorAll<HTMLElement>('[data-reveal]:not(.in)')]
    if (still || !('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return }
    root.classList.add('reveal-on')
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 })
    // Anything already on screen shows straight away, so the first paint never waits on a fade.
    for (const el of els) {
      const r = el.getBoundingClientRect()
      if (r.top < innerHeight && r.bottom > 0) el.classList.add('in'); else io.observe(el)
    }
    return () => io.disconnect()
  }, [path, scope])

  useEffect(() => {
    const root = document.documentElement
    const fine = matchMedia('(hover: hover) and (pointer: fine)').matches
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const cleanups: (() => void)[] = []

    // Sticky nav state for the landing page (and the portal top bar): a class once the page has scrolled.
    let ticking = false
    const onScroll = () => {
      if (ticking) return
      ticking = true
      requestAnimationFrame(() => { root.classList.toggle('scrolled', scrollY > 8); root.classList.toggle('far', scrollY > 600); ticking = false })
    }
    onScroll()
    addEventListener('scroll', onScroll, { passive: true })
    cleanups.push(() => removeEventListener('scroll', onScroll))

    if (fine) {
      let frame = 0, lastEv: PointerEvent | null = null
      let magnet: HTMLElement | null = null, tilt: HTMLElement | null = null
      const reset = (el: HTMLElement | null, kind: 'm' | 't') => {
        if (!el) return
        if (kind === 'm') el.style.removeProperty('--mgx'), el.style.removeProperty('--mgy')
        else el.style.removeProperty('--rx'), el.style.removeProperty('--ry')
        el.classList.remove(kind === 'm' ? 'magnet' : 'tilting')
      }
      const ring = scope !== 'portal' && !still ? document.createElement('div') : null
      if (ring) { ring.className = 'cursor gone'; ring.setAttribute('aria-hidden', 'true'); document.body.append(ring); root.classList.add('has-cursor') }
      const tick = () => {
        frame = 0
        const e = lastEv
        if (!e) return
        const t = e.target instanceof Element ? e.target : null
        if (ring) {
          ring.classList.remove('gone')
          ring.style.translate = `${e.clientX}px ${e.clientY}px`
          ring.classList.toggle('on-link', !!t?.closest('a, button, summary, [role=button], label, select'))
          ring.classList.toggle('on-text', !!t?.closest('input, textarea, [contenteditable]'))
        }
        // Spotlight: position inside the hovered card.
        const spot = t?.closest<HTMLElement>(SPOT)
        if (spot) { const r = spot.getBoundingClientRect(); spot.style.setProperty('--mx', `${e.clientX - r.left}px`); spot.style.setProperty('--my', `${e.clientY - r.top}px`) }
        if (still) return
        const m = t?.closest<HTMLElement>('[data-magnetic]') ?? null
        if (m !== magnet) { reset(magnet, 'm'); magnet = m }
        if (m) {
          const r = m.getBoundingClientRect()
          m.classList.add('magnet')
          m.style.setProperty('--mgx', `${((e.clientX - r.left) / r.width - 0.5) * 10}px`)
          m.style.setProperty('--mgy', `${((e.clientY - r.top) / r.height - 0.5) * 8}px`)
        }
        const k = t?.closest<HTMLElement>('[data-tilt]') ?? null
        if (k !== tilt) { reset(tilt, 't'); tilt = k }
        if (k) {
          const r = k.getBoundingClientRect(), max = Number(k.dataset.tilt) || 6
          k.classList.add('tilting')
          k.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * max}deg`)
          k.style.setProperty('--rx', `${-((e.clientY - r.top) / r.height - 0.5) * max}deg`)
        }
      }
      const onMove = (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; lastEv = e; if (!frame) frame = requestAnimationFrame(tick) }
      const onLeave = () => { reset(magnet, 'm'); reset(tilt, 't'); magnet = tilt = null; ring?.classList.add('gone') }
      const onEnter = () => ring?.classList.remove('gone')
      const onDown = () => ring?.classList.add('down')
      const onUp = () => ring?.classList.remove('down')
      addEventListener('pointermove', onMove, { passive: true })
      document.addEventListener('pointerleave', onLeave)
      document.addEventListener('pointerenter', onEnter)
      addEventListener('pointerdown', onDown, { passive: true })
      addEventListener('pointerup', onUp, { passive: true })
      cleanups.push(() => {
        removeEventListener('pointermove', onMove); document.removeEventListener('pointerleave', onLeave); document.removeEventListener('pointerenter', onEnter)
        removeEventListener('pointerdown', onDown); removeEventListener('pointerup', onUp)
        if (frame) cancelAnimationFrame(frame)
        ring?.remove(); root.classList.remove('has-cursor')
      })
    }
    return () => cleanups.forEach((f) => f())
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
