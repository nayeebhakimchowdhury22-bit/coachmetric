'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Icon } from '../Icon'
import { savePhoto, deletePhoto } from '@/app/actions/photos'
import { POSES, photoSrc, type Pose } from '@/lib/app/photo-check'
import { toast } from '@/lib/toast'

export type DayPhoto = { id: string; pose: Pose }

// Shrinks a camera photo on the phone before sending it (a 12 MP photo becomes a few hundred KB), turned
// upright. The server decodes and redraws it again, so this is only about speed and mobile data.
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.88))
    if (out) return out
  } catch { /* the browser can't decode it: send the file as it is and let the server decide */ }
  return file
}

// Front, side and back for one day: tap an empty slot to take or choose a photo, tap Remove twice to delete.
export function PhotoPicker({ ws, date, photos, readOnly }: { ws: string; date: string; photos: DayPhoto[]; readOnly: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState<Pose | null>(null)
  const [arm, setArm] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [, start] = useTransition()
  const inputs = useRef<Record<string, HTMLInputElement | null>>({})

  const pick = async (pose: Pose, file: File | undefined) => {
    if (!file) return
    setMsg(null); setBusy(pose)
    try {
      const blob = await shrink(file)
      const fd = new FormData(); fd.append('photo', blob, 'photo')
      const r = await savePhoto(ws, date, pose, fd)
      if (!r.ok) setMsg(r.error)
      else { toast(`${POSES.find((p) => p.k === pose)!.label} photo saved`); start(() => router.refresh()) }
    } catch { setMsg("We couldn't send that photo. Check your connection and try again.") }
    setBusy(null)
    if (inputs.current[pose]) inputs.current[pose]!.value = ''
  }
  const remove = async (p: DayPhoto) => {
    if (arm !== p.id) { setArm(p.id); return }
    setArm(null); setMsg(null)
    const r = await deletePhoto(ws, p.id)
    if (!r.ok) setMsg(r.error); else { toast('Photo removed'); start(() => router.refresh()) }
  }

  return (
    <div className="photopick">
      <div className="photoslots">
        {POSES.map(({ k, label }) => {
          const have = photos.find((p) => p.pose === k)
          return (
            <div className={`pslot${have ? ' has' : ''}`} key={k}>
              {have ? (
                <>
                  <a href={photoSrc(ws, have.id, 'full')} target="_blank" rel="noopener" className="pthumb" aria-label={`${label} photo, open full size`}>
                    <img src={photoSrc(ws, have.id)} alt="" loading="lazy" />
                  </a>
                  <span className="plabel">{label}</span>
                  {readOnly ? null : (
                    <button type="button" className="link small premove" onClick={() => void remove(have)} aria-label={arm === have.id ? `Tap again to remove the ${label.toLowerCase()} photo` : `Remove ${label.toLowerCase()} photo`}>
                      {arm === have.id ? 'Tap again' : 'Remove'}
                    </button>
                  )}
                </>
              ) : (
                <label className={`padd${readOnly ? ' off' : ''}`} aria-disabled={readOnly || undefined}>
                  <input ref={(el) => { inputs.current[k] = el }} type="file" accept="image/jpeg,image/png,image/webp,image/*" disabled={readOnly || !!busy}
                    onChange={(e) => void pick(k, e.target.files?.[0])} aria-label={`Add ${label.toLowerCase()} photo`} />
                  <span className="padicon" aria-hidden="true">{busy === k ? <span className="spin" /> : <Icon name="camera" size={22} />}</span>
                  <span className="plabel">{busy === k ? 'Saving…' : label}</span>
                </label>
              )}
            </div>
          )
        })}
      </div>
      <p role="alert" className="small">{msg}</p>
    </div>
  )
}
