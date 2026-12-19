'use client'
import { useEffect, useId, useRef, useState } from 'react'

// Disclosure dropdown for the landing page's top navigation. A button that opens a short list of links;
// Escape or a click outside closes it, arrow keys move between links, and it opens on hover with a mouse.
export function NavMenu({ label, items }: { label: string; items: { href: string; title: string; text: string }[] }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    document.addEventListener('pointerdown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [open])

  const links = () => [...(box.current?.querySelectorAll<HTMLAnchorElement>('.navdrop a') ?? [])]
  const onKeys = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    if (!open) setOpen(true)
    requestAnimationFrame(() => {
      const l = links(), i = l.indexOf(document.activeElement as HTMLAnchorElement)
      l[(i + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length]?.focus()
    })
  }
  const hover = (v: boolean) => (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(v), v ? 60 : 180)
  }

  return (
    <div className="navmenu" ref={box} onPointerEnter={hover(true)} onPointerLeave={hover(false)} onKeyDown={onKeys}>
      <button ref={btn} type="button" className="navmenubtn" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        {label}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <div id={id} className="navdrop" hidden={!open}>
        {items.map((it) => (
          <a key={it.href} href={it.href} onClick={() => setOpen(false)}><b>{it.title}</b><span>{it.text}</span></a>
        ))}
      </div>
    </div>
  )
}
