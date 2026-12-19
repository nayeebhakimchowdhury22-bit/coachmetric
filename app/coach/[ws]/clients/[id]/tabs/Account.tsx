import { EraseClient } from '@/components/PrivacyRequests'
import { ArchiveButton } from '../ClientControls'
import type { Ctx } from './ctx'

export function AccountTab({ ws, id, client }: Ctx) {
  return (
    <div className="tabgrid one">
      <section className="card panel">
        <div className="panelbar"><h2>Account</h2></div>
        <div className="panelbody"><ArchiveButton ws={ws} clientId={id} archived={!!client.archived_at} /></div>
      </section>
      <section className="card panel">
        <div className="panelbar"><h2>Their data</h2></div>
        <div className="panelbody">
          <p><a className="btn small secondary" href={`/coach/${ws}/clients/${id}/export`} download>Download their data</a></p>
          {client.archived_at ? <EraseClient ws={ws} clientId={id} name={client.display_name} /> : <p className="small muted">To erase a client’s data, archive them first.</p>}
        </div>
      </section>
    </div>
  )
}
