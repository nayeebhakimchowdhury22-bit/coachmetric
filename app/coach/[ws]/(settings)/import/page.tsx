import Link from 'next/link'
import { loadCoach, uuid } from '@/lib/app/context'
import { ROW_OUTCOME } from '@/lib/app/import-labels'
import { UploadForm, ConfirmImport, UndoImport } from './ImportControls'

export const dynamic = 'force-dynamic'

const when = (d: string, tz: string) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz })

export default async function ImportPage({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ job?: string }> }) {
  const { ws } = await params
  const { job } = await searchParams
  const { supabase, workspace } = await loadCoach(ws)
  const tz = workspace.time_zone
  const { data: on } = await supabase.rpc('imports_on')
  if (on !== true) {
    return (
      <>
        <h2 className="sechead">Import a client list</h2>
        <p className="card notice">Importing is switched off during the pilot. Invite clients one at a time from the Invite page.</p>
        <p><Link href={`/coach/${ws}/invite`}>← Invite</Link></p>
      </>
    )
  }
  if (job && uuid.safeParse(job).success) {
    const [{ data: j }, { data: rows }] = await Promise.all([
      supabase.from('import_jobs').select('id, status, input_rows, valid_rows, expires_at').eq('workspace_id', ws).eq('id', job).maybeSingle(),
      supabase.from('import_rows').select('row_no, display_name, email, outcome').eq('job_id', job).order('row_no'),
    ])
    if (j && j.status === 'staged') {
      const rejected = j.input_rows - j.valid_rows
      return (
        <>
          <h2 className="sechead">Check before importing</h2>
          <p>{j.input_rows} rows in the file: <strong>{j.valid_rows} will be added</strong>{rejected ? `, ${rejected} can't be` : ''}.
            People are added to your planned list on the Invite page. Nobody is emailed until you invite them.</p>
          <ConfirmImport ws={ws} job={j.id} count={j.valid_rows} />
          <table>
            <thead><tr><th>Row</th><th>Name</th><th>Email</th><th>Result</th></tr></thead>
            <tbody>
              {(rows ?? []).map((r) => (
                <tr key={r.row_no}><td>{r.row_no + 1}</td><td>{r.display_name}</td><td className="wrap">{r.email}</td>
                  <td>{r.outcome === 'ok' ? <strong>{ROW_OUTCOME.ok}</strong> : ROW_OUTCOME[r.outcome]}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">Row numbers count the headings as row 1 and skip blank lines. This preview expires {when(j.expires_at, tz)}.</p>
        </>
      )
    }
  }
  const { data: past } = await supabase.from('import_jobs').select('id, status, input_rows, accepted_rows, removed_on_undo, created_at')
    .eq('workspace_id', ws).in('status', ['committed', 'reversed']).order('created_at', { ascending: false }).limit(10)
  return (
    <>
      <h2 className="sechead">Import a client list</h2>
      <p>Bring your existing clients across from a spreadsheet. Only names and email addresses are imported, never measurements or notes.</p>
      <p><a className="btn small secondary" href={`/coach/${ws}/import/template`} download>Download a template</a></p>
      <UploadForm ws={ws} />
      {past?.length ? (
        <>
          <h2>Past imports</h2>
          <ul className="list">
            {past.map((p) => (
              <li key={p.id}>
                <span>{when(p.created_at, tz)}: {p.accepted_rows} of {p.input_rows} added
                  {p.status === 'reversed' ? <span className="small muted"> (undone, {p.removed_on_undo} removed)</span> : null}</span>
                {p.status === 'committed' ? <UndoImport ws={ws} job={p.id} /> : null}
              </li>
            ))}
          </ul>
          <p className="small muted">Undo removes people from that import who are still on your planned list. Anyone you have already invited stays invited.</p>
        </>
      ) : null}
    </>
  )
}
