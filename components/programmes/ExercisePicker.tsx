'use client'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '@/components/Icon'
import { cap } from '@/lib/app/exercises'
import { findExercises } from '@/lib/app/exercise-search'

export type PickItem = { id: string; name: string; muscle_group: string; aliases?: string[] | null; equipment_detail?: string | null; archived_at?: string | null; animated?: boolean }

// Choosing an exercise in the programme builder: a button with the current choice that opens a searchable list.
// Before anything is typed the list is grouped by muscle. `none` adds a choice for no exercise (alternatives).
export function ExercisePicker({ id, label, value, items, none, startOpen, invalid, moreHref, onChange }: {
  id: string; label: string; value: string; items: PickItem[]; none?: string; startOpen?: boolean; invalid?: boolean; moreHref: string; onChange: (id: string) => void
}) {
  const [open, setOpen] = useState(!!startOpen)
  const current = items.find((x) => x.id === value)
  const close = () => { setOpen(false); requestAnimationFrame(() => document.getElementById(id)?.focus({ preventScroll: true })) }
  return (
    <>
      <span id={`${id}-l`} className="sr">{label}</span>
      <button type="button" id={id} className={`expick${current ? '' : ' empty'}`} aria-haspopup="dialog" aria-labelledby={`${id}-l ${id}`} data-invalid={invalid || undefined} onClick={() => setOpen(true)}>
        <span>{current ? `${current.name}${current.archived_at ? ' (archived)' : ''}` : none ?? 'Choose an exercise'}</span><Icon name="search" size={16} />
      </button>
      {open ? <PickDialog label={label} value={value} items={items} none={none} moreHref={moreHref} onClose={close} onPick={(v) => { onChange(v); close() }} /> : null}
    </>
  )
}

function PickDialog({ label, value, items, none, moreHref, onClose, onPick }: { label: string; value: string; items: PickItem[]; none?: string; moreHref: string; onClose: () => void; onPick: (id: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const uid = useId()
  const [q, setQ] = useState('')
  const [at, setAt] = useState(-1)
  const typed = q.trim() !== ''
  // Groups when browsing; one list, closest first, when searching.
  const groups = useMemo(() => {
    if (typed) return [{ g: '', list: findExercises(items, q) }]
    const m = new Map<string, PickItem[]>()
    for (const x of items) { const k = cap(x.muscle_group || 'other'); if (!m.has(k)) m.set(k, []); m.get(k)!.push(x) }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([g, list]) => ({ g, list }))
  }, [items, q, typed])
  const flat = useMemo(() => [...(none && !typed ? [''] : []), ...groups.flatMap((x) => x.list.map((o) => o.id))], [groups, none, typed])
  const count = flat.length - (none && !typed ? 1 : 0)
  const pos = new Map(flat.map((v, i) => [v, i]))
  const opt = (v: string) => `${uid}-${v || 'none'}`

  useLayoutEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    d.querySelector('input')?.focus()
    return () => { if (d.open) d.close() }
  }, [])
  // Opens at the current choice.
  useEffect(() => { if (value) document.getElementById(`${uid}-${value}`)?.scrollIntoView({ block: 'center' }) }, [uid, value])
  const go = (i: number) => { setAt(i); const v = flat[i]; if (v !== undefined) document.getElementById(opt(v))?.scrollIntoView({ block: 'nearest' }) }
  const active = typed && at < 0 ? 0 : at

  const row = (v: string, name: string, small?: string) => (
    <li key={v || 'none'} id={opt(v)} role="option" aria-selected={pos.get(v) === active} className="palopt" onClick={() => onPick(v)}>
      <span>{name}{v === value ? <span className="sr"> (chosen now)</span> : null}</span>
      {v === value ? <Icon name="check" size={16} /> : null}
      {small ? <small>{small}</small> : null}
    </li>
  )
  return (
    <dialog ref={ref} className="dlg expickdlg" aria-label={label} onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="palette">
        <div className="palin">
          <Icon name="search" size={18} />
          <input type="text" role="combobox" aria-expanded="true" aria-controls={`${uid}-list`} aria-autocomplete="list" aria-label="Search exercises" aria-activedescendant={flat[active] !== undefined ? opt(flat[active]!) : undefined}
            value={q} placeholder="Search by name or muscle" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done" maxLength={60}
            onChange={(e) => { setQ(e.target.value); setAt(-1); document.getElementById(`${uid}-list`)?.scrollTo(0, 0) }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); go(Math.min(flat.length - 1, active + 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); go(Math.max(0, active - 1)) }
              else if (e.key === 'Enter') { e.preventDefault(); if (flat[active] !== undefined) onPick(flat[active]!) }
            }} />
          <button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Icon name="x" size={18} /></button>
        </div>
        <ul className="pallist" id={`${uid}-list`} role="listbox" aria-label="Exercises">
          {none && !typed ? row('', none) : null}
          {groups.map(({ g, list }) => g ? (
            <li key={g} role="group" aria-label={g}><div className="palgroup" aria-hidden="true">{g}</div><ul role="presentation" className="pallist-in">{list.map((o) => row(o.id, o.name + (o.archived_at ? ' (archived)' : ''), o.animated ? 'Animated demo' : undefined))}</ul></li>
          ) : list.map((o) => row(o.id, o.name + (o.archived_at ? ' (archived)' : ''), cap(o.muscle_group))))}
        </ul>
        <p className="palfoot"><span role="status">{count ? `${count} ${count === 1 ? 'exercise' : 'exercises'}` : 'Nothing matches'}</span><a href={moreHref} target="_blank" rel="noopener">Not here? Star it in Exercises</a></p>
      </div>
    </dialog>
  )
}
