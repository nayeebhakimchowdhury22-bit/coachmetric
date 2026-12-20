'use client'
import Link from 'next/link'
import { useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Figure, MiniFigure } from '@/components/anatomy/Figure'
import { Icon } from '@/components/Icon'
import { ANATOMY } from '@/lib/app/anatomy'
import {
  MUSCLE_DEFS, LEVELS, muscleDef, muscleLabel, parseQuery, queryString, resolveMuscle, searchLibrary, selectionTitle, toggleMuscle,
  type LibraryItem, type LibraryQuery, type MuscleId, type Targets, type View,
} from '@/lib/app/muscles'
import { usableWorkout } from './workout-link'

type State = LibraryQuery & { multi: boolean; view: View }
const EQUIP: [string, string][] = [['dumbbell', 'Dumbbells'], ['barbell', 'Barbell'], ['kettlebell', 'Kettlebells'], ['cable', 'Cable'], ['machine', 'Machine'], ['bodyweight', 'Bodyweight'], ['other', 'Other']]
const equipLabel = (e: string) => EQUIP.find(([k]) => k === e)?.[1] ?? e
const PAGE = 30
const inView = (m: MuscleId, v: View) => muscleDef(m).views.includes(v)
// Thumbnails show the side where the exercise's main target is drawn.
const sideOf = (t: Targets): View => {
  const m = t.primary ?? t.secondary[0]
  return m && !inView(m, 'front') ? 'back' : 'front'
}

