'use client'
export function PrintButton() {
  return <button className="btn small" type="button" onClick={() => window.print()}>Print</button>
}
