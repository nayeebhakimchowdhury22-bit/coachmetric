import Link from 'next/link'
import { Icon, type IconName } from '../Icon'

// One thing to do, as a full-width tappable row: icon, a bold first line, a quieter second line, chevron.
export function TaskRow({ href, icon, title, sub, tone, className }: { href: string; icon: IconName; title: string; sub?: string; tone?: 'em' | 'warn'; className?: string }) {
  return (
    <Link href={href} className={['taskrow', tone ? `t-${tone}` : '', className ?? ''].filter(Boolean).join(' ')}>
      <span className="taskicon" aria-hidden="true"><Icon name={icon} size={18} /></span>
      <span className="tasktext"><strong>{title}</strong>{sub ? <> <span className="muted">{sub}</span></> : null}</span>
      <span className="taskgo" aria-hidden="true"><Icon name="chevron" size={16} /></span>
    </Link>
  )
}
