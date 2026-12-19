'use client'
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveBoardItem, setBoardStatus } from '@/app/actions/board'
import { BoardView } from '@/components/board/BoardView'
import { PollControl, RsvpControl } from '@/components/board/BoardAnswers'
import { KINDS, type BoardKind, type BoardStatus, type EditorInitial } from '@/lib/app/board'
import { toast, toastAfterNav } from '@/lib/toast'

const LABELS: Record<BoardKind, { title: string; titleHint: string; body: string; bodyHint: string; link: string }> = {
  post: { title: 'Headline', titleHint: 'For example: Gym closed on Monday', body: 'Message', bodyHint: 'What clients need to know.', link: 'Link (optional)' },
  guide: { title: 'Guide title', titleHint: 'For example: How to log a workout', body: 'Guide', bodyHint: 'Steps or advice clients can come back to.', link: 'Video link (optional)' },
  event: { title: 'Event name', titleHint: 'For example: Saturday park session', body: 'Details (optional)', bodyHint: 'What to bring, who it suits.', link: 'Online link (if it is online)' },
  poll: { title: 'Question', titleHint: 'For example: Which time suits you for a group session?', body: 'More context (optional)', bodyHint: '', link: '' },
}

// Writes or edits one item, with a live preview of what a client sees. The database checks everything again.
export function BoardEditor({ ws, initial, clients, zones }: { ws: string; initial: EditorInitial; clients: { id: string; name: string }[]; zones: string[] }) {
  const router = useRouter()
  const [f, setF] = useState(initial)
  const [find, setFind] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const L = LABELS[f.kind]
  const set = <K extends keyof EditorInitial>(k: K, v: EditorInitial[K]) => setF((x) => ({ ...x, [k]: v }))
  const chosen = new Set(f.recipients)
  const shown = useMemo(() => clients.filter((c) => c.name.toLowerCase().includes(find.trim().toLowerCase())), [clients, find])
  const published = f.status === 'published'

  const save = (publish: boolean) => start(async () => {
    setMsg(null)
    try {
      const { id, status, locked, ...input } = f
      void status; void locked
      const r = await saveBoardItem(ws, id, input, publish)
      if (!r.ok) {
        setMsg(r.error)
        if (r.id && !id) { toastAfterNav('Saved as a draft'); router.replace(`/coach/${ws}/board/${r.id}`) }
        return
      }
      const text = publish ? 'Published' : published ? 'Changes saved' : 'Draft saved'
      if (!id) { toastAfterNav(text); router.replace(`/coach/${ws}/board/${r.id}`); return }
      toast(text)
      if (publish) setF((x) => ({ ...x, status: 'published' }))
      router.refresh()
    } catch { setMsg("We couldn't save that. Try again.") }
  })

  // The preview uses the same view the client gets, with answers switched off.
  const startsIso = f.kind === 'event' && f.starts ? zonedIso(f.starts, f.tz) : null
  const endsIso = f.kind === 'event' && f.ends ? zonedIso(f.ends, f.tz) : null
  const preview = (
    <BoardView heading="h2" tz={f.tz} item={{ kind: f.kind, title: f.title, body: f.body, link_url: f.kind === 'poll' ? null : /^https:\/\//.test(f.link) ? f.link : null,
      starts_at: startsIso, ends_at: endsIso, time_zone: f.tz, place: f.place || null, pinned: f.pinned, published_at: null }}>
      {f.kind === 'event' ? <RsvpControl ws={ws} item="preview" mine={null} counts={{}} open preview /> : null}
      {f.kind === 'poll' ? <PollControl ws={ws} item="preview" options={f.options.map((o, i) => ({ id: String(i), label: o || `Option ${i + 1}` }))} mine={null} counts={{}} preview /> : null}
    </BoardView>
  )

  return (
    <div className="boardedit">
      <form className="card beditform" onSubmit={(e) => { e.preventDefault(); save(false) }} aria-label={`${KINDS[f.kind].label} editor`}>
        <div>
          <label htmlFor="b-title">{L.title}</label>
          <input id="b-title" maxLength={120} required value={f.title} onChange={(e) => set('title', e.target.value)} placeholder={L.titleHint} />
        </div>

        {f.kind === 'event' ? (
          <div className="grid2">
            <div><label htmlFor="b-starts">Starts</label><input id="b-starts" type="datetime-local" required value={f.starts} onChange={(e) => set('starts', e.target.value)} /></div>
            <div><label htmlFor="b-ends">Ends (optional)</label><input id="b-ends" type="datetime-local" min={f.starts || undefined} value={f.ends} onChange={(e) => set('ends', e.target.value)} /></div>
            <div><label htmlFor="b-tz">Time zone</label>
              <select id="b-tz" value={f.tz} onChange={(e) => set('tz', e.target.value)}>{zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}</select></div>
            <div><label htmlFor="b-place">Place</label><input id="b-place" maxLength={120} value={f.place} onChange={(e) => set('place', e.target.value)} placeholder="For example: Victoria Park, main gate" /></div>
          </div>
        ) : null}

        <div>
          <label htmlFor="b-body">{L.body}</label>
          {L.bodyHint ? <p className="small muted fieldhint" id="b-body-hint">{L.bodyHint} Plain text; line breaks are kept.</p> : null}
          <textarea id="b-body" rows={f.kind === 'guide' ? 10 : 5} maxLength={4000} value={f.body} onChange={(e) => set('body', e.target.value)} aria-describedby={L.bodyHint ? 'b-body-hint' : undefined} />
          {f.body.length > 3500 ? <p className="small muted counter">{4000 - f.body.length} characters left</p> : null}
        </div>

        {f.kind !== 'poll' ? (
          <div>
            <label htmlFor="b-link">{L.link}</label>
            <input id="b-link" type="url" inputMode="url" maxLength={500} value={f.link} onChange={(e) => set('link', e.target.value)} placeholder="https://" pattern="https://.*" />
            {f.kind === 'event' ? <p className="small muted fieldhint">An event needs a place, an online link, or both.</p> : null}
          </div>
        ) : (
          <fieldset className="bpollopts">
            <legend>Options</legend>
            {f.locked ? <p className="small muted fieldhint">Clients have voted, so the options are fixed. You can still change the question and text.</p> : null}
            {f.options.map((o, i) => (
              <div key={i} className="bpollrow">
                <label className="sr" htmlFor={`b-opt-${i}`}>Option {i + 1}</label>
                <input id={`b-opt-${i}`} maxLength={80} value={o} disabled={f.locked} placeholder={`Option ${i + 1}`}
                  onChange={(e) => set('options', f.options.map((x, j) => (j === i ? e.target.value : x)))} />
                {f.options.length > 2 && !f.locked ? <button type="button" className="iconbtn" aria-label={`Remove option ${i + 1}`} onClick={() => set('options', f.options.filter((_, j) => j !== i))}>×</button> : null}
              </div>
            ))}
            {f.options.length < 6 && !f.locked ? <button type="button" className="link" onClick={() => set('options', [...f.options, ''])}>Add an option</button> : null}
          </fieldset>
        )}

        <fieldset className="baudience">
          <legend>Who sees it</legend>
          <label className="bradio"><input type="radio" name="aud" checked={f.audience === 'everyone'} onChange={() => set('audience', 'everyone')} />
            <span><strong>Everyone</strong><span className="small muted">All active clients, including anyone who joins later</span></span></label>
          <label className="bradio"><input type="radio" name="aud" checked={f.audience === 'selected'} onChange={() => set('audience', 'selected')} />
            <span><strong>Chosen clients</strong><span className="small muted">Only the people you tick. Clients who join later don&apos;t see it.</span></span></label>
          {f.audience === 'selected' ? (
            <div className="bpeople">
              <div className="bpeoplebar">
                <label className="sr" htmlFor="b-find">Find a client</label>
                <input id="b-find" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a client" />
                <span className="small muted" aria-live="polite">{chosen.size} chosen</span>
              </div>
              {clients.length ? (
                <ul className="bpeoplelist">
                  {shown.map((c) => (
                    <li key={c.id}><label><input type="checkbox" checked={chosen.has(c.id)}
                      onChange={(e) => set('recipients', e.target.checked ? [...f.recipients, c.id] : f.recipients.filter((r) => r !== c.id))} />{c.name}</label></li>
                  ))}
                  {!shown.length ? <li className="muted small">No one matches “{find}”.</li> : null}
                </ul>
              ) : <p className="small muted">You have no active clients yet.</p>}
            </div>
          ) : null}
        </fieldset>

        <label className="bcheck"><input type="checkbox" checked={f.pinned} onChange={(e) => set('pinned', e.target.checked)} /> Pin to the top of the board</label>

        <div className="beditfoot">
          {published ? (
            <button className="btn" type="button" disabled={pending} onClick={() => save(false)}>Save changes</button>
          ) : (
            <>
              <button className="btn" type="button" disabled={pending} onClick={() => save(true)}>Publish</button>
              <button className="btn secondary" type="button" disabled={pending} onClick={() => save(false)}>Save draft</button>
            </>
          )}
          <span role="status" className="small formerr">{msg}</span>
        </div>
        {!published ? <p className="small muted">Publishing sends an alert in the app to the clients who can see it.</p> : f.audience === 'selected' ? <p className="small muted">Anyone you add gets an alert when you save.</p> : null}
      </form>
      <aside className="bpreview" aria-label="Preview">
        <p className="small muted bprevhead">How a client sees it</p>
        <div className="phonepreview">{preview}</div>
      </aside>
    </div>
  )
}

