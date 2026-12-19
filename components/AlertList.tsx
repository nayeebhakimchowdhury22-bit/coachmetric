import { openAlert, markAllAlertsRead } from '@/app/actions/alerts'
import { alertText, KINDS, splitAlerts, type AlertRow, type Role } from '@/lib/app/alerts'
import { Icon } from './Icon'

export type AlertItem = AlertRow & { name: string | null; week?: string; title?: string }

const when = (iso: string, tz: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz })

// Shared by the coach and client Alerts pages. Each row is a small form so opening works without JavaScript.
export function AlertList({ ws, role, rows, tz, more }: { ws: string; role: Role; rows: AlertItem[]; tz: string; more: boolean }) {
  const { unread, earlier } = splitAlerts(rows)
  const item = (a: AlertItem) => (
    <li key={a.id} className={`alert${a.read_at ? '' : ' unread'}`}>
      <span className="alerticon" aria-hidden="true"><Icon name={KINDS[a.kind]?.icon ?? 'bell'} size={18} /></span>
      <span className="alerttext">
        <span>{a.read_at ? null : <span className="sr">Unread: </span>}{alertText(a.kind, a.name, a.week, a.title)}</span>
        <time className="small muted" dateTime={a.created_at}>{when(a.created_at, tz)}</time>
      </span>
      <form action={openAlert.bind(null, ws, a.id)}><button className="btn small secondary" type="submit" aria-label={`Open: ${alertText(a.kind, a.name, a.week, a.title)}`}>Open</button></form>
    </li>
  )
  if (!rows.length) {
    return (
      <div className="empty card">
        <p><strong>No alerts yet.</strong></p>
        {role === 'coach'
          ? <p>You&apos;ll see one here when a client sends a check-in, asks to skip a week, makes a data request, accepts an invitation or finishes their starting questions. Alerts don&apos;t replace the Check-ins page: a check-in stays there until you send feedback.</p>
          : <p>You&apos;ll see one here when your coach sends feedback on a check-in, gives you a programme or posts on the board.</p>}
      </div>
    )
  }
  return (
    <>
      <div className="spread">
        <h2>New {unread.length ? <span className="pill">{unread.length}{more ? '+' : ''}</span> : null}</h2>
        {unread.length ? <form action={markAllAlertsRead.bind(null, ws)}><button className="link" type="submit">Mark all as read</button></form> : null}
      </div>
      {unread.length ? <ul className="alerts">{unread.map(item)}</ul> : <p className="muted">You&apos;re up to date.</p>}
      {more ? <p className="small muted">Showing the oldest 100 unread alerts. Open or mark them read to see newer ones.</p> : null}
      {role === 'coach' ? <p className="small muted">Reading an alert doesn&apos;t answer a check-in: it stays on the Check-ins page until you send feedback.</p> : null}
      {earlier.length ? (
        <>
          <h2>Earlier</h2>
          <ul className="alerts">{earlier.map(item)}</ul>
        </>
      ) : null}
    </>
  )
}
