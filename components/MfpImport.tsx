'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { clearNutritionImport, importNutrition } from '@/app/actions/nutrition'
import { inBatches, readMfpFile, type MfpResult } from '@/lib/app/mfp'
import type { ImportState } from '@/lib/app/intake-days'
import { Icon } from '@/components/Icon'
import { toast } from '@/lib/toast'
import '@/app/nutrition.css'

const day = (d: string) => new Date(d.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

// Brings in a food diary from MyFitnessPal's own export. The file is read here, in the browser, and only the day, meal
// name, calories and macros are sent. `client` is set when the coach does it for a client.
export function MfpImport({ ws, client, today, last, readOnly }: { ws: string; client: string | null; today: string; last: ImportState | null; readOnly?: boolean }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [found, setFound] = useState<Extract<MfpResult, { ok: true }> | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [ask, setAsk] = useState(false)
  const [pending, start] = useTransition()

  const read = async (f: File) => {
    setMsg(null); setFound(null)
    const r = await f.arrayBuffer().then((b) => readMfpFile(new Uint8Array(b), today)).catch(() => ({ ok: false as const, error: "We couldn't open that file. Try exporting it again." }))
    if (r.ok) setFound(r); else setMsg(r.error)
  }
  const save = () => start(async () => {
    setMsg(null)
    for (const part of inBatches(found!.items)) {
      const r = await importNutrition(ws, client, part).catch(() => ({ ok: false as const, error: "We couldn't save it all. Check your connection and press Add again: nothing is counted twice." }))
      if (!r.ok) return setMsg(r.error)
    }
    toast(`${found!.days} ${found!.days === 1 ? 'day' : 'days'} added from MyFitnessPal`)
    setFound(null); router.refresh()
  })
  const clear = () => start(async () => {
    const r = await clearNutritionImport(ws, client).catch(() => ({ ok: false as const, error: "We couldn't remove it. Check your connection and try again." }))
    if (!r.ok) return setMsg(r.error)
    setAsk(false); toast('MyFitnessPal data removed'); router.refresh()
  })

  return (
    <div className="mfp">
      {last ? <p className="mfp-last"><Icon name="checkCircle" size={16} /> <span>Food from {day(last.from)} to {day(last.to)}. Last added {day(last.at)}.</span></p>
        : <p>{client ? 'Bring in this client’s food diary to track their calories and macros here.' : 'Log your food in MyFitnessPal? Add it here so your coach can see your calories and macros.'}</p>}
      {readOnly ? null : found ? (
        <div className="mfp-found" role="group" aria-label="Food diary found">
          <p><strong>{found.days} {found.days === 1 ? 'day' : 'days'} of food</strong>, {day(found.from)} to {day(found.to)}. {client ? null : 'Your coach will see each day’s calories, protein, carbs and fat. '}Days already added are replaced, not doubled.</p>
          {found.skipped ? <p className="small muted">{found.skipped} {found.skipped === 1 ? 'line was' : 'lines were'} left out: over 12 months old, in the future, or not readable.</p> : null}
          <div className="row">
            <button type="button" className="btn" disabled={pending} onClick={save}>{pending ? 'Adding…' : `Add ${found.days} ${found.days === 1 ? 'day' : 'days'}`}</button>
            <button type="button" className="btn secondary" disabled={pending} onClick={() => setFound(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn secondary" disabled={pending} onClick={() => input.current?.click()}><Icon name="upload" size={16} /> {last ? 'Add newer days' : 'Upload MyFitnessPal export'}</button>
      )}
      <input ref={input} type="file" accept=".csv,.zip,text/csv,application/zip" hidden aria-label="MyFitnessPal export file" tabIndex={-1}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f) }} />
      <p role="alert">{msg}</p>
      <details>
        <summary>How to get the file</summary>
        <ol>
          <li>{client ? 'Ask your client to sign' : 'Sign'} in at myfitnesspal.com on a computer or in a phone’s browser.</li>
          <li>Open Reports, then choose Export Data and the dates to include.</li>
          <li>MyFitnessPal emails a ZIP file. Upload it here as it is, or the nutrition CSV inside it.</li>
        </ol>
        <p className="small muted">MyFitnessPal decides who can export, and some accounts may need its Premium plan. It doesn’t offer other apps a live connection, so add a new file whenever you want newer days.</p>
      </details>
      {last && !readOnly ? (ask ? (
        <div role="group" aria-label="Remove MyFitnessPal data">
          <p>Remove every day that came from MyFitnessPal? Meals logged in CoachMetric stay.</p>
          <div className="row"><button type="button" className="btn small" disabled={pending} onClick={clear}>{pending ? 'Removing…' : 'Remove'}</button>
            <button type="button" className="btn small secondary" disabled={pending} onClick={() => setAsk(false)}>Keep it</button></div>
        </div>
      ) : <button type="button" className="link small" onClick={() => setAsk(true)}>Remove MyFitnessPal data</button>) : null}
    </div>
  )
}
