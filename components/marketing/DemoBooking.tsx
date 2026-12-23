'use client'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { bookDemo, type Diary } from '@/app/actions/demo'
import { emailSchema } from '@/lib/validation'
import { demoNameSchema } from '@/lib/demo/request'
import { BEST_TIMES, UK, dateIn, dayIn, isZone, partOfDay, sameClock, timeIn, whenLine, zoneName, type BestTime } from '@/lib/demo/when'
import { DiaryButtons } from './DiaryButtons'

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const PARTS = ['morning', 'afternoon', 'evening'] as const
const day = (d: string, add: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + add); return x.toISOString().slice(0, 10) }
const month = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(new Date(`${d}T12:00:00Z`))

// Two steps: who you are and when suits you, then a calendar of the times on offer. Times are shown in the visitor's own
// time zone, with UK time beside them when it differs.
export function DemoBooking({ initial }: { initial: string[] }) {
  const [slots, setSlots] = useState(initial)
  const [zone, setZone] = useState(UK)
  const [step, setStep] = useState<'you' | 'time' | 'done'>('you')
  const [name, setName] = useState(''), [email, setEmail] = useState(''), [best, setBest] = useState<BestTime | null>(null)
  const [website, setWebsite] = useState('')
  const [bad, setBad] = useState<{ name?: string; email?: string; best?: string }>({})
  const [picked, setPicked] = useState<string | null>(null), [slot, setSlot] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null), [diary, setDiary] = useState<Diary | null>(null)
  const [pending, start] = useTransition()
  const head = useRef<HTMLHeadingElement>(null), moved = useRef(false), times = useRef<HTMLDivElement>(null)

  useEffect(() => { const z = Intl.DateTimeFormat().resolvedOptions().timeZone; if (z && isZone(z)) setZone(z) }, [])
  // Each step starts at its heading, for the eye and for screen readers.
  useEffect(() => { if (moved.current) { head.current?.focus({ preventScroll: true }); head.current?.scrollIntoView({ block: 'center' }) } }, [step])
  const go = (s: typeof step) => { moved.current = true; setError(null); setStep(s) }

  const days = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const s of slots) { const d = dateIn(new Date(s), zone); m.set(d, [...(m.get(d) ?? []), s]) }
    return m
  }, [slots, zone])
  const dates = [...days.keys()].sort()
  const suits = (d: string) => best === 'any' || days.get(d)!.some((s) => partOfDay(new Date(s), zone) === best)
  const open = picked && days.has(picked) ? picked : dates.find(suits) ?? dates[0]
  const cells = useMemo(() => {
    if (!dates.length) return []
    const first = day(dates[0], -((new Date(`${dates[0]}T12:00:00Z`).getUTCDay() + 6) % 7)), out: string[] = []
    for (let d = first; d <= dates.at(-1)! || out.length % 7; d = day(d, 1)) out.push(d)
    return out
  }, [dates.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const abroad = slots.length > 0 && !sameClock(new Date(slots[0]), zone)

  const next = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setWebsite(String(new FormData(e.currentTarget).get('website') ?? '')) // read here: a robot may fill it before the page is ready
    const n = demoNameSchema.safeParse(name), m = emailSchema.safeParse(email)
    const b = { name: n.success ? undefined : n.error.issues[0].message, email: m.success ? undefined : 'Enter a valid email address.', best: best ? undefined : 'Choose when suits you best.' }
    setBad(b)
    const wrong = b.name ? 'dm-name' : b.email ? 'dm-email' : b.best ? 'dm-best-morning' : null
    if (wrong) return document.getElementById(wrong)?.focus()
    go('time')
  }
  const book = () => start(async () => {
    if (!slot) return
    setError(null)
    const r = await bookDemo({ name, email, best, start: slot, zone }, website)
      .catch(() => ({ ok: false as const, error: 'We couldn’t reach CoachMetric. Check your connection and try again.', slots: undefined }))
    if (r.ok) { setDiary(r.diary); return go('done') }
    if (r.slots) { setSlots(r.slots); setSlot(null) }
    setError(r.error)
  })

  if (step === 'done' && slot && diary) return (
    <section className="dm-card" aria-labelledby="dm-h">
      <h2 id="dm-h" ref={head} tabIndex={-1}>You’re booked in</h2>
      <p className="dm-when">{whenLine(new Date(slot), zone)}</p>
      <p>A confirmation is on its way to <b>{email.trim()}</b>. It should arrive within a couple of minutes. If you can’t see it, look in Junk or Spam.</p>
      <h3>Add it to your diary</h3>
      <DiaryButtons diary={diary} />
    </section>
  )

  if (step === 'you') return (
    <form className="dm-card" onSubmit={next} noValidate aria-labelledby="dm-h">
      <h2 id="dm-h" ref={head} tabIndex={-1}>Your details</h2>
      <div className="dm-field">
        <label htmlFor="dm-name">Name</label>
        <input id="dm-name" autoComplete="name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-invalid={!!bad.name} aria-describedby={bad.name ? 'dm-name-e' : undefined} />
        {bad.name ? <p className="dm-err" id="dm-name-e">{bad.name}</p> : null}
      </div>
      <div className="dm-field">
        <label htmlFor="dm-email">Email address</label>
        <input id="dm-email" type="email" inputMode="email" autoComplete="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!bad.email} aria-describedby={bad.email ? 'dm-email-e' : undefined} />
        {bad.email ? <p className="dm-err" id="dm-email-e">{bad.email}</p> : null}
      </div>
      <fieldset className="dm-field" aria-describedby={bad.best ? 'dm-best-e' : undefined}>
        <legend>When is best for you?</legend>
        <div className="dm-best">
          {(Object.keys(BEST_TIMES) as BestTime[]).map((b) => (
            <label key={b}><input type="radio" name="best" id={`dm-best-${b}`} checked={best === b} onChange={() => { setBest(b); setPicked(null); setSlot(null) }} /><span>{BEST_TIMES[b]}</span></label>
          ))}
        </div>
        {bad.best ? <p className="dm-err" id="dm-best-e">{bad.best}</p> : null}
      </fieldset>
      <div className="dm-trap" aria-hidden="true"><label htmlFor="dm-website">Website</label><input id="dm-website" tabIndex={-1} autoComplete="off" name="website" defaultValue={website} /></div>
      <button className="mk-btn" type="submit">See available times</button>
      <p className="dm-fine">We use these details to arrange your demo. See our <a href="/privacy">privacy notice</a>.</p>
    </form>
  )

  const shown = days.get(open) ?? [], openAt = shown[0] ? new Date(shown[0]) : null
  return (
    <section className="dm-card" aria-labelledby="dm-h">
      <h2 id="dm-h" ref={head} tabIndex={-1}>Pick a day and time</h2>
      <p>{abroad ? <>Times are in your time zone, <b>{zoneName(zone)}</b>.</> : <>Times are in <b>UK time</b>.</>} <button type="button" className="dm-link" onClick={() => go('you')}>Change your details</button></p>
      {!dates.length ? <p>There are no times left just now. Please try again tomorrow.</p> : <div className="dm-pick">
        <div>
          <p className="dm-month">{month(cells[0], { month: 'long' }) === month(cells.at(-1)!, { month: 'long' }) ? '' : `${month(cells[0], { month: 'long' })} to `}{month(cells.at(-1)!, { month: 'long', year: 'numeric' })}</p>
          <div className="dm-cal" role="group" aria-label="Days">
            {WEEK.map((w) => <span key={w} className="dm-wd" aria-hidden="true">{w}</span>)}
            {cells.map((d, i) => {
              const n = days.get(d)?.length ?? 0, label = <>{i === 0 || d.endsWith('-01') ? <small>{month(d, { month: 'short' })}</small> : null}{+d.slice(8)}</>
              return n
                ? <button key={d} type="button" aria-pressed={d === open}
                    onClick={() => { setPicked(d); setSlot(null); setError(null); if (matchMedia('(max-width: 767px)').matches) requestAnimationFrame(() => times.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' })) }}><span className="sr">{month(d, { weekday: 'long', day: 'numeric', month: 'long' })}, {n === 1 ? '1 time' : `${n} times`}</span><span className="dm-num" aria-hidden="true">{label}</span></button>
                : <span key={d} className="dm-off">{label}</span>
            })}
          </div>
        </div>
        <div className="dm-times" ref={times}>
          <h3 aria-live="polite">{openAt ? dayIn(openAt, zone) : ''}</h3>
          {PARTS.map((p) => {
            const list = shown.filter((s) => partOfDay(new Date(s), zone) === p)
            return list.length ? <div key={p} role="group" aria-label={BEST_TIMES[p]}>
              <p className="dm-part">{BEST_TIMES[p].slice(0, -1)}{best === p ? <span> · suits you best</span> : null}</p>
              <div className="dm-slots">{list.map((s) => <button key={s} type="button" aria-pressed={s === slot} onClick={() => { setSlot(s); setError(null) }}>{timeIn(new Date(s), zone)}{abroad ? <small>{timeIn(new Date(s), UK)} UK</small> : null}</button>)}</div>
            </div> : null
          })}
        </div>
      </div>}
      <div className="dm-confirm">
        {error ? <p className="dm-err" role="alert">{error}</p> : null}
        <p className="dm-chosen" aria-live="polite">{slot ? whenLine(new Date(slot), zone) : 'Choose a time to carry on.'}</p>
        <button type="button" className="mk-btn" disabled={!slot || pending} onClick={book}>{pending ? 'Booking…' : 'Book this time'}</button>
      </div>
    </section>
  )
}
