'use client'
import Link from 'next/link'
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setFavourites } from '@/app/actions/exercises'
import { VIEWS, MUSCLES, EQUIPMENT, cap, counts, groupAZ, inView, matches, type CatalogueRow, type Filters, type View } from '@/lib/app/exercises'

// A–Z list with search, filters, views with live counts and selection for bulk favourites.
// Every control is a button or checkbox, so nothing depends on hover.
export function ExerciseLibrary({ ws, rows }: { ws: string; rows: CatalogueRow[] }) {
  const router = useRouter()
  const [view, setView] = useState<View>('all')
  const [f, setF] = useState<Filters>({ q: '', muscle: '', equipment: '', video: 'any' })
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const c = useMemo(() => counts(rows, f), [rows, f])
  const shown = useMemo(() => rows.filter((r) => matches(r, f) && inView(r, view)), [rows, f, view])
  const groups = groupAZ(shown)
  const allShownSelected = shown.length > 0 && shown.every((r) => sel.has(r.id))
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const fav = (ids: string[], on: boolean) => start(async () => {
    setMsg(null)
    try {
      const r = await setFavourites(ws, ids, on)
      if (!r.ok) return setMsg(r.error)
      setMsg(on ? `Added ${ids.length} to favourites.` : `Removed ${ids.length} from favourites.`); setSel(new Set()); router.refresh()
    } catch { setMsg("We couldn't save that. Try again.") }
  })

  return (
    <div className="card">
      <div className="segtabs" role="group" aria-label="Show">
        {VIEWS.map((v) => (
          <button key={v.k} type="button" aria-pressed={view === v.k} onClick={() => { setView(v.k); setSel(new Set()) }}>
            {v.label} <span className={`count${c[v.k] ? '' : ' zero'}`}>{c[v.k]}</span>
          </button>
        ))}
      </div>
      <div className="exfilters">
        <div><label htmlFor="ex-q">Search</label><input id="ex-q" type="search" value={f.q} placeholder="Name or other name" onChange={(e) => setF({ ...f, q: e.target.value })} /></div>
        <div><label htmlFor="ex-m">Muscle group</label>
          <select id="ex-m" value={f.muscle} onChange={(e) => setF({ ...f, muscle: e.target.value })}><option value="">Any</option>{MUSCLES.map((m) => <option key={m} value={m}>{cap(m)}</option>)}</select></div>
        <div><label htmlFor="ex-e">Equipment</label>
          <select id="ex-e" value={f.equipment} onChange={(e) => setF({ ...f, equipment: e.target.value })}><option value="">Any</option>{EQUIPMENT.map((m) => <option key={m} value={m}>{cap(m)}</option>)}</select></div>
        <div><label htmlFor="ex-v">Demonstration</label>
          <select id="ex-v" value={f.video} onChange={(e) => setF({ ...f, video: e.target.value as Filters['video'] })}><option value="any">Any</option><option value="yes">Has a link</option><option value="no">No link</option><option value="animated">Has an animation</option></select></div>
      </div>
      <div className="bulkbar" role="group" aria-label="Selected exercises">
        <label className="inline"><input type="checkbox" checked={allShownSelected} disabled={!shown.length}
          onChange={() => setSel(allShownSelected ? new Set() : new Set(shown.slice(0, 100).map((r) => r.id)))} /> Select all shown</label>
        <span className="small muted">{sel.size} selected</span>
        <button type="button" className="btn small secondary" disabled={!sel.size || pending} onClick={() => fav([...sel], true)}>Add to favourites</button>
        <button type="button" className="btn small secondary" disabled={!sel.size || pending} onClick={() => fav([...sel], false)}>Remove from favourites</button>
        <span role="status" className="small">{msg}</span>
      </div>
      {!shown.length ? <p className="empty">No exercises match.</p> : groups.map(([letter, items]) => (
        <section key={letter} aria-labelledby={`az-${letter}`}>
          <h2 id={`az-${letter}`} className="azhead">{letter}</h2>
          <ul className="exlist">{items.map((r) => (
            <li key={r.id}>
              <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.name}`} />
              <div className="exmain">
                <Link href={`/coach/${ws}/exercises/${r.id}`}>{r.name}</Link>
                <span className="small muted">{cap(r.muscle_group)} · {r.equipment_detail ?? cap(r.equipment)}{r.aliases.length ? ` · also ${r.aliases.join(', ')}` : ''}</span>
              </div>
              <span className="exbadges">
                {r.source === 'workspace' ? <span className="pill">Yours</span> : <span className="pill grey">Built-in</span>}
                {r.review_status === 'needs_review' ? <span className="pill warn">Needs review</span> : null}
                {r.in_plan ? <span className="pill grey">In a plan</span> : null}
                {r.video_url ? <span className="pill grey">Link</span> : null}
                {r.animated ? <span className="pill">Animation</span> : null}
              </span>
              <button type="button" className="star" aria-pressed={r.favourite} disabled={pending} onClick={() => fav([r.id], !r.favourite)}
                aria-label={r.favourite ? `Remove ${r.name} from favourites` : `Add ${r.name} to favourites`}>{r.favourite ? '★' : '☆'}</button>
            </li>
          ))}</ul>
        </section>
      ))}
    </div>
  )
}
