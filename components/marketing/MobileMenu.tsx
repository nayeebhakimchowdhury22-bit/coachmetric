'use client'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

// The site menu on small screens: a button that opens the same links as the desktop bar. Closes on Escape, on a
// choice, on a press outside, and if the window grows past the point where the bar shows its links.
export function MobileMenu({ links }: { links: { href: string; label: string }[] }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const wide = matchMedia('(min-width: 1080px)'), close = () => setOpen(false)
    document.addEventListener('keydown', key); document.addEventListener('pointerdown', out); wide.addEventListener('change', close)
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', out); wide.removeEventListener('change', close) }
  }, [open])
  return (
    <div className="mk-menu" ref={box}>
      <button ref={btn} type="button" className="mk-menubtn" aria-expanded={open} aria-controls="site-menu" onClick={() => setOpen((o) => !o)}>
        <span className="sr">{open ? 'Close menu' : 'Open menu'}</span><i aria-hidden="true" /><i aria-hidden="true" />
      </button>
      <div id="site-menu" className="mk-sheet" hidden={!open}>
        <ul>{links.map((l) => <li key={l.href}><a href={l.href} onClick={() => setOpen(false)}>{l.label}</a></li>)}<li><Link href="/demo">Book a demo</Link></li><li><Link href="/sign-in">Sign in</Link></li></ul>
        <Link className="mk-btn" href="/start">Get started for free</Link>
      </div>
    </div>
  )
}
