'use client'
import '@/app/clients.css'
import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { statusOf, type DirRow } from '@/lib/app/directory'
import { DEFAULT_PREFS, clampWidth, colOf, move, prefsKey, readPrefs, toggle, visibleCols, widthOf, type ColKey, type ColPrefs } from '@/lib/app/columns'
import { Icon } from '../Icon'
import { Logged, NextCheckin, Rate, initials, short, since } from './bits'

type Group = { key: string; label: string; count: number; rows: DirRow[] }

const HEAD: Partial<Record<ColKey, React.ReactNode>> = {
  logged: <abbr title="Days with something logged, last 7 days">Logged, 7 days</abbr>,
  rate: <abbr title="Weekly check-ins sent over the last 4 full weeks they were with you; approved skips are left out">Check-ins, 4 wks</abbr>,
}

// The Clients table. Rows come from the server, already filtered, sorted and paged; this component adds
// the coach's column choices (shown, order, width), saved in this browser per coach and workspace. The
// first render uses the defaults, so the server and browser agree, then the saved choice applies.
export function ClientsTable({ ws, userId, today, groups, grouped, caption, previewId, query }: {
  ws: string; userId: string; today: string; groups: Group[]; grouped: boolean; caption: string; previewId: string | null
  query: string // the list's current query string, without preview
}) {
  const key = prefsKey(userId, ws)
  const [prefs, setPrefs] = useState<ColPrefs>(DEFAULT_PREFS)
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    try { setPrefs(readPrefs(JSON.parse(localStorage.getItem(key) ?? 'null'))) } catch { /* private mode or bad JSON: defaults */ }
  }, [key])
  const save = useCallback((p: ColPrefs) => {
    setPrefs(p)
    try { localStorage.setItem(key, JSON.stringify(p)) } catch { /* storage full or blocked: still applies for this visit */ }
  }, [key])

  useEffect(() => {
    if (!menu) return
    const off = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) setMenu(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMenu(false); btnRef.current?.focus() } }
    document.addEventListener('mousedown', off)
    document.addEventListener('keydown', esc, true)
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc, true) }
  }, [menu])

  // Dragging a column edge, or arrow keys on it, changes the width.
  const drag = useRef<{ k: ColKey; x: number; w: number } | null>(null)
  const [live, setLive] = useState<Partial<Record<ColKey, number>>>({})
  useEffect(() => {
    const mv = (e: PointerEvent) => { const d = drag.current; if (d) setLive({ [d.k]: clampWidth(d.k, d.w + e.clientX - d.x) }) }
    const up = (e: PointerEvent) => {
      const d = drag.current
      if (!d) return
      drag.current = null
      setLive({})
      save({ ...prefs, widths: { ...prefs.widths, [d.k]: clampWidth(d.k, d.w + e.clientX - d.x) } })
    }
    window.addEventListener('pointermove', mv)
    window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up) }
  }, [prefs, save])
  const w = (k: ColKey) => live[k] ?? widthOf(prefs, k)

  const cols = visibleCols(prefs)
  const total = cols.reduce((s, k) => s + w(k), 0) + 110
  const pv = (id: string) => `/coach/${ws}/clients?${query ? `${query}&` : ''}preview=${id}`

  const cell = (k: ColKey, r: DirRow) => {
    switch (k) {
      case 'name': return (
        <td key={k} className="first"><span className="who"><span className="avatar" aria-hidden="true">{initials(r.name)}</span>
          <Link href={`/coach/${ws}/clients/${r.id}`} data-primary><strong id={`n-${r.id}`}>{r.name}</strong><span className="small">{r.goalLabel}</span></Link></span></td>)
      case 'status': {
        const s = statusOf(r.status)
        return <td key={k} data-label="Status"><span className={`sbadge ${s.tone}`} title={s.define}>{s.label}</span>{r.reasons[0] && r.status !== 'ontrack' ? <span className="cellsub muted">{r.reasons[0].text}</span> : null}</td>
      }
      case 'programme': return <td key={k} data-label="Programme">{r.programme ? <span title={`Since ${short(r.programme.starts)}`}>{r.programme.name}</span> : <span className="muted">None</span>}</td>
      case 'goal': return <td key={k} data-label="Goal">{r.goalLabel}</td>
      case 'logged': return <td key={k} data-label="Logged, 7 days"><Logged n={r.daysLogged7} /></td>
      case 'rate': return <td key={k} data-label="Check-ins, 4 wks" className="num"><Rate rate={r.rate} /></td>
      case 'last': return <td key={k} data-label="Last logged">{since(r.lastLogged, today)}</td>
      case 'next': return <td key={k} data-label="Next check-in"><NextCheckin next={r.next} /></td>
      case 'joined': return <td key={k} data-label="Coaching since">{short(r.joined)}</td>
    }
  }

  return (
    <section className="card tablecard attio" id="dir">
      <div className="tabletools">
        <button ref={btnRef} type="button" className="btn small secondary" aria-expanded={menu} aria-controls="colmenu" onClick={() => setMenu((m) => !m)}>
          <Icon name="grid" size={14} /> Columns
        </button>
        {menu ? (
          <div className="colmenu" id="colmenu" ref={menuRef} role="group" aria-label="Columns">
            <p className="small muted">Choose, order and size columns. Saved in this browser for this workspace.</p>
            <ul>
              {prefs.order.map((k, i) => {
                const c = colOf(k)
                return (
                  <li key={k}>
                    <label className="check"><input type="checkbox" checked={!prefs.hidden.includes(k)} disabled={c.locked} onChange={() => save(toggle(prefs, k))} /><span>{c.label}</span></label>
                    <span className="colmove">
                      <button type="button" className="iconbtn" disabled={c.locked || i <= 1} aria-label={`Move ${c.label} earlier`} onClick={() => save(move(prefs, k, -1))}><Icon name="arrowUp" size={14} /></button>
                      <button type="button" className="iconbtn" disabled={c.locked || i === prefs.order.length - 1} aria-label={`Move ${c.label} later`} onClick={() => save(move(prefs, k, 1))}><Icon name="arrowDown" size={14} /></button>
                    </span>
                  </li>
                )
              })}
            </ul>
            <button type="button" className="btn small ghost" onClick={() => save(DEFAULT_PREFS)}>Reset columns</button>
          </div>
        ) : null}
      </div>
      <div className="dtscroll" tabIndex={-1}>
        <table className="dtable dirtable" style={{ minWidth: total }}>
          <caption className="sr">{caption}</caption>
          <colgroup>{cols.map((k) => <col key={k} style={{ width: w(k) }} />)}<col style={{ width: 110 }} /></colgroup>
          <thead><tr>
            {cols.map((k) => (
              <th key={k} scope="col" className={k === 'name' ? 'first' : undefined}>
                <span className="thtext">{HEAD[k] ?? colOf(k).label}</span>
                <span className="colsize" role="separator" aria-orientation="vertical" tabIndex={0} aria-label={`Resize ${colOf(k).label} column`}
                  aria-valuenow={w(k)} aria-valuemin={colOf(k).min} aria-valuemax={480}
                  onPointerDown={(e) => { e.preventDefault(); drag.current = { k, x: e.clientX, w: w(k) } }}
                  onKeyDown={(e) => {
                    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                    e.preventDefault()
                    save({ ...prefs, widths: { ...prefs.widths, [k]: clampWidth(k, w(k) + (e.key === 'ArrowRight' ? 16 : -16)) } })
                  }} />
              </th>
            ))}
            <th scope="col" className="actcell"><span className="sr">Actions</span></th>
          </tr></thead>
          {groups.map((g) => (
            <tbody key={g.key}>
              {grouped ? <tr className="grouprow"><th scope="colgroup" colSpan={cols.length + 1}>{g.label} <span className="tcount">{g.count}</span></th></tr> : null}
              {g.rows.map((r) => (
                <tr key={r.id} data-row aria-current={previewId === r.id ? 'true' : undefined}>
                  {cols.map((k) => cell(k, r))}
                  <td className="actcell"><span className="rowacts">
                    {r.checkinId ? <Link className="btn small" href={pv(r.id)} scroll={false} aria-describedby={`n-${r.id}`}>Review</Link> : null}
                    <Link className="iconbtn" id={`pv-${r.id}`} data-preview href={pv(r.id)} scroll={false} aria-label={`Preview ${r.name}`} title="Preview (P)"><Icon name="panel" size={16} /></Link>
                  </span></td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  )
}

