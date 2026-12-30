'use client'
import { useCallback, useEffect, useRef, useState } from 'react'

// Exercise demonstration player. The animation runs in a sandboxed frame from this site (app/motion-frame), which
// only draws; every control lives here so it is keyboard-usable and styled like the app. Nothing loads until the
// person presses Play, it never leaves the page, and it pauses when hidden, scrolled away or closed. It keeps no
// state outside itself, so opening it mid-workout leaves the logger, its timer and its typed sets alone.
type Msg = { type: 'ready' } | { type: 'error' } | { type: 'state'; playing: boolean; phase: number }

export function MotionPlayer({ ws, asset, name, compact = false, autoStart = false, stage = false }: { ws: string; asset: string; name: string; compact?: boolean; autoStart?: boolean
  // In its own full-height sheet: the figure fills the space it has, whole, and the sheet's own button closes it.
  stage?: boolean }) {
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const [broken, setBroken] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [slow, setSlow] = useState(false)
  const [loop, setLoop] = useState(true)
  const [full, setFull] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const wantPlay = useRef(false)
  const reduced = useRef(false)

  const send = useCallback((m: object) => frame.current?.contentWindow?.postMessage(m, '*'), [])

  // Messages from our own frame only (its origin is opaque, so check the window itself).
  useEffect(() => {
    if (!open) return
    const on = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const m = e.data as Msg
      if (m?.type === 'ready') {
        setReady(true)
        send({ type: 'rate', value: reduced.current ? 0.5 : 1 }); send({ type: 'loop', value: !reduced.current })
        if (wantPlay.current) send({ type: 'play' })
      } else if (m?.type === 'error') { setBroken(true); setPlaying(false) }
      else if (m?.type === 'state') setPlaying(!!m.playing)
    }
    window.addEventListener('message', on)
    return () => window.removeEventListener('message', on)
  }, [open, send])

  // Pause when the page is hidden or the player scrolls out of view.
  useEffect(() => {
    if (!open) return
    const pause = () => send({ type: 'pause' })
    const vis = () => { if (document.hidden) pause() }
    document.addEventListener('visibilitychange', vis)
    const io = typeof IntersectionObserver === 'function' && box.current
      ? new IntersectionObserver(([e]) => { if (e && !e.isIntersecting) pause() }) : null
    if (io && box.current) io.observe(box.current)
    return () => { document.removeEventListener('visibilitychange', vis); io?.disconnect() }
  }, [open, send])

  // Full screen: the real thing where the browser offers it for an element, otherwise a page overlay (iPhone).
  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement === box.current || box.current?.classList.contains('mp-over') === true)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  useEffect(() => {
    if (!full) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && box.current?.classList.contains('mp-over')) { box.current.classList.remove('mp-over'); setFull(false) } }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [full])

  const start = () => {
    reduced.current = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    setSlow(reduced.current); setLoop(!reduced.current)
    // With reduced motion the first press only shows the movement's start; Play then runs it at half speed once.
    wantPlay.current = !reduced.current
    setOpen(true)
  }
  // Opened from a button that already asked for it: no second press.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (autoStart) start() }, [])
  const close = () => {
    if (document.fullscreenElement === box.current) void document.exitFullscreen?.()
    box.current?.classList.remove('mp-over')
    setOpen(false); setReady(false); setBroken(false); setPlaying(false); setFull(false)
  }
  const toggleFull = () => {
    const el = box.current
    if (!el) return
    if (document.fullscreenElement === el) { void document.exitFullscreen(); return }
    if (el.classList.contains('mp-over')) { el.classList.remove('mp-over'); setFull(false); return }
    if (el.requestFullscreen && document.fullscreenEnabled) el.requestFullscreen().catch(() => { el.classList.add('mp-over'); setFull(true) })
    else { el.classList.add('mp-over'); setFull(true) }
  }
  // A frame that loads but never says it is ready (missing, withdrawn or failed) is shown as unavailable.
  const loaded = () => window.setTimeout(() => setReady((r) => { if (!r) setBroken(true); return r }), 2500)

  if (!open) {
    return (
      <button type="button" className={`btn secondary small mp-start${compact ? ' mp-compact' : ''}`} onClick={start} aria-label={`Play demonstration: ${name}`}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14"><path d="M3 1.5v11l9-5.5z" fill="currentColor" /></svg>
        Play demonstration
      </button>
    )
  }
  return (
    <div className={`mp${compact ? ' mp-compact' : ''}${stage ? ' mp-fit' : ''}`} ref={box} role="group" aria-label={`${name} demonstration`}>
      <div className="mp-stage">
        {broken ? (
          <p className="mp-broken" role="status">This demonstration can&apos;t be shown right now. Follow the written cues instead.</p>
        ) : (
          <iframe ref={frame} src={`/motion-frame/${ws}/${asset}`} title={`${name}: animated demonstration`} sandbox="allow-scripts"
            loading="eager" referrerPolicy="no-referrer" tabIndex={-1} onLoad={loaded} />
        )}
      </div>
      <div className="mp-bar">
        <button type="button" className="btn small" disabled={!ready || broken} aria-pressed={playing}
          onClick={() => { if (playing) send({ type: 'pause' }); else send({ type: 'play' }) }}>{playing ? 'Pause' : 'Play'}</button>
        <button type="button" className="btn secondary small" disabled={!ready || broken} aria-pressed={slow}
          onClick={() => { const v = !slow; setSlow(v); send({ type: 'rate', value: v ? 0.5 : 1 }) }}>{stage ? 'Slow motion' : slow ? 'Slow motion on' : 'Slow motion'}</button>
        <button type="button" className="btn secondary small" disabled={!ready || broken} aria-pressed={loop}
          onClick={() => { const v = !loop; setLoop(v); send({ type: 'loop', value: v }) }}>{stage ? 'Loop' : loop ? 'Loop on' : 'Loop off'}</button>
        <button type="button" className="btn secondary small" disabled={!ready || broken} onClick={() => { send({ type: 'seek', value: 0 }); if (playing) send({ type: 'play' }) }}>Restart</button>
        <button type="button" className="btn secondary small" disabled={broken} aria-pressed={full} onClick={toggleFull}>{full ? 'Exit full screen' : 'Full screen'}</button>
        {stage ? null : <button type="button" className="link small" onClick={close}>Close</button>}
      </div>
      <p className="small muted mp-note">{slow ? 'Half speed. ' : ''}Illustration of the movement. Your coach&apos;s cues come first.</p>
    </div>
  )
}
