// Shown while a coach page loads: the shape of a page (title, figures, rows), not a spinner.
export default function Loading() {
  return (
    <div className="skpage" aria-busy="true" aria-label="Loading">
      <span className="sk" style={{ width: 180, height: 22 }} />
      <div className="skrow">{[0, 1, 2, 3].map((i) => <span key={i} className="sk" style={{ flex: 1, height: 74 }} />)}</div>
      <span className="sk" style={{ height: 34, width: '60%' }} />
      <div style={{ display: 'grid', gap: 8 }}>{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="sk" style={{ height: 44 }} />)}</div>
    </div>
  )
}
