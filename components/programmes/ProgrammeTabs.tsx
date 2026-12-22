import Link from 'next/link'

// The two halves of Programmes: the coach's own, and the ready-made templates.
export function ProgrammeTabs({ ws, on, own, templates }: { ws: string; on: 'own' | 'templates'; own?: number; templates: number }) {
  return (
    <nav className="pg-tabs" aria-label="Programmes section">
      <Link href={`/coach/${ws}/programmes`} aria-current={on === 'own' ? 'page' : undefined}>Your programmes{own === undefined ? null : <span className="pg-n">{own}</span>}</Link>
      <Link href={`/coach/${ws}/programmes/templates`} aria-current={on === 'templates' ? 'page' : undefined}>Templates<span className="pg-n">{templates}</span></Link>
    </nav>
  )
}
