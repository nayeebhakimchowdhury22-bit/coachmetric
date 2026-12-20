'use client'
import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Icon } from '../Icon'

// Slide-over panel shown beside a list (client preview). It is part of the page, so it works without
// JavaScript and its URL can be shared. Escape or the close button returns to the list, and focus goes
// back to the control that opened it.
export function Drawer({ title, label, closeHref, returnTo, wide, closeLabel = 'Close preview', bar, children }: { title: string; label?: string; closeHref: string; returnTo?: string; wide?: boolean; closeLabel?: string; bar?: React.ReactNode; children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  const router = useRouter()
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
    ref.current?.querySelector('.drawerbody')?.scrollTo(0, 0) // a new client starts at the top
    const close = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open], :popover-open')) return
      e.preventDefault()
      router.push(closeHref, { scroll: false })
    }
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('keydown', close)
      // Back to the opening control only once the panel has really closed (not when it moves to the next client).
      if (returnTo) requestAnimationFrame(() => { if (!document.querySelector('.drawer')) document.getElementById(returnTo)?.focus({ preventScroll: true }) })
    }
  }, [closeHref, returnTo, router])
  return (
    <>
      <Link className="drawerscrim" href={closeHref} scroll={false} aria-hidden="true" tabIndex={-1} />
      <aside className={wide ? 'drawer wide' : 'drawer'} ref={ref} tabIndex={-1} aria-label={label ?? title} role="complementary">
        <div className="drawerbar">
          <h2 id="drawer-title">{title}</h2>
          {bar}
          <Link className="iconbtn" href={closeHref} scroll={false} aria-label={closeLabel} title="Close (Esc)"><Icon name="x" size={16} /></Link>
        </div>
        <div className="drawerbody">{children}</div>
      </aside>
    </>
  )
}
