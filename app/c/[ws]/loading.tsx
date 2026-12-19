// Shown the moment a client taps a tab, while the page loads: the shape of a phone page, not a spinner.
// Next prefetches this shell for every tab link, so the tap answers straight away even on a slow connection.
export default function Loading() {
  return (
    <div className="skpage cskel" aria-busy="true" aria-label="Loading">
      <span className="sk" style={{ width: 160, height: 24 }} />
      <span className="sk" style={{ height: 120, borderRadius: 16 }} />
      <div style={{ display: 'grid', gap: 8 }}>{[0, 1, 2, 3].map((i) => <span key={i} className="sk" style={{ height: 56, borderRadius: 12 }} />)}</div>
    </div>
  )
}
