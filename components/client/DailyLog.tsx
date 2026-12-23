'use client'
import { useCallback, useEffect, useId, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Icon, type IconName } from '@/components/Icon'
import { PROVIDER, isProvider } from '@/lib/wearables/catalogue'
import { confirmImported } from '@/app/actions/wearables'
import type { Autofill, AutoItem } from '@/lib/wearables/autofill'
import type { MetricLog, MetricRow } from '@/app/c/[ws]/use-metric-log'
import { dailyText, fieldKind, fromDraft, toDraft, type Draft } from '@/lib/app/daily-value'
import { detailForDaily } from '@/lib/app/metric-detail'
import { Sheet } from './Sheet'
import { MealFields } from './MealAnswer'
import { answerText } from '@/lib/app/meal-plan'
import { focusMissing, mealDraft, mealProblem, sameAnswer, type MealLogState } from './use-meal-log'
import type { MealDay } from '@/lib/app/meal-plan'

export type DailyExtras = {
  dateText: string // "Tue 22 Dec"
  autofill: Autofill | null
  food: { text: string | null; href: string } | null
  meals: MealDay // the coach's meals for this date and the client's answer about them
  openAll: boolean // arrived from Check-in: open every field straight away
}

const ICONS: Record<string, IconName> = { weight: 'bodyScale', steps: 'footprints', sleep_hours: 'moon', energy: 'bolt', hunger: 'utensils' }
const nameOf = (p: string | null | undefined) => (p && isProvider(p) ? PROVIDER[p].label : 'your device')
const ago = (iso: string | null) => {
  if (!iso) return 'not yet'
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`
}
type Open = { kind: 'meals'; key: 'meals' } | { kind: 'one'; key: string } | { kind: 'review'; key: string } | { kind: 'all' } | null

// The phone's Daily log: one row per measurement. A row opens the editor for that measurement on the chosen day in
// one tap; "Log all" opens the same fields together. Nothing is sent until Save (or, for a device reading, until it
// is confirmed), and closing an editor sends nothing.
export function DailyLog({ ws, date, rows, log, meals, readOnly, extras }: { ws: string; date: string; rows: MetricRow[]; log: MetricLog; meals: MealLogState; readOnly: boolean; extras: DailyExtras }) {
  const [open, setOpen] = useState<Open>(null)
  const [said, setSaid] = useState('')
  const last = useRef<string | null>(null)
  const show = (o: Open) => { last.current = o && 'key' in o ? o.key : 'all'; setSaid(''); setOpen(o) }
  const count = rows.length + meals.of
  const close = useCallback(() => setOpen(null), [])
  const returnTo = useCallback(() => document.getElementById(`dl-${last.current}`), [])
  const pendingFor = (key: string) => {
    const i = extras.autofill?.items.find((x) => x.checkin === key)
    return i && i.device !== null && i.observation && log.state[key]?.saved === null && !(key in log.waiting) ? i : null
  }

  // "Daily log" on Check-in opens the same editor here. The address is tidied so a reload doesn't reopen it.
  useEffect(() => {
    if (!extras.openAll || readOnly || !count || !window.matchMedia('(max-width: 767px)').matches) return
    show({ kind: 'all' })
    const u = new URL(location.href); u.searchParams.delete('log'); history.replaceState(history.state, '', u)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const row = open && open.kind !== 'all' ? rows.find((r) => r.key === open.key) ?? null : null
  const history_ = (r: MetricRow) => { const d = detailForDaily(r.key); return d ? `/c/${ws}/progress/${d}?p=7&d=${date}&from=log` : null }

  return (
    <div className="dlog">
      <div className="dlog-head">
        <h2>Daily log</h2>
        {count ? <span className="dlog-n"><span className="tnum dcicount">{log.logged + meals.done} of {count}</span><span className="sr"> logged</span></span> : null}
        {count && !readOnly ? <button type="button" id="dl-all" className="dlog-all" onClick={() => show({ kind: 'all' })}>Log all</button> : null}
      </div>
      <p className="sr" role="status">{said}</p>
      {!rows.length ? <p className="dlog-empty">All measurements are switched off. <Link className="link" href={`/c/${ws}/settings`}>Choose what to track</Link></p> : null}
      <ul className="dlog-list" role="list">
        {rows.map((r) => {
          const s = log.state[r.key]!
          const wait = r.key in log.waiting, w = log.waiting[r.key] ?? null
          const review = readOnly ? null : pendingFor(r.key)
          const href = history_(r)
          const inner = (
            <>
              <span className="dlog-i" aria-hidden="true"><Icon name={ICONS[r.key] ?? 'activity'} size={22} /></span>
              <span className="dlog-l">{r.label}</span>
              {wait ? <span className="dlog-v wait">{w === null ? 'Clearing' : dailyText(r, w)}<small>Not sent yet</small></span>
                : s.saved !== null ? <span className="dlog-v"><span className="sr">, </span>{dailyText(r, s.saved)}</span>
                : review ? <span className="dlog-v act"><span className="sr">, </span>Review {nameOf(review.provider)} <Icon name="chevron" size={18} /></span>
                : readOnly ? <span className="dlog-v"><span className="sr">, not logged</span></span>
                : <span className="dlog-v act"><span className="sr">, not logged, add</span><Icon name="plus" size={22} /></span>}
            </>
          )
          return (
            <li key={r.key}>
              {readOnly ? (href ? <Link className="dlog-row" href={href}>{inner}</Link> : <div className="dlog-row">{inner}</div>)
                : <button type="button" id={`dl-${r.key}`} className="dlog-row" aria-haspopup="dialog" onClick={() => show({ kind: review ? 'review' : 'one', key: r.key })}>{inner}</button>}
            </li>
          )
        })}
        {meals.day ? (() => {
          const a = meals.day.answer
          const inner = (
            <>
              <span className="dlog-i" aria-hidden="true"><Icon name="clipboard" size={22} /></span><span className="dlog-l">Coach’s meals</span>
              <span className={`dlog-v${!a && meals.of && !readOnly ? ' act' : ''}`}><span className="sr">, stuck to them: </span>{a ? answerText(a) : !meals.of ? 'None set' : readOnly ? 'No answer' : 'Yes or No?'}{readOnly ? null : <> <Icon name="chevron" size={18} /></>}</span>
            </>
          )
          return <li>{readOnly ? <Link className="dlog-row" href={`/c/${ws}/nutrition?date=${date}`}>{inner}</Link>
            : <button type="button" id="dl-meals" className="dlog-row" aria-haspopup="dialog" onClick={() => show({ kind: 'meals', key: 'meals' })}>{inner}</button>}</li>
        })() : null}
        {extras.food ? (
          <li><Link className="dlog-row" href={extras.food.href}>
            <span className="dlog-i" aria-hidden="true"><Icon name="flame" size={22} /></span><span className="dlog-l">Food</span>
            <span className={`dlog-v${extras.food.text ? '' : ' act'}`}><span className="sr">, </span>{extras.food.text ?? 'Log meals'} <Icon name="chevron" size={18} /></span>
          </Link></li>
        ) : null}
      </ul>

      {open?.kind === 'all' ? <AllEditor ws={ws} rows={rows} log={log} meals={meals} extras={extras} onClose={close} returnTo={returnTo} say={setSaid} /> : null}
      {open?.kind === 'meals' && meals.day ? <MealsEditor meals={meals} dateText={extras.dateText} onClose={close} returnTo={returnTo} say={setSaid} /> : null}
      {open?.kind === 'one' && row ? (
        <OneEditor key={row.key} ws={ws} date={date} r={row} log={log} extras={extras} device={extras.autofill?.items.find((x) => x.checkin === row.key) ?? null}
          history={history_(row)} onClose={close} returnTo={returnTo} say={setSaid} />
      ) : null}
      {open?.kind === 'review' && row && extras.autofill ? (
        <Review ws={ws} date={date} r={row} log={log} extras={extras} item={extras.autofill.items.find((x) => x.checkin === row.key)!}
          history={history_(row)} onClose={close} onType={() => setOpen({ kind: 'one', key: row.key })} returnTo={returnTo} say={setSaid} />
      ) : null}
    </div>
  )
}

// The right control for a measurement: big labelled options for a rating, hours and minutes for a duration, and one
// large number box otherwise.
function Field({ r, d, set, focus, error, hint, compact }: { r: MetricRow; d: Draft; set: (d: Draft) => void; focus?: boolean; error?: string | null; hint?: string | null; compact?: boolean }) {
  const kind = fieldKind(r), id = `m-${r.key}`, eid = useId()
  const auto = focus ? { 'data-autofocus': '' } : {}
  const target = r.target !== null ? `Target ${dailyText(r, r.target)}` : null
  const note = [hint, target].filter(Boolean).join(' · ')
  const about = { 'aria-describedby': error || note ? eid : undefined, 'aria-invalid': error ? true : undefined }
  const under = <p id={eid} className={`mfield-note${error ? ' bad' : ''}`} role={error ? 'alert' : undefined}>{error ?? note}</p>
  if (kind === 'rating') {
    const opts = Array.from({ length: Math.round(r.max - r.min) + 1 }, (_, i) => r.min + i)
    return (
      <fieldset className="mfield mrate">
        <legend className={compact ? '' : 'sr'}>{r.label}</legend>
        <div className="mrate-opts" style={{ gridTemplateColumns: `repeat(${opts.length > 6 ? Math.ceil(opts.length / 2) : opts.length}, minmax(0, 1fr))` }}>
          {opts.map((n, i) => (
            <label key={n}>
              <input type="radio" name={id} value={n} checked={d.a === String(n)} onChange={() => set({ a: String(n), b: '' })} {...(focus && (d.a ? d.a === String(n) : i === 0) ? auto : {})} />
              <span>{n}{i === 0 ? <small>Low</small> : i === opts.length - 1 ? <small>High</small> : null}</span>
            </label>
          ))}
        </div>
        {under}
      </fieldset>
    )
  }
  if (kind === 'duration') {
    return (
      <fieldset className="mfield mdur">
        <legend className={compact ? '' : 'sr'}>{r.label}</legend>
        <div className="mdur-in">
          <label htmlFor={id}><input id={id} type="number" inputMode="numeric" min={r.min} max={r.max} step={1} value={d.a} onChange={(e) => set({ ...d, a: e.target.value })} {...auto} {...about} /><span>hours</span></label>
          <label htmlFor={`${id}-min`}><input id={`${id}-min`} type="number" inputMode="numeric" min={0} max={59} step={1} value={d.b} onChange={(e) => set({ ...d, b: e.target.value })} {...about} /><span>minutes</span></label>
        </div>
        {under}
      </fieldset>
    )
  }
  return (
    <div className="mfield mnum">
      <label htmlFor={id} className={compact ? '' : 'sr'}>{r.label}{r.unit ? <span className="sr">, in {r.unit}</span> : null}</label>
      <span className="mnum-in">
        <input id={id} type="number" inputMode={r.step >= 1 ? 'numeric' : 'decimal'} min={r.min} max={r.max} step={r.step >= 1 ? 1 : 'any'} value={d.a} onChange={(e) => set({ a: e.target.value, b: '' })} enterKeyHint="done" {...auto} {...about} />
        <span aria-hidden="true">{r.unit || r.label.toLowerCase()}</span>
      </span>
      {under}
    </div>
  )
}

type Common = { ws: string; log: MetricLog; extras: DailyExtras; onClose: () => void; returnTo: () => HTMLElement | null; say: (s: string) => void }
// What went wrong, in the client's terms. A value changed elsewhere is named, and what they typed is kept.
const failText = (r: MetricRow, f: { error: string; latest?: number | null }) =>
  f.latest === undefined ? f.error : `${f.error} It now says ${f.latest === null ? 'nothing' : dailyText(r, f.latest)}. Save again to replace it with yours.`

function OneEditor({ ws, date, r, log, extras, device, history, onClose, returnTo, say }: Common & { date: string; r: MetricRow; device: AutoItem | null; history: string | null }) {
  const s = log.state[r.key]!
  const queued = r.key in log.waiting ? log.waiting[r.key]! : null
  const [d, setD] = useState<Draft>(() => toDraft(r, queued ?? s.saved))
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const run = async (value: number | null) => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(null)
    const res = await log.send(r.key, value, log.state[r.key]!.version)
    lock.current = false; setBusy(false)
    if (res.ok) { say(value === null ? `${r.label} cleared` : `${r.label} saved, ${dailyText(r, value)}`); onClose(); return }
    setRetry(!!res.waiting); setError(failText(r, res))
  }
  const save = () => {
    const v = fromDraft(r, d)
    if ('error' in v) return setError(v.error)
    if (v.value === null) return setError(s.saved === null ? 'Enter a value first.' : 'Enter a value, or use Clear entry.')
    if (v.value === s.saved && !(r.key in log.waiting)) return onClose()
    void run(v.value)
  }
  const [using, startUse] = useTransition()
  const differs = device && device.device !== null && device.observation && s.saved !== null && Math.abs(device.device - s.saved) >= 0.051 ? device : null
  const useDevice = () => startUse(async () => {
    setError(null)
    try {
      const x = await confirmImported(ws, date, [{ observation: differs!.observation!, replace: true }])
      if (!x.ok) return setError(x.error)
      log.adopt(r.key, differs!.device!, differs!.provider); say(`${r.label} saved from ${nameOf(differs!.provider)}`); onClose()
    } catch { setError("We couldn't save that. Check your connection and try again.") }
  })
  return (
    <Sheet open onClose={onClose} returnTo={returnTo} title={r.label} sub={extras.dateText}
      foot={<button type="submit" form="dlog-one" className="btn csheet-save" disabled={busy || using} aria-busy={busy}>{busy ? 'Saving…' : retry ? 'Try again' : 'Save'}</button>}>
      <form id="dlog-one" noValidate onSubmit={(e) => { e.preventDefault(); save() }}>
        <Field r={r} d={d} set={(x) => { setD(x); setError(null) }} focus error={error} hint={s.source && s.saved !== null ? `From ${nameOf(s.source)}` : null} />
        {differs ? (
          <div className="mdev"><span>{nameOf(differs.provider)} recorded <b>{dailyText(r, differs.device!)}</b>.</span>
            <button type="button" className="link" disabled={using} onClick={useDevice}>{using ? 'Saving…' : 'Use this instead'}</button></div>
        ) : null}
        <div className="csheet-links">
          {history ? <Link href={history}>View history</Link> : null}
          {s.saved !== null ? <button type="button" disabled={busy} onClick={() => void run(null)}>Clear entry</button> : null}
        </div>
      </form>
    </Sheet>
  )
}

// The coach's meals for the day and the question about them.
function MealsEditor({ meals, dateText, onClose, returnTo, say }: { meals: MealLogState; dateText: string } & Pick<Common, 'onClose' | 'returnTo' | 'say'>) {
  const day = meals.day!
  const [d, setD] = useState(() => mealDraft(day))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const router = useRouter()
  const lock = useRef(false)
  const save = async () => {
    if (lock.current) return
    if (day.answer && sameAnswer(d, mealDraft(day))) return onClose()
    lock.current = true; setBusy(true); setError(null)
    const r = await meals.save(d)
    lock.current = false; setBusy(false)
    if (!r.ok) { setError(r.error); return focusMissing('#dlog-meals') }
    say(`Coach’s meals saved, ${answerText({ adhered: d.kept.every(Boolean), meals_kept: d.kept.map((k) => k === true) })}`); onClose(); router.refresh()
  }
  const can = !d.type || !!day.plans[d.type]
  return (
    <Sheet open onClose={onClose} returnTo={returnTo} title="Coach’s meals" sub={dateText} className="tall"
      foot={can ? <button type="submit" form="dlog-meals" className="btn csheet-save" disabled={busy} aria-busy={busy}>{busy ? 'Saving…' : 'Save'}</button> : null}>
      <form id="dlog-meals" noValidate onSubmit={(e) => { e.preventDefault(); void save() }}>
        <MealFields day={day} d={d} set={(x) => { setD(x); setError(null) }} error={error} disabled={busy} />
      </form>
    </Sheet>
  )
}

function AllEditor({ rows, log, meals, extras, onClose, returnTo, say }: Common & { rows: MetricRow[]; meals: MealLogState }) {
  const [md, setMd] = useState(() => (meals.day && meals.of ? mealDraft(meals.day) : null))
  const [mErr, setMErr] = useState<string | null>(null)
  const router = useRouter()
  const [ds, setDs] = useState<Record<string, Draft>>(() => Object.fromEntries(rows.map((r) => [r.key, toDraft(r, log.waiting[r.key] ?? log.state[r.key]!.saved)])))
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [top, setTop] = useState<string | null>(null)
  const lock = useRef(false)
  const firstEmpty = rows.find((r) => log.state[r.key]!.saved === null)?.key
  const save = async () => {
    if (lock.current) return
    const bad: Record<string, string> = {}, todo: { r: MetricRow; v: number }[] = []
    for (const r of rows) {
      const v = fromDraft(r, ds[r.key]!), was = log.state[r.key]!.saved
      if ('error' in v) bad[r.key] = v.error
      else if (v.value === null) { if (was !== null) bad[r.key] = 'Enter a value. To remove an entry, open it on its own and choose Clear entry.' }
      else if (v.value !== was || r.key in log.waiting) todo.push({ r, v: v.value })
    }
    // The meals question may wait (the day isn't over yet), but a half-given answer is not dropped quietly.
    const answer = md && !sameAnswer(md, mealDraft(meals.day!)) ? md : null
    const half = answer ? mealProblem(meals.day!, answer) : null
    setErrs(bad); setTop(null); setMErr(half)
    if (half && !Object.keys(bad).length) return focusMissing('#dlog-all')
    if (Object.keys(bad).length) { document.getElementById(`m-${Object.keys(bad)[0]}`)?.focus(); return }
    if (!todo.length && !answer) { if (meals.done || rows.some((r) => ds[r.key]!.a || ds[r.key]!.b)) onClose(); else setTop('Fill in at least one thing.'); return }
    lock.current = true; setBusy(true)
    // Each measurement is its own record, exactly as when logged one at a time; one failing leaves the rest saved.
    const fails: Record<string, string> = {}
    await Promise.all(todo.map(async ({ r, v }) => { const x = await log.send(r.key, v, log.state[r.key]!.version); if (!x.ok) fails[r.key] = failText(r, x) }))
    if (answer) { const x = await meals.save(answer); if (x.ok) router.refresh(); else { fails.meals = x.error; setMErr(x.error) } }
    lock.current = false; setBusy(false); setErrs(fails)
    const n = todo.length + (answer ? 1 : 0) - Object.keys(fails).length
    if (!Object.keys(fails).length) { say(`${n} saved`); onClose() } else setTop(n ? `${n} saved. Check the rest below.` : 'Not saved. Check the messages below, then save again.')
  }
  return (
    <Sheet open onClose={onClose} returnTo={returnTo} title="Daily log" sub={extras.dateText} className="tall"
      foot={<>{top ? <p role="alert" className="csheet-msg">{top}</p> : null}<button type="submit" form="dlog-all" className="btn csheet-save" disabled={busy} aria-busy={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <form id="dlog-all" noValidate className="mall" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <p className="mall-tip">Leave anything you didn&apos;t measure empty.</p>
        {rows.map((r) => {
          const dev = extras.autofill?.items.find((x) => x.checkin === r.key)
          const s = log.state[r.key]!
          return <Field key={r.key} compact r={r} d={ds[r.key]!} error={errs[r.key]} focus={r.key === firstEmpty && fieldKind(r) !== 'rating'}
            set={(x) => { setDs((o) => ({ ...o, [r.key]: x })); setErrs((o) => { const n = { ...o }; delete n[r.key]; return n }) }}
            hint={s.saved === null && dev && dev.device !== null ? `${nameOf(dev.provider)} has ${dailyText(r, dev.device)}, not added yet` : s.source && s.saved !== null ? `From ${nameOf(s.source)}` : null} />
        })}
        {md ? <div className="mall-meals"><h3>Meals from your coach</h3><MealFields day={meals.day!} d={md} set={(x) => { setMd(x); setMErr(null) }} error={mErr} disabled={busy} /></div> : null}
      </form>
    </Sheet>
  )
}

// A device reading waiting for a decision: what it is, when it arrived and what confirming does.
function Review({ ws, date, r, log, extras, item, history, onClose, onType, returnTo, say }: Common & { date: string; r: MetricRow; item: AutoItem; history: string | null; onType: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, start] = useTransition()
  const lock = useRef(false)
  const who = nameOf(item.provider)
  const confirm = () => {
    if (lock.current) return
    lock.current = true
    start(async () => {
      setError(null)
      try {
        const x = await confirmImported(ws, date, [{ observation: item.observation! }])
        lock.current = false
        if (!x.ok) return setError(x.error)
        const o = Object.values(x.outcomes)
        if (!o.includes('saved') && !o.includes('unchanged')) return setError(o.includes('kept_manual') ? 'You already logged this yourself, so your own entry was kept.' : "This reading can't be added. Enter the value yourself instead.")
        log.adopt(r.key, item.device!, item.provider); say(`${r.label} added from ${who}, ${dailyText(r, item.device!)}`); onClose()
      } catch { lock.current = false; setError("We couldn't add that. Check your connection and try again.") }
    })
  }
  return (
    <Sheet open onClose={onClose} returnTo={returnTo} title={`${r.label} from ${who}`} sub={extras.dateText}
      foot={<>
        <button type="button" className="btn csheet-save" data-autofocus="" disabled={busy} aria-busy={busy} onClick={confirm}>{busy ? 'Adding…' : 'Add to my log'}</button>
        <button type="button" className="btn secondary csheet-save" disabled={busy} onClick={onType}>Enter a different value</button>
      </>}>
      <div className="mrev">
        <strong className="mrev-v">{dailyText(r, item.device!)}</strong>
        <p className="mrev-s">{who}{extras.autofill?.demo ? ' (demo connection)' : ''} · last synced {ago(extras.autofill?.lastSync ?? null)}</p>
        <p>Adding it saves {dailyText(r, item.device!)} as your {r.label.toLowerCase()} for {extras.dateText}, where your coach can see it. Until then it doesn&apos;t count as logged.</p>
        {error ? <p role="alert" className="csheet-msg">{error}</p> : null}
        <div className="csheet-links">{history ? <Link href={history}>View history</Link> : null}<Link href={`/c/${ws}/devices`}>Device settings</Link></div>
      </div>
    </Sheet>
  )
}
