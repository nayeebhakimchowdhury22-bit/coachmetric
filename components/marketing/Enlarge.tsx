'use client'
import { useRef, useState } from 'react'
import { Icon } from '../Icon'
import { largest, type ShotName } from './Shot'

// Opens a product screen at full size. The picture is only fetched when someone asks for it; on small
// screens it scrolls in both directions instead of shrinking.
export function Enlarge({ name, alt, label = 'View full size' }: { name: ShotName; alt: string; label?: string }) {
  const [open, setOpen] = useState(false)
  const dlg = useRef<HTMLDialogElement>(null)
  const s = largest(name)
  return (
    <>
      <button type="button" className="mk-zoom" onClick={() => { setOpen(true); dlg.current?.showModal() }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" /></svg>
        {label}<span className="sr">: {alt}</span>
      </button>
      <dialog ref={dlg} className="mk-dlg" aria-label={alt} onClose={() => setOpen(false)} onClick={(e) => { if (e.target === e.currentTarget) dlg.current?.close() }}>
        <button type="button" className="mk-dlgx" onClick={() => dlg.current?.close()}><Icon name="x" size={18} /> Close</button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <div className="mk-dlgin" tabIndex={0} role="group" aria-label="Full-size screen, scrolls">{open ? <img src={s.src} width={s.w} height={s.h} alt={alt} /> : null}</div>
      </dialog>
    </>
  )
}
