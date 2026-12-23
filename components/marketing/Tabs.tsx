'use client'
import { useRef } from 'react'

// A tab list following the WAI-ARIA pattern: one stop in the page's tab order, arrow keys, Home and End to move.
export function Tabs({ id, label, items, at, onPick, className }: {
  id: string; label: string; items: { key: string; label: React.ReactNode }[]; at: number; onPick: (i: number) => void; className: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const go = (i: number, focus = false) => {
    onPick(i)
    const b = box.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[i]
    if (focus) b?.focus({ preventScroll: true })
    // Keep the chosen tab in view when the row scrolls sideways, without moving the page.
    if (b && box.current) box.current.scrollTo({ left: b.offsetLeft - (box.current.clientWidth - b.offsetWidth) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  const onKey = (e: React.KeyboardEvent) => {
    const n = items.length
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (at + 1) % n : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (at - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (to < 0) return
    e.preventDefault(); go(to, true)
  }
  return (
    <div className={className} role="tablist" aria-label={label} ref={box} onKeyDown={onKey}>
      {items.map((t, i) => (
        <button key={t.key} type="button" role="tab" id={`${id}-t-${t.key}`} aria-controls={`${id}-p-${t.key}`} aria-selected={i === at} tabIndex={i === at ? 0 : -1} onClick={() => go(i)}>{t.label}</button>
      ))}
    </div>
  )
}
