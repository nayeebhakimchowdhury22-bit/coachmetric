'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Icon, type IconName } from '../Icon'
import { searchWorkspace, type SearchHit } from '@/app/actions/search'

export type PaletteItem = { id: string; group: 'Actions' | 'Go to'; label: string; icon: IconName; href?: string; run?: () => void; hint?: string; keywords?: string }
type Row = PaletteItem | { id: string; group: string; label: string; icon: IconName; href: string; hint?: string; initials?: string }

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
const matches = (item: { label: string; keywords?: string }, q: string) => {
  const hay = norm(`${item.label} ${item.keywords ?? ''}`)
  return norm(q).split(/\s+/).filter(Boolean).every((t) => hay.includes(t))
}
const initialsOf = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('')

// Search clients, programmes, pages and actions from anywhere (Ctrl/Cmd K or /). Arrow keys move,
// Enter opens, Escape closes. Client and programme names are looked up as you type.
export default function CommandPalette({ ws, open, nonce, onClose, items, remote }: {
  ws: string; open: boolean; nonce: number; onClose: () => void; items: PaletteItem[]; remote: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const router = useRouter()
  const uid = useId()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [hits, setHits] = useState<{ q: string; clients: SearchHit[]; programmes: SearchHit[] } | null>(null)
  const [loading, setLoading] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) { setQ(''); setHits(null); setActive(0); d.showModal(); input.current?.focus() }
    if (!open && d.open) d.close()
  }, [open, nonce])

  useEffect(() => {
    const text = q.trim()
    if (!remote || !text) { setHits(null); setLoading(false); return }
    const n = ++seq.current
    setLoading(true)
    const t = window.setTimeout(() => {
      searchWorkspace(ws, text).then((r) => { if (n === seq.current) { setHits({ q: text, ...r }); setLoading(false) } })
        .catch(() => { if (n === seq.current) setLoading(false) })
    }, 120)
    return () => window.clearTimeout(t)
  }, [q, ws, remote])

  const rows: Row[] = useMemo(() => {
    const text = q.trim()
    if (!text) return [...items.filter((i) => i.group === 'Actions'), ...items.filter((i) => i.group === 'Go to')]
    const out: Row[] = []
    if (hits) {
      for (const c of hits.clients) out.push({ id: `c-${c.id}`, group: 'Clients', label: c.name, icon: 'users', href: `/coach/${ws}/clients/${c.id}`, hint: c.archived ? 'Archived' : undefined, initials: initialsOf(c.name) })
      for (const p of hits.programmes) out.push({ id: `p-${p.id}`, group: 'Programmes', label: p.name, icon: 'dumbbell', href: `/coach/${ws}/programmes/${p.id}` })
    }
    out.push(...items.filter((i) => i.group === 'Go to' && matches(i, text)), ...items.filter((i) => i.group === 'Actions' && matches(i, text)))
    if (remote) out.push({ id: 'all-clients', group: 'Search', label: `Show all clients matching “${text}”`, icon: 'search', href: `/coach/${ws}/clients?q=${encodeURIComponent(text)}` })
    return out
  }, [q, hits, items, ws, remote])

  useEffect(() => { setActive(0) }, [rows.length, q])
  useEffect(() => { list.current?.querySelector<HTMLElement>('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }) }, [active])

  const go = (r: Row | undefined) => {
    if (!r) return
    onClose()
    if ('run' in r && r.run) r.run()
    else if (r.href) router.push(r.href)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (rows.length ? (a + 1) % rows.length : 0)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (rows.length ? (a - 1 + rows.length) % rows.length : 0)) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
    else if (e.key === 'End') { e.preventDefault(); setActive(Math.max(0, rows.length - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); go(rows[active]) }
  }

  let last = ''
  return (
    <dialog ref={ref} className="dlg" aria-label="Search and commands" onClose={() => { if (!ref.current?.open) onClose() }} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="palette">
        <div className="palin">
          <Icon name="search" size={18} />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} maxLength={80} autoComplete="off" spellCheck={false}
            placeholder={remote ? 'Search clients, programmes, pages and actions' : 'Search pages and actions'}
            role="combobox" aria-expanded="true" aria-controls={`${uid}-list`} aria-autocomplete="list" aria-activedescendant={rows[active] ? `${uid}-${rows[active]!.id}` : undefined} aria-label="Search" />
          {loading ? <span className="small muted" aria-live="polite">Searching…</span> : null}
          <kbd>Esc</kbd>
        </div>
        <ul className="pallist" id={`${uid}-list`} role="listbox" ref={list} aria-label="Results">
          {rows.length === 0 && !loading ? <li className="palnone" role="presentation">Nothing matches “{q.trim()}”.</li> : null}
          {rows.map((r, i) => {
            const head = r.group !== last ? r.group : null
            last = r.group
            return (
              <li key={r.id} role="presentation" style={{ display: 'contents' }}>
                {head ? <div className="palgroup" role="presentation">{head}</div> : null}
                <div id={`${uid}-${r.id}`} role="option" aria-selected={i === active} className="palopt" onMouseMove={() => setActive(i)} onClick={() => go(r)}>
                  {'initials' in r && r.initials ? <span className="avatar" aria-hidden="true">{r.initials}</span> : <Icon name={r.icon} size={16} />}
                  <span>{r.label}</span>
                  {r.hint ? <small>{r.hint}</small> : null}
                </div>
              </li>
            )
          })}
          {!q.trim() && remote ? <li className="palnone" role="presentation" style={{ padding: '10px 14px', textAlign: 'left' }}>Type a name to find a client or programme.</li> : null}
        </ul>
        <div className="palfoot" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span>
        </div>
      </div>
    </dialog>
  )
}