export function MuscleLibrary({ ws, items, initial, animated }: { ws: string; items: LibraryItem[]; initial: State; animated: number }) {
  const [s, setS] = useState<State>(initial)
  const [hover, setHover] = useState<MuscleId | null>(null)
  const [limit, setLimit] = useState(PAGE)
  const [mapOpen, setMapOpen] = useState(true)
  const [workout, setWorkout] = useState<string | null>(null)
  const [pulse, setPulse] = useState<MuscleId | null>(null)
  const q = useDeferredValue(s.q)
  const cache = useRef(new Map<string, Targets>()).current
  const listRef = useRef<HTMLElement>(null)
  const restored = useRef(false)
  const ids = useId()

  // Every filter is applied here, synchronously, on the one list the server sent. There is no request per
  // selection, so an older answer can never land on top of a newer one, and the drawing never reloads.
  const query = useMemo(() => ({ ...s, q }), [s, q])
  const hits = useMemo(() => searchLibrary(items, query, cache), [items, query, cache])
  const qs = queryString(s)
  const primaryCount = hits.filter((h) => h.match === 'primary').length

  // How many exercises each group would add under the other filters, for the text list.
  const perMuscle = useMemo(() => {
    const base = searchLibrary(items, { ...query, muscles: [] }, cache)
    const out = new Map<MuscleId, number>()
    for (const h of base) {
      for (const id of [h.t.primary, ...(query.targeting === 'primary' ? [] : h.t.secondary)]) if (id) out.set(id, (out.get(id) ?? 0) + 1)
    }
    return out
  }, [items, query, cache])

  const lastQs = useRef(qs)
  useEffect(() => { if (lastQs.current !== qs) { lastQs.current = qs; setLimit(PAGE) } }, [qs])
  // Keep the address in step, so Back from an exercise (or a reload) restores the same selection.
  useEffect(() => {
    const url = `${window.location.pathname}${qs}`
    if (url !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, '', url)
  }, [qs])
  useEffect(() => { setWorkout(usableWorkout(ws)) }, [ws])

  // Coming back from an exercise: put the list where it was.
  useLayoutEffect(() => {
    // Back can show this page from the router's cache with the props of its first visit, so the address is the
    // record of what was chosen since.
    const here = parseQuery(Object.fromEntries(new URLSearchParams(window.location.search)))
    const hereQs = queryString(here)
    if (hereQs !== qs) { setS(here); lastQs.current = hereQs }
    const raw = sessionStorage.getItem(`cm-lib:${ws}`)
    restored.current = true
    if (!raw) return
    try {
      const v = JSON.parse(raw) as { qs: string; y: number; limit: number; mapOpen: boolean }
      if (v.qs !== hereQs) return
      setLimit(v.limit); setMapOpen(v.mapOpen)
      requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top: v.y, behavior: 'instant' as ScrollBehavior })))
    } catch { /* ignore a bad entry */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const remember = () => sessionStorage.setItem(`cm-lib:${ws}`, JSON.stringify({ qs, y: window.scrollY, limit, mapOpen }))

  // Load more rows as the end of the list comes into view.
  const sentinel = useRef<HTMLLIElement>(null)
  useEffect(() => {
    const el = sentinel.current
    if (!el || typeof IntersectionObserver !== 'function') return
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) setLimit((l) => l + PAGE) }, { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [hits.length, limit])

  const set = useCallback((patch: Partial<State>) => setS((x) => ({ ...x, ...patch })), [])
  const pick = (m: MuscleId) => {
    setS((x) => ({ ...x, muscles: toggleMuscle(x.muscles, m, x.multi) }))
    setPulse(m); window.setTimeout(() => setPulse((p) => (p === m ? null : p)), 260)
  }
  const reset = () => set({ muscles: [], q: '', equipment: [], level: '', targeting: 'any' })
  const showList = () => listRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })

  const hidden = s.muscles.filter((m) => !inView(m, s.view))
  const aliasHit = (() => { const m = resolveMuscle(s.q); return m && !s.muscles.includes(m) ? m : null })()
  const activeFilters = [
    ...(s.q.trim() ? [{ k: 'q', label: `“${s.q.trim()}”`, clear: () => set({ q: '' }) }] : []),
    ...s.equipment.map((e) => ({ k: `eq-${e}`, label: equipLabel(e), clear: () => set({ equipment: s.equipment.filter((x) => x !== e) }) })),
    ...(s.level ? [{ k: 'lvl', label: s.level, clear: () => set({ level: '' }) }] : []),
    ...(s.targeting === 'primary' ? [{ k: 't', label: 'Main target only', clear: () => set({ targeting: 'any' }) }] : []),
  ]
  const first = hits[0]

  const regionProps = (m: MuscleId): React.SVGProps<SVGGElement> => ({
    role: 'checkbox', tabIndex: 0, 'aria-checked': s.muscles.includes(m), 'aria-label': muscleLabel(m),
    onClick: () => pick(m),
    onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(m) } },
    onPointerEnter: (e) => { if (e.pointerType === 'mouse') setHover(m) },
    onPointerLeave: () => setHover((h) => (h === m ? null : h)),
    onFocus: () => setHover(m), onBlur: () => setHover((h) => (h === m ? null : h)),
  })
  const at = (m: MuscleId) => {
    const a = ANATOMY[s.view].anchors[m]
    return a ? { left: `${(a[0] / 240) * 100}%`, top: `${(a[1] / 520) * 100}%` } : null
  }

  return (
    <div className={`mlib${mapOpen ? '' : ' map-closed'}`}>
      <section className="mlib-map" aria-label="Muscle map">
        <div className="mlib-maphead">
          <div className="mseg" role="group" aria-label="Side of the body">
            {(['front', 'back'] as const).map((v) => (
              <button key={v} type="button" aria-pressed={s.view === v} onClick={() => set({ view: v })}>{v === 'front' ? 'Front' : 'Back'}</button>
            ))}
          </div>
          <label className="mlib-multi">
            <input type="checkbox" checked={s.multi} onChange={(e) => set({ multi: e.target.checked, muscles: e.target.checked ? s.muscles : s.muscles.slice(-1) })} />
            <span>Combine</span>
          </label>
          <button type="button" className="btn quiet small mlib-collapse" aria-expanded={mapOpen} onClick={() => setMapOpen((o) => !o)}>
            {mapOpen ? 'Hide map' : 'Show map'}
          </button>
        </div>

        <div className="mlib-stage" hidden={!mapOpen}>
          <div className="mlib-figwrap" key={s.view}>
            <Figure view={s.view} title={`${s.view === 'front' ? 'Front' : 'Back'} of the body. Choose a muscle to see its exercises.`}
              state={(m) => (s.muscles.includes(m) ? 'on' : hover === m ? 'hover' : undefined)} regionProps={regionProps}
              className={pulse ? `pulse-${pulse}` : undefined} />
            {s.muscles.filter((m) => inView(m, s.view)).map((m) => {
              const p = at(m)
              return p ? <span key={m} className="mlib-tag" style={p} aria-hidden="true">{muscleLabel(m)}</span> : null
            })}
            {hover && !s.muscles.includes(hover) && at(hover) ? <span className="mlib-tag hov" style={at(hover)!} aria-hidden="true">{muscleLabel(hover)}</span> : null}
          </div>
          {hidden.length ? (
            <p className="mlib-other">
              Also selected on the {s.view === 'front' ? 'back' : 'front'}: <strong>{hidden.map(muscleLabel).join(', ')}</strong>.{' '}
              <button type="button" className="link" onClick={() => set({ view: s.view === 'front' ? 'back' : 'front' })}>Show {s.view === 'front' ? 'back' : 'front'}</button>
            </p>
          ) : <p className="mlib-other muted">{s.multi ? 'Tap muscles to add them. Tap again to remove.' : 'Tap a muscle. Tap it again to clear.'}</p>}
        </div>

        {/* The complete list-based alternative: every group, mirrored with the drawing both ways. */}
        <details className="mlib-groups" open={false}>
          <summary>All muscle groups</summary>
          <ul role="list">
            {MUSCLE_DEFS.map((d) => (
              <li key={d.id}>
                <label className="mlib-gchk">
                  <input type="checkbox" checked={s.muscles.includes(d.id)} onChange={() => pick(d.id)} />
                  <span>{d.label}</span>
                  <span className="n">{perMuscle.get(d.id) ?? 0}</span>
                </label>
              </li>
            ))}
          </ul>
        </details>
      </section>

      <section className="mlib-results" aria-labelledby={`${ids}-h`} ref={listRef}>
        <div className="mlib-sticky">
          <div className="mlib-head">
            <div>
              <h2 id={`${ids}-h`}>{selectionTitle(s.muscles)}</h2>
              <p className="mlib-count" aria-live="polite" aria-atomic="true">
                {hits.length.toLocaleString('en-GB')} {hits.length === 1 ? 'exercise' : 'exercises'}
                {s.muscles.length && hits.length !== primaryCount ? ` · ${primaryCount.toLocaleString('en-GB')} as the main target` : ''}
              </p>
            </div>
            {s.muscles.length || activeFilters.length ? <button type="button" className="btn quiet small" onClick={reset}>Reset all</button> : null}
          </div>
          {s.muscles.length ? (
            <ul className="mlib-chips" aria-label="Selected muscles">
              {s.muscles.map((m) => (
                <li key={m}><button type="button" className="mchip on" onClick={() => pick(m)} aria-label={`Remove ${muscleLabel(m)}`}>{muscleLabel(m)}<Icon name="x" size={14} /></button></li>
              ))}
            </ul>
          ) : null}
        </div>

        {/* Phone: after a choice, the count and first match sit right under the map. */}
        {s.muscles.length && first && mapOpen ? (
          <div className="mlib-peek">
            <span>First match: <strong>{first.item.name}</strong></span>
            <button type="button" className="btn small" onClick={showList}>View {hits.length.toLocaleString('en-GB')} exercises</button>
          </div>
        ) : null}

        <div className="mlib-tools">
          <div className="mlib-search">
            <Icon name="search" size={16} />
            <label className="sr" htmlFor={`${ids}-q`}>Search exercises</label>
            <input id={`${ids}-q`} type="search" placeholder="Search exercises" value={s.q} onChange={(e) => set({ q: e.target.value })} autoComplete="off" />
          </div>
          {aliasHit ? (
            <button type="button" className="btn secondary small mlib-alias" onClick={() => { set({ q: '', muscles: toggleMuscle(s.muscles, aliasHit, s.multi), view: inView(aliasHit, s.view) ? s.view : (s.view === 'front' ? 'back' : 'front') }) }}>
              Show {muscleLabel(aliasHit).toLowerCase()} on the map
            </button>
          ) : null}
          <fieldset className="mlib-equip">
            <legend className="sr">Equipment</legend>
            {EQUIP.map(([k, label]) => (
              <label key={k} className="mchk">
                <input type="checkbox" checked={s.equipment.includes(k)} onChange={(e) => set({ equipment: e.target.checked ? [...s.equipment, k] : s.equipment.filter((x) => x !== k) })} />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
          <div className="mlib-selects">
            <label className="mini">
              <span>Difficulty</span>
              <select value={s.level} onChange={(e) => set({ level: e.target.value })}>
                <option value="">Any difficulty</option>
                {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
            <label className="mini">
              <span>Targeting</span>
              <select value={s.targeting} onChange={(e) => set({ targeting: e.target.value === 'primary' ? 'primary' : 'any' })}>
                <option value="any">Main or supporting</option>
                <option value="primary">Main target only</option>
              </select>
            </label>
          </div>
          {activeFilters.length ? (
            <ul className="mlib-active" aria-label="Active filters">
              {activeFilters.map((f) => <li key={f.k}><button type="button" className="mchip" onClick={f.clear} aria-label={`Remove filter ${f.label}`}>{f.label}<Icon name="x" size={12} /></button></li>)}
            </ul>
          ) : null}
        </div>

        {workout ? (
          <Link className="mlib-back" href={`/c/${ws}/train?session=${workout}`}><Icon name="arrowLeft" size={16} /> Back to your workout</Link>
        ) : null}

        {hits.length ? (
          <ol className="mlib-list" role="list">
            {hits.slice(0, limit).map(({ item, t, match }) => (
              <li key={item.id}>
                <Link href={`/c/${ws}/train/library/${item.id}${qs}`} className="mlib-row" onClick={remember}>
                  <span className="mlib-thumb"><MiniFigure primary={t.primary} secondary={t.secondary} view={sideOf(t)} /></span>
                  <span className="mlib-main">
                    <strong>{item.name}</strong>
                    <span className="mlib-meta">
                      {item.equipment_detail ?? equipLabel(item.equipment)}
                      {item.level && item.level !== 'Unrated' ? ` · ${item.level}` : ''}
                    </span>
                    <span className="mlib-tgt">
                      {t.primary ? <span className="tg">{muscleLabel(t.primary)}</span> : <span className="tg q">No single main muscle</span>}
                      {match === 'secondary' ? <span className="tg sec">Supporting match</span> : null}
                      {item.animated || item.video ? <span className="tg demo">Demo</span> : null}
                      {item.own ? <span className="tg">Your coach&apos;s</span> : null}
                    </span>
                  </span>
                  <Icon name="chevron" size={16} />
                </Link>
              </li>
            ))}
            {hits.length > limit ? <li ref={sentinel} className="mlib-more"><button type="button" className="btn secondary small" onClick={() => setLimit((l) => l + PAGE)}>Show more ({(hits.length - limit).toLocaleString('en-GB')} left)</button></li> : null}
          </ol>
        ) : (
          <div className="mlib-zero">
            <p><strong>No exercises match all of these.</strong></p>
            <p className="muted">Try one of these to widen the search:</p>
            <ul>
              {s.targeting === 'primary' ? <li><button type="button" className="link" onClick={() => set({ targeting: 'any' })}>Include supporting muscles</button></li> : null}
              {s.equipment.length ? <li><button type="button" className="link" onClick={() => set({ equipment: [] })}>Any equipment</button></li> : null}
              {s.level ? <li><button type="button" className="link" onClick={() => set({ level: '' })}>Any difficulty</button></li> : null}
              {s.q.trim() ? <li><button type="button" className="link" onClick={() => set({ q: '' })}>Clear the search “{s.q.trim()}”</button></li> : null}
              {s.muscles.length ? <li><button type="button" className="link" onClick={() => set({ muscles: [] })}>All muscles</button></li> : null}
            </ul>
          </div>
        )}
        <p className="small muted mlib-foot">{items.length.toLocaleString('en-GB')} exercises your coach can use · {animated.toLocaleString('en-GB')} with a demonstration.</p>
      </section>
    </div>
  )
}
