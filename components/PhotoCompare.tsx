import Link from 'next/link'
import { POSES, photoSrc, type Pose } from '@/lib/app/photo-check'

export type PhotoRow = { id: string; local_date: string; pose: Pose }
const long = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

// Progress photos grouped by day, newest first, plus a side-by-side of two days for one pose.
// Used by the client (their Photos page) and the coach (the client's Progress tab). `base` is the page's own
// address with its query so far; the picker adds a, b and pose.
export function PhotoCompare({ ws, rows, base, a, b, pose }: { ws: string; rows: PhotoRow[]; base: string; a?: string; b?: string; pose?: string }) {
  const dates = [...new Set(rows.map((r) => r.local_date))].sort().reverse()
  if (!dates.length) return null
  const p = (POSES.find((x) => x.k === pose)?.k ?? 'front') as Pose
  const withPose = dates.filter((d) => rows.some((r) => r.local_date === d && r.pose === p))
  const right = b && withPose.includes(b) ? b : withPose[0]
  const left = a && withPose.includes(a) ? a : withPose[withPose.length - 1]
  const at = (d: string | undefined) => rows.find((r) => r.local_date === d && r.pose === p)
  const sep = base.includes('?') ? '&' : '?'
  const href = (q: Record<string, string | undefined>) => {
    const o = { a: left, b: right, pose: p, ...q }
    return `${base}${sep}${Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('&')}#compare`
  }
  return (
    <>
      <section className="card panel" id="compare" aria-labelledby="cmp-h">
        <div className="panelbar"><h2 id="cmp-h">Compare</h2>
          <nav className="segl" aria-label="Pose">{POSES.map((x) => <Link key={x.k} href={href({ pose: x.k })} aria-current={x.k === p ? 'page' : undefined}>{x.label}</Link>)}</nav>
        </div>
        {withPose.length ? (
          <div className="cmpgrid">
            {[['Before', left, 'a'] as const, ['After', right, 'b'] as const].map(([label, d, key]) => {
              const ph = at(d)
              return (
                <figure key={key} className="cmpcol">
                  {ph ? <img src={photoSrc(ws, ph.id, 'full')} alt={`${POSES.find((x) => x.k === p)!.label} photo, ${long(d!)}`} loading="lazy" /> : null}
                  <figcaption>
                    <span className="small muted">{label}</span>
                    <nav className="cmpdates" aria-label={`${label} date`}>
                      {withPose.slice(0, 12).map((x) => <Link key={x} href={href({ [key]: x })} aria-current={x === d ? 'true' : undefined}>{new Date(x + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</Link>)}
                    </nav>
                  </figcaption>
                </figure>
              )
            })}
          </div>
        ) : <p className="muted small">No {p} photos yet.</p>}
      </section>
      <section className="card panel" aria-labelledby="all-h">
        <div className="panelbar"><h2 id="all-h">All photos</h2><span className="small muted">{dates.length} day{dates.length === 1 ? '' : 's'}</span></div>
        <ul className="photodays">
          {dates.map((d) => (
            <li key={d}>
              <span className="pdate">{long(d)}</span>
              <span className="pthumbs">{POSES.map((x) => {
                const ph = rows.find((r) => r.local_date === d && r.pose === x.k)
                return ph
                  ? <a key={x.k} href={photoSrc(ws, ph.id, 'full')} target="_blank" rel="noopener" className="pthumb" aria-label={`${x.label}, ${long(d)}, open full size`}><img src={photoSrc(ws, ph.id)} alt="" loading="lazy" /></a>
                  : <span key={x.k} className="pthumb none" aria-hidden="true" />
              })}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
