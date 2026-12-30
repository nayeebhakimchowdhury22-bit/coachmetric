// A session as one fine line: a tick for every set, grouped by exercise, filled only for sets really logged.
export function SetLine({ sets, done, current }: { sets: number[]; done: number[]; current?: number }) {
  const did = new Set(done)
  let n = 0
  return (
    <div className="sline" aria-hidden="true">
      {sets.map((k, e) => (
        <span key={e} style={{ flexGrow: k }}>{Array.from({ length: k }, () => { const i = n++; return <i key={i} className={did.has(i) ? 'did' : i === current ? 'on' : undefined} /> })}</span>
      ))}
    </div>
  )
}
