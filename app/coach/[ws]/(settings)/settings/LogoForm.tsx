'use client'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { removeLogo, uploadLogo } from '@/app/actions/settings'
import { LOGO_MAX_BYTES, sniffLogo } from '@/lib/app/logo-check'

type Status = { kind: 'idle' | 'busy' } | { kind: 'done' | 'failed'; text: string }

// Logo and Home Screen icon (CM19). The file is checked in the browser for a quick answer, then checked
// and redrawn on the server, which is what counts.
export function LogoForm({ ws, logo, icon }: { ws: string; logo: string | null; icon: string | null }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })

  async function upload(file: File) {
    if (file.size > LOGO_MAX_BYTES) return setStatus({ kind: 'failed', text: 'That file is over 2 MB. Use a smaller logo.' })
    const sniff = sniffLogo(new Uint8Array(await file.slice(0, 512).arrayBuffer()))
    if (!sniff.ok) return setStatus({ kind: 'failed', text: sniff.error })
    setStatus({ kind: 'busy' })
    const form = new FormData()
    form.set('logo', file)
    const r = await uploadLogo(ws, form).catch(() => ({ ok: false as const, error: 'Could not reach the server. Check your connection.' }))
    if (input.current) input.current.value = ''
    if (!r.ok) return setStatus({ kind: 'failed', text: r.error })
    setStatus({ kind: 'done', text: 'Logo saved. Clients see it the next time a page loads.' })
    router.refresh()
  }

  async function remove() {
    setStatus({ kind: 'busy' })
    const r = await removeLogo(ws).catch(() => ({ ok: false as const, error: 'Could not reach the server. Check your connection.' }))
    if (!r.ok) return setStatus({ kind: 'failed', text: r.error })
    setStatus({ kind: 'done', text: 'Logo removed. Clients see your business name instead.' })
    router.refresh()
  }

  return (
    <div className="logoform">
      <div className="logorow">
        <figure className="logopv">
          {logo ? <img src={logo} alt="Your current logo" /> : <span className="muted small">No logo yet</span>}
          <figcaption className="small muted">In the app</figcaption>
        </figure>
        <figure className="logopv">
          {icon ? <img className="appicon" src={icon} alt="Your Home Screen icon" width={72} height={72} />
            : <img className="appicon" src="/icons/icon-192.png" alt="The CoachMetric Home Screen icon, used until you add a logo" width={72} height={72} />}
          <figcaption className="small muted">Home Screen icon</figcaption>
        </figure>
      </div>
      <div className="row tight">
        <label className="btn secondary small filebtn">
          {logo ? 'Replace logo' : 'Upload logo'}
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr" disabled={status.kind === 'busy'}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f) }} />
        </label>
        {logo ? <button type="button" className="btn ghost small" onClick={() => void remove()} disabled={status.kind === 'busy'}>Remove logo</button> : null}
      </div>
      <p role="status" aria-live="polite" className={status.kind === 'failed' ? 'error small' : 'small muted'}>
        {status.kind === 'done' || status.kind === 'failed' ? status.text
          : status.kind === 'busy' ? 'Checking and saving…'
          : 'PNG, JPEG or WebP, up to 2 MB. A square or wide logo on a plain background works best. SVG and animated images are not accepted.'}
      </p>
      <p className="small muted">We redraw your file as a fresh image and keep nothing else from it, such as where a photo was taken. Clients who add the app to their phone&apos;s Home Screen get your icon and business name.</p>
    </div>
  )
}
