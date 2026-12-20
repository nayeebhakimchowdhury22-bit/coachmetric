// The sync engine. Runs inside short serverless invocations: an OAuth callback (first import), a webhook
// (one record), a client's "Sync now", and the scheduled job (queued webhooks, then connections that are due).
// Nothing runs indefinitely: every entry point has a time budget, and unfinished work stays queued in the
// database (webhook events with backoff, connections with next_sync_at) for the next invocation.
//
// It talks to the database only through the job functions (job token), and to providers only through the
// adapter interface. Tokens are decrypted in memory for the call and re-encrypted when they change.
import { isMetric, type MetricKey, type ProviderKey } from './catalogue.ts'
import { keyIdOf, open, seal, type Keyring } from './crypto.ts'
import { ADAPTERS, providerConfig } from './providers/index.ts'
import { ProviderError, type Http, type ObsRow, type OAuthProvider, type ProviderConfig, type Tokens } from './providers/types.ts'

type RpcResult = { data: unknown; error: { message: string } | null }
export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<RpcResult>
export type Deps = { rpc: Rpc; token: string; ring: Keyring; env: Record<string, string | undefined>; http: Http; now?: () => Date }

export type Conn = {
  id: string; workspace_id: string; client_id: string; provider: ProviderKey; status: string; provider_user_id: string | null
  device_name: string | null; time_zone: string; is_demo: boolean; last_success_at: string | null; backfilled_at: string | null
  failure_count: number; access_enc: string | null; refresh_enc: string | null; expires_at: string | null; key_id: string | null
  lease_until: string | null; metrics: string[]
}
export type SyncTrigger = 'initial' | 'scheduled' | 'manual' | 'webhook'
export type SyncResult = { outcome: 'ok' | 'failed' | 'skipped'; fetched: number; written: number; unchanged: number; deleted: number; error: string | null }

const BACKFILL_DAYS = 30 // the initial import: up to 30 days where the provider allows
const OVERLAP_DAYS = 3 // incremental syncs look back a little, so late scores and corrections are picked up

async function call<T>(d: Deps, fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await d.rpc(fn, { token: d.token, ...args })
  if (r.error) throw new Error(`${fn}: ${r.error.message.slice(0, 60)}`)
  return r.data as T
}

export async function loadConnection(d: Deps, id: string): Promise<Conn | null> {
  const rows = await call<Conn[]>(d, 'job_wearable_connection', { connection: id })
  return rows?.[0] ?? null
}

function adapterFor(d: Deps, p: ProviderKey): { a: OAuthProvider; cfg: ProviderConfig } {
  const a = ADAPTERS[p]
  const cfg = providerConfig(p, d.env)
  if (!a || !cfg) throw new ProviderError('forbidden')
  return { a, cfg }
}

export async function saveTokens(d: Deps, connection: string, t: Tokens, extra: { userId?: string; device?: string | null } = {}) {
  await call(d, 'job_wearable_save_credentials', {
    connection, p_access: seal(d.ring, t.access, connection), p_refresh: t.refresh ? seal(d.ring, t.refresh, connection) : null,
    p_expires: t.expiresAt, p_key: d.ring.current, p_scopes: t.scopes, p_provider_user: extra.userId ?? null, p_device: extra.device ?? null,
  })
}

// A usable access token: refreshed first when it expires within two minutes (or when forced after a 401).
// A short database lease stops two invocations refreshing at once (providers rotate refresh tokens).
export async function accessToken(d: Deps, c: Conn, force = false): Promise<string> {
  if (!c.access_enc) throw new ProviderError('unauthorised')
  const access = open(d.ring, c.access_enc, c.id)
  if (access === null) throw new ProviderError('unauthorised')
  const now = (d.now ?? (() => new Date()))().getTime()
  const expiring = c.expires_at ? new Date(c.expires_at).getTime() - now < 120_000 : false
  const staleKey = !!c.key_id && keyIdOf(c.access_enc) !== d.ring.current
  if (!force && !expiring && !staleKey) return access
  if (!c.refresh_enc) { if (force || expiring) throw new ProviderError('unauthorised'); return access }
  const refresh = open(d.ring, c.refresh_enc, c.id)
  if (refresh === null) throw new ProviderError('unauthorised')
  const leased = await call<boolean>(d, 'job_wearable_lease', { connection: c.id, seconds: 60 })
  if (!leased) {
    // Someone else is refreshing right now: use theirs if it has landed, otherwise try again later.
    const fresh = await loadConnection(d, c.id)
    if (fresh?.access_enc && fresh.access_enc !== c.access_enc) { const a = open(d.ring, fresh.access_enc, c.id); if (a) return a }
    throw new ProviderError('rate_limited')
  }
  const { a, cfg } = adapterFor(d, c.provider)
  try {
    const t = await a.refresh(cfg, d.http, refresh)
    await saveTokens(d, c.id, { ...t, refresh: t.refresh ?? refresh })
    return t.access
  } catch (e) {
    await call(d, 'job_wearable_lease', { connection: c.id, seconds: 0 })
    if (e instanceof ProviderError && (e.code === 'invalid_grant' || e.code === 'unauthorised')) throw new ProviderError('invalid_grant', e.status)
    throw e
  }
}