// A wall-clock time in a zone as an ISO instant, for the preview only (the database does the real conversion).
function zonedIso(local: string, tz: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local)
  if (!m) return null
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(guess)).map((p) => [p.type, p.value]))
    const seen = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute)
    return new Date(guess - (seen - guess)).toISOString()
  } catch { return null }
}

// Archive, restore or delete, from the item page header.
export function StatusButtons({ ws, id, status, everPublished }: { ws: string; id: string; status: BoardStatus; everPublished: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [sure, setSure] = useState(false)
  const run = (action: 'archive' | 'restore' | 'delete') => start(async () => {
    try {
      const r = await setBoardStatus(ws, id, action)
      if (!r.ok) return toast(r.error, 'bad')
      if (action === 'delete') { toastAfterNav('Draft deleted'); router.replace(`/coach/${ws}/board?view=drafts`); return }
      toast(action === 'archive' ? 'Archived. Clients no longer see it.' : 'Restored as a draft')
      router.refresh()
    } catch { toast("We couldn't save that. Try again.", 'bad') }
  })
  return (
    <>
      {status === 'archived' ? <button type="button" className="btn secondary" disabled={pending} onClick={() => run('restore')}>Restore as draft</button>
        : <button type="button" className="btn secondary" disabled={pending} onClick={() => run('archive')}>Archive</button>}
      {status === 'draft' && !everPublished ? (
        sure ? <button type="button" className="btn danger" disabled={pending} onClick={() => run('delete')}>Delete for good</button>
          : <button type="button" className="btn secondary" onClick={() => setSure(true)}>Delete draft</button>
      ) : null}
    </>
  )
}
