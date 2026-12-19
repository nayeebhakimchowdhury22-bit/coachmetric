'use client'
import { useEffect, useRef } from 'react'
import { Icon } from '../Icon'

export type Shortcut = { keys: string[]; label: string; group: string }

// Lists the keyboard shortcuts. Opened with ? or from the account menu.
export function ShortcutsDialog({ open, onClose, items }: { open: boolean; onClose: () => void; items: Shortcut[] }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  const groups = [...new Set(items.map((i) => i.group))]
  return (
    <dialog ref={ref} className="dlg" aria-labelledby="cm-keys-h" onClose={() => { if (!ref.current?.open) onClose() }} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="keys">
        <header>
          <h2 id="cm-keys-h">Keyboard shortcuts</h2>
          <button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Icon name="x" size={16} /></button>
        </header>
        {groups.map((g) => (
          <section key={g}>
            <h3>{g}</h3>
            <dl>
              {items.filter((i) => i.group === g).map((i) => (
                <div key={i.label} className="keyrow">
                  <dt>{i.label}</dt>
                  <dd>{i.keys.map((k, n) => <span key={n} className="keyseq">{n ? <span>then</span> : null}<kbd>{k}</kbd></span>)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </dialog>
  )
}
