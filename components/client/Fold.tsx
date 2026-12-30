'use client'
import { useState } from 'react'
import { Icon } from '@/components/Icon'

// Phones only: a past check-in shown as one dated row that opens. Wider screens always show the whole card.
export function WeekFold({ title, status, startOpen, lead = false, children }: { title: string; status: string; startOpen: boolean; lead?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(startOpen)
  return (
    <div className={`card feedcard wkfold${open ? ' open' : ''}${lead ? ' lead' : ''}`}>
      <button type="button" className="wkfold-b ph-only" aria-expanded={open} onClick={() => setOpen((v) => !v)}><strong>{title}</strong><span>{status}</span><Icon name="chevronDown" size={18} /></button>
      <div className="wkfold-in">{children}</div>
    </div>
  )
}

// Phones only: the weekly check-in leads with when it is due and one button; the questions open underneath and keep
// their answers while the page stays open. Wider screens show the questions straight away.
export function CheckinLead({ title, due, late, children }: { title: string; due: string; late: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={`cklead${open ? ' open' : ''}`}>
      {open ? null : (
        <section className="wk ph-only" aria-labelledby="cklead-h">
          <h2 id="cklead-h" className="wk-t">{title}</h2>
          <p className="wk-m">{late ? 'Overdue. ' : ''}{due}</p>
          <button type="button" className="btn wk-go" onClick={() => { setOpen(true); requestAnimationFrame(() => document.querySelector<HTMLElement>('.cklead-in input, .cklead-in select')?.focus({ preventScroll: true })) }}>Start check-in</button>
        </section>
      )}
      <div className="cklead-in">{children}</div>
    </div>
  )
}
