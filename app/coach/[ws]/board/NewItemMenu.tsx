import Link from 'next/link'
import { Icon } from '@/components/Icon'
import { KINDS, KIND_ORDER } from '@/lib/app/board'

// "New" with the four kinds. A plain disclosure, so it works before scripts load.
export function NewItemMenu({ ws }: { ws: string }) {
  return (
    <details className="newmenu">
      <summary className="btn"><Icon name="plus" size={16} />New<Icon name="chevronDown" size={14} /></summary>
      <ul className="newmenupop">
        {KIND_ORDER.map((k) => (
          <li key={k}>
            <Link href={`/coach/${ws}/board/new?kind=${k}`}>
              <Icon name={KINDS[k].icon} size={18} />
              <span><strong>{KINDS[k].label}</strong><span className="small muted">{KINDS[k].hint}</span></span>
            </Link>
          </li>
        ))}
      </ul>
    </details>
  )
}