// Status a failure leaves the connection in.
export function statusAfter(e: unknown): { status: string; code: string } {
  if (e instanceof ProviderError) {
    if (e.code === 'invalid_grant' || e.code === 'unauthorised') return { status: 'reconnect_required', code: e.code }
    if (e.code === 'forbidden') return { status: 'permission_required', code: 'forbidden' }
    return { status: 'sync_failed', code: e.status ? `http_${e.status}` : e.code }
  }
  return { status: 'sync_failed', code: 'internal' }
}

export async function writeRows(d: Deps, connection: string, rows: ObsRow[]) {
  let written = 0, unchanged = 0
  for (let i = 0; i < rows.length; i += 500) {
    const r = await call<{ written: number; unchanged: number }[]>(d, 'job_wearable_upsert', { connection, rows: rows.slice(i, i + 500) })
    written += r?.[0]?.written ?? 0; unchanged += r?.[0]?.unchanged ?? 0
  }
  return { written, unchanged }
}

const metricSet = (c: Conn) => new Set(c.metrics.filter(isMetric) as MetricKey[])

// One connection: pull the window, write it, record the run and the connection's state.
export async function syncConnection(d: Deps, id: string, trigger: SyncTrigger): Promise<SyncResult> {
  const res: SyncResult = { outcome: 'skipped', fetched: 0, written: 0, unchanged: 0, deleted: 0, error: null }
  const c = await loadConnection(d, id)
  if (!c || c.is_demo || !['active', 'sync_failed', 'syncing'].includes(c.status) || !ADAPTERS[c.provider]) return res
  const metrics = metricSet(c)
  const run = await call<number>(d, 'job_wearable_begin_run', { connection: id, p_trigger: c.backfilled_at ? trigger : 'initial' })
  const now = (d.now ?? (() => new Date()))()
  const from = !c.backfilled_at || !c.last_success_at
    ? new Date(now.getTime() - BACKFILL_DAYS * 86400_000)
    : new Date(Math.max(new Date(c.last_success_at).getTime() - OVERLAP_DAYS * 86400_000, now.getTime() - BACKFILL_DAYS * 86400_000))
  try {
    const { a, cfg } = adapterFor(d, c.provider)
    let access = await accessToken(d, c)
    let got: { rows: ObsRow[]; fetched: number }
    try {
      got = metrics.size ? await a.fetchWindow(cfg, d.http, access, { from, to: now, timeZone: c.time_zone }, metrics) : { rows: [], fetched: 0 }
    } catch (e) {
      if (!(e instanceof ProviderError && e.code === 'unauthorised')) throw e
      access = await accessToken(d, c, true) // the token was revoked or rotated early: one refresh, one retry
      got = await a.fetchWindow(cfg, d.http, access, { from, to: now, timeZone: c.time_zone }, metrics)
    }
    const w = await writeRows(d, id, got.rows)
    Object.assign(res, { outcome: 'ok', fetched: got.fetched, written: w.written, unchanged: w.unchanged })
    await call(d, 'job_wearable_set_status', { connection: id, p_status: 'active', p_error: null, ok: true, backfilled: true })
  } catch (e) {
    const s = statusAfter(e)
    Object.assign(res, { outcome: 'failed', error: s.code })
    await call(d, 'job_wearable_set_status', { connection: id, p_status: s.status, p_error: s.code, ok: false, backfilled: false })
    await call(d, 'job_wearable_log_error', { connection: id, p_provider: c.provider, p_stage: 'sync', p_code: s.code, p_http: e instanceof ProviderError ? e.status : null })
  }
  await call(d, 'job_wearable_finish_run', { run, p_outcome: res.outcome === 'ok' ? 'ok' : 'failed', p_fetched: res.fetched, p_written: res.written,
    p_unchanged: res.unchanged, p_deleted: 0, p_error: res.error })
  return res
}

// The OAuth callback, after the state has been checked: swap the code, find out who it is, store the
// encrypted tokens, then run the first import within the time left.
export async function completeConnection(d: Deps, o: { connection: string; provider: ProviderKey; code: string; verifier?: string }): Promise<SyncResult> {
  const { a, cfg } = adapterFor(d, o.provider)
  const t = await a.exchange(cfg, d.http, { code: o.code, verifier: o.verifier })
  const who = await a.identity(cfg, d.http, t.access)
  await saveTokens(d, o.connection, t, { userId: who.userId, device: who.device })
  return syncConnection(d, o.connection, 'initial')
}

