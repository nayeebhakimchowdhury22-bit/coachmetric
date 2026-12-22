'use client'
import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import { Icon } from '@/components/Icon'

// A sheet that rises from the bottom of a phone: a native modal dialog, so focus stays inside, Escape and the
// system back gesture close it, and the page behind is inert. It keeps clear of the on-screen keyboard, so a Save
// button in `foot` is always in view. Closing never saves anything.
// `returnTo` is the element to focus afterwards (iPhones don't focus a tapped button, so the browser can't know).
export function Sheet({ open, onClose, title, sub, foot, returnTo, className, children }: {
  open: boolean; onClose: () => void; title: React.ReactNode; sub?: React.ReactNode; foot?: React.ReactNode
  returnTo?: () => HTMLElement | null; className?: string; children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const back = useRef(returnTo)
  const id = useId()
  useEffect(() => { back.current = returnTo })

  // In the same tick as the tap, so a phone is allowed to open the keyboard for the first field.
  useLayoutEffect(() => {
    const d = ref.current
    if (!d || !open) return
    if (!d.open) d.showModal()
    d.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    const vv = window.visualViewport
    const fit = () => {
      if (!vv) return
      d.style.setProperty('--kb', `${Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))}px`)
      d.style.setProperty('--vvh', `${Math.round(vv.height)}px`)
    }
    fit()
    vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit)
    return () => {
      vv?.removeEventListener('resize', fit); vv?.removeEventListener('scroll', fit)
      if (d.open) d.close()
      const el = back.current?.()
      if (el) requestAnimationFrame(() => el.focus({ preventScroll: true }))
    }
  }, [open])

  if (!open) return null
  return (
    <dialog ref={ref} className={`csheet${className ? ` ${className}` : ''}`} aria-labelledby={id}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="csheet-in">
        <div className="csheet-head">
          <div><h2 id={id}>{title}</h2>{sub ? <p>{sub}</p> : null}</div>
          <button type="button" className="csheet-x" onClick={onClose} aria-label="Close"><Icon name="x" size={22} /></button>
        </div>
        <div className="csheet-body">{children}</div>
        {foot ? <div className="csheet-foot">{foot}</div> : null}
      </div>
    </dialog>
  )
}
