'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { Icon, type IconName } from '../Icon'
import { useAnchored } from './popover'
import { markAllAlertsRead, openAlert, panelAlerts, type PanelAlert } from '@/app/actions/alerts'
import { toast } from '@/lib/toast'

const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  if (m < 1) return 'Just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  if (d < 7) return `${d} d ago`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
const count = (n: number) => (n > 99 ? '99+' : String(n))

// Notification centre: the bell in the top bar opens the latest alerts. Opening one marks it read and
// goes to the record (a form, so it also works before scripts load). The full list stays on Alerts.
export function NotificationBell({ ws, unread, href }: { ws: string; unread: number; href: string }) {
  const [items, setItems] = useState<PanelAlert[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [n, setN] = useState(unread)
  const [busy, start] = useTransition()
  const router = useRouter()
  useEffect(() => setN(unread), [unread])
  useAnchored('cm-notes', {
    onOpen: () => { setFailed(false); panelAlerts(ws).then((r) => (r.ok ? setItems(r.items) : setFailed(true))).catch(() => setFailed(true)) },
  })
  const readAll = () => start(async () => {
    await markAllAlertsRead(ws)
    setN(0); setItems((xs) => xs?.map((x) => ({ ...x, read: true })) ?? xs)
    toast('All alerts marked as read')
    router.refresh()
  })
  return (
    <>
      <button type="button" className="iconbtn" popoverTarget="cm-notes" aria-expanded="false" aria-label={n ? `Notifications, ${count(n)} new` : 'Notifications'}>
        <Icon name="bell" size={18} />{n ? <span className="badge" aria-hidden="true">{count(n)}</span> : null}
      </button>
      <div id="cm-notes" popover="auto" className="pop notepop sheet" aria-label="Notifications">
        <div className="sheetgrab" aria-hidden="true" />
        <div className="pophead">
          <strong>Notifications</strong>
          {n ? <button type="button" className="link" onClick={readAll} disabled={busy}>{busy ? 'Marking…' : 'Mark all read'}</button> : null}
        </div>
        {failed ? <p className="noteempty">Couldn&apos;t load notifications. Close and try again.</p>
          : items === null ? (
            <div className="noteskel" aria-label="Loading">{[0, 1, 2].map((i) => <div className="skrow" key={i}><span className="sk" style={{ width: 28, height: 28 }} /><span className="sk" style={{ height: 12, flex: 1 }} /></div>)}</div>
          ) : items.length === 0 ? <p className="noteempty">Nothing yet. You&apos;ll see check-ins, skip requests and new clients here.</p>
          : (
            <ul className="notelist">
              {items.map((a) => (
                <li key={a.id}>
                  <form action={openAlert.bind(null, ws, a.id)}>
                    <button type="submit" className={a.read ? 'noteitem read' : 'noteitem'}>
                      <span className="ni" aria-hidden="true"><Icon name={a.icon as IconName} size={15} /></span>
                      <span>{a.read ? null : <span className="sr">Unread: </span>}{a.text}<time dateTime={a.at}>{ago(a.at)}</time></span>
                      <span className="dot" aria-hidden="true" />
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        <div className="notefoot"><Link href={href}>See all alerts and settings</Link></div>
      </div>
    </>
  )
}