// Best effort: tell the provider to end access before the tokens are destroyed.
export async function revokeAtProvider(d: Deps, id: string): Promise<boolean> {
  const c = await loadConnection(d, id)
  if (!c || c.is_demo || !c.access_enc || !ADAPTERS[c.provider]) return false
  try {
    const { a, cfg } = adapterFor(d, c.provider)
    await a.revoke(cfg, d.http, await accessToken(d, c))
    return true
  } catch {
    return false
  }
}

type Claimed = { id: number; provider: ProviderKey; provider_user_id: string | null; event_type: string; object_id: string | null; attempts: number }

// Queued webhook notifications: for each, every live connection of that provider account is updated.
export async function processWebhooks(d: Deps, deadline: number, max = 50) {
  const s = { claimed: 0, done: 0, retried: 0, ignored: 0 }
  const events = await call<Claimed[]>(d, 'job_wearable_webhook_claim', { max_rows: max })
  for (const e of events ?? []) {
    s.claimed++
    if (Date.now() > deadline) { await call(d, 'job_wearable_webhook_done', { event: e.id, p_status: 'retry', p_error: 'deadline' }); s.retried++; continue }
    const a = ADAPTERS[e.provider]
    const conns = e.provider_user_id ? await call<string[]>(d, 'job_wearable_connections_for', { p_provider: e.provider, p_user: e.provider_user_id }) : []
    if (!a?.handleEvent || !conns?.length) { await call(d, 'job_wearable_webhook_done', { event: e.id, p_status: 'ignored', p_error: null }); s.ignored++; continue }
    try {
      for (const id of conns) {
        const c = await loadConnection(d, typeof id === 'string' ? id : (id as unknown as { job_wearable_connections_for: string }).job_wearable_connections_for)
        if (!c || !['active', 'sync_failed', 'syncing'].includes(c.status)) continue
        const { cfg } = adapterFor(d, c.provider)
        const run = await call<number>(d, 'job_wearable_begin_run', { connection: c.id, p_trigger: 'webhook' })
        try {
          let access = await accessToken(d, c)
          const ev = { type: e.event_type, objectId: e.object_id, providerUserId: e.provider_user_id }
          let r
          try { r = await a.handleEvent(cfg, d.http, access, ev, c.time_zone, metricSet(c)) }
          catch (err) {
            if (!(err instanceof ProviderError && err.code === 'unauthorised')) throw err
            access = await accessToken(d, c, true); r = await a.handleEvent(cfg, d.http, access, ev, c.time_zone, metricSet(c))
          }
          const w = await writeRows(d, c.id, r.rows)
          const del = r.deleted.length ? await call<number>(d, 'job_wearable_delete_record', { connection: c.id, record_ids: r.deleted }) : 0
          await call(d, 'job_wearable_set_status', { connection: c.id, p_status: 'active', p_error: null, ok: true, backfilled: false })
          await call(d, 'job_wearable_finish_run', { run, p_outcome: 'ok', p_fetched: r.rows.length ? 1 : 0, p_written: w.written, p_unchanged: w.unchanged, p_deleted: del ?? 0, p_error: null })
        } catch (err) {
          const st = statusAfter(err)
          await call(d, 'job_wearable_finish_run', { run, p_outcome: 'failed', p_fetched: 0, p_written: 0, p_unchanged: 0, p_deleted: 0, p_error: st.code })
          await call(d, 'job_wearable_set_status', { connection: c.id, p_status: st.status, p_error: st.code, ok: false, backfilled: false })
          throw err
        }
      }
      await call(d, 'job_wearable_webhook_done', { event: e.id, p_status: 'done', p_error: null }); s.done++
    } catch (err) {
      await call(d, 'job_wearable_webhook_done', { event: e.id, p_status: 'retry', p_error: statusAfter(err).code }); s.retried++
    }
  }
  return s
}

// The scheduled job: queued notifications first (they are specific), then connections that are due.
export async function runWearableJob(d: Deps, budgetMs = 45_000) {
  const deadline = Date.now() + budgetMs
  const webhooks = await processWebhooks(d, deadline)
  const due = await call<{ connection: string; provider: ProviderKey }[]>(d, 'job_wearable_due', { max_rows: 100 })
  const syncs = { due: due?.length ?? 0, ok: 0, failed: 0, left: 0 }
  for (const x of due ?? []) {
    if (Date.now() > deadline - 8000) { syncs.left++; continue }
    const r = await syncConnection(d, x.connection, 'scheduled')
    if (r.outcome === 'ok') syncs.ok++; else if (r.outcome === 'failed') syncs.failed++
  }
  return { webhooks, syncs }
}
