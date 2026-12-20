'use server'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient, currentUserId } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { isoDate, uuid } from '@/lib/app/context'
import { env } from '@/lib/env'
import { PROVIDER, isMetric, isProvider, type MetricKey } from '@/lib/wearables/catalogue'
import { ADAPTERS, availability, providerConfig } from '@/lib/wearables/providers'
import { pkceChallenge, randomToken, seal, sha256 } from '@/lib/wearables/crypto'
import { revokeAtProvider, syncConnection, type SyncResult } from '@/lib/wearables/engine'
import { OAUTH_COOKIE, wearableDeps, type OAuthCookie } from '@/lib/wearables/server'

type R = { ok: true } | { ok: false; error: string }
// Version of the wording on the connection and sharing screens, recorded with every consent entry.
const NOTICE = 'wear-2026-12'
const pref = z.object({ metric: z.string().refine(isMetric), import: z.boolean().optional(), share: z.boolean().optional(), preferred: z.string().nullable().optional() })
const prefsSchema = z.array(pref).max(40)

async function myClient(ws: string) {
  const supabase = await userClient()
  const { data } = await supabase.from('client_profiles').select('id, archived_at').eq('workspace_id', ws).maybeSingle()
  const { data: mine } = await supabase.rpc('my_memberships')
  const isClient = ((mine ?? []) as { workspace_id: string; role: string }[]).some((m) => m.workspace_id === ws && m.role === 'client')
  return { supabase, client: isClient ? data : null }
}

// Wizard step 3: send the client to the provider to sign in. Nothing is imported yet: the choices come in
// steps 4 and 5, after sign-in, and only chosen measurements are ever stored. The scopes asked for are the
// ones CoachMetric can use from this provider (never location or medical records).
export async function startConnection(ws: string, provider: string): Promise<R> {
  if (!uuid.safeParse(ws).success || !isProvider(provider)) return { ok: false, error: friendlyError('provider_invalid') }
  const e = env()
  if (availability(provider, process.env) !== 'available') return { ok: false, error: `${PROVIDER[provider].label} can’t be connected yet.` }
  const a = ADAPTERS[provider]!, cfg = providerConfig(provider, process.env)!
  const deps = wearableDeps()
  const uid = await currentUserId()
  if (!deps || !uid) return { ok: false, error: 'Device connections are not set up yet.' }
  const state = randomToken(a.stateLength)
  const verifier = a.pkce ? randomToken(64) : undefined
  const { supabase } = await myClient(ws)
  const { data, error } = await supabase.rpc('wearable_begin', { ws, p_provider: provider, prefs: [], state_digest: `\\x${sha256(state).toString('hex')}`, notice_version: NOTICE })
  if (error) return { ok: false, error: friendlyError(error.message) }
  const c: OAuthCookie = { s: state, v: verifier, c: String(data), ws, p: provider, u: uid, exp: Date.now() + 10 * 60_000 }
  ;(await cookies()).set(OAUTH_COOKIE, seal(deps.ring, JSON.stringify(c), 'oauth'), {
    httpOnly: true, secure: e.APP_ENV !== 'local', sameSite: 'lax', path: '/api/wearables', maxAge: 600,
  })
  redirect(a.authorizeUrl(cfg, { state, scopes: a.scopesFor(PROVIDER[provider].metrics), challenge: verifier ? pkceChallenge(verifier) : undefined }))
}

// Wizard steps 4 and 5: what to import, then which of those the coach can see. Unchosen ones are switched off.
export async function saveConnectionChoices(ws: string, provider: string, metrics: string[], shared: string[] | null): Promise<R> {
  if (!uuid.safeParse(ws).success || !isProvider(provider)) return { ok: false, error: friendlyError('provider_invalid') }
  const supported = PROVIDER[provider].metrics
  const chosen = new Set(metrics.filter((m): m is MetricKey => isMetric(m) && supported.includes(m)))
  if (!chosen.size) return { ok: false, error: 'Choose at least one measurement to import.' }
  const share = shared === null ? null : new Set(shared.filter((m) => chosen.has(m as MetricKey)))
  const prefs = supported.map((m) => ({ metric: m, import: chosen.has(m), ...(share ? { share: share.has(m) } : {}) }))
  return saveWearablePrefs(ws, prefs)
}

// Step 6, and the client's "Sync now". The connection must be theirs; a manual sync at most every 2 minutes.
export async function syncNow(ws: string, connection: string): Promise<{ ok: true; result: SyncResult } | { ok: false; error: string }> {
  if (!uuid.safeParse(ws).success || !uuid.safeParse(connection).success) return { ok: false, error: 'Not found.' }
  const { supabase, client } = await myClient(ws)
  if (!client) return { ok: false, error: 'Not found.' }
  const { data: c } = await supabase.from('wearable_connections').select('id, status, last_attempt_at, is_demo, backfilled_at')
    .eq('id', connection).eq('client_id', client.id).maybeSingle()
  if (!c) return { ok: false, error: 'Not found.' }
  if (c.is_demo) return { ok: false, error: 'This is a demonstration connection with invented data. It never syncs.' }
  if (c.backfilled_at && c.last_attempt_at && Date.now() - new Date(c.last_attempt_at).getTime() < 120_000) return { ok: false, error: 'Synced a moment ago. Try again in a couple of minutes.' }
  const deps = wearableDeps()
  if (!deps) return { ok: false, error: 'Device connections are not set up yet.' }
  const result = await syncConnection(deps, connection, c.backfilled_at ? 'manual' : 'initial')
  revalidatePath(`/c/${ws}`, 'layout')
  if (result.outcome === 'failed') return { ok: false, error: syncError(result.error) }
  return { ok: true, result }
}
function syncError(code: string | null) {
  if (code === 'invalid_grant' || code === 'unauthorised') return 'The provider ended access. Reconnect to carry on.'
  if (code === 'forbidden') return 'The provider did not give permission for this data. Reconnect and allow it.'
  if (code === 'rate_limited' || code === 'http_429') return 'The provider is busy. CoachMetric will try again shortly.'
  return 'Sync didn’t finish. CoachMetric will try again automatically.'
}

export async function saveWearablePrefs(ws: string, prefs: unknown): Promise<R> {
  const p = prefsSchema.safeParse(prefs)
  if (!uuid.safeParse(ws).success || !p.success) return { ok: false, error: friendlyError('prefs_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('save_wearable_prefs', { ws, prefs: p.data, notice_version: NOTICE })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${ws}`, 'layout')
  return { ok: true }
}

export async function disconnectDevice(ws: string, connection: string, deleteData: boolean): Promise<R> {
  if (!uuid.safeParse(ws).success || !uuid.safeParse(connection).success) return { ok: false, error: 'Not found.' }
  const { supabase, client } = await myClient(ws)
  if (!client) return { ok: false, error: 'Not found.' }
  const { data: c } = await supabase.from('wearable_connections').select('id').eq('id', connection).eq('client_id', client.id).maybeSingle()
  if (!c) return { ok: false, error: 'Not found.' }
  // Ask the provider to end access first (best effort); the tokens are destroyed either way.
  const deps = wearableDeps()
  if (deps) await revokeAtProvider(deps, connection)
  const { error } = await supabase.rpc('wearable_disconnect', { ws, connection, delete_data: deleteData, notice_version: NOTICE })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${ws}`, 'layout')
  return { ok: true }
}

export async function deleteWearableData(ws: string, provider: string | null): Promise<R> {
  if (!uuid.safeParse(ws).success || (provider !== null && !isProvider(provider))) return { ok: false, error: 'Not found.' }
  const supabase = await userClient()
  const { error } = await supabase.rpc('delete_my_wearable_data', { ws, p_provider: provider, notice_version: NOTICE })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${ws}`, 'layout')
  return { ok: true }
}

// The client reviewed imported values on the daily check-in and confirmed them.
export async function confirmImported(ws: string, date: string, items: { observation: string; replace?: boolean }[]):
  Promise<{ ok: true; outcomes: Record<string, string> } | { ok: false; error: string }> {
  const p = z.object({ ws: uuid, date: isoDate, items: z.array(z.object({ observation: uuid, replace: z.boolean().optional() })).min(1).max(10) }).safeParse({ ws, date, items })
  if (!p.success) return { ok: false, error: 'Nothing to confirm.' }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('confirm_wearable_values', { ws, on_date: date, items: p.data.items })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${ws}`, 'layout')
  return { ok: true, outcomes: Object.fromEntries(((data ?? []) as { metric: string; outcome: string }[]).map((r) => [r.metric, r.outcome])) }
}

// Coach: alert rules and what was done with an alert.
export async function saveAlertRule(ws: string, rule: string, enabled: boolean, threshold: number, days: number): Promise<R> {
  const p = z.object({ ws: uuid, threshold: z.number().positive().max(1000), days: z.number().int().min(1).max(60) }).safeParse({ ws, threshold, days })
  if (!p.success) return { ok: false, error: 'Enter a number in range.' }
  const supabase = await userClient()
  const { error } = await supabase.rpc('save_wearable_alert_rule', { ws, p_rule: rule, p_enabled: enabled, p_threshold: threshold, p_days: days })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${ws}/wearables`)
  return { ok: true }
}
export async function setAlertState(ws: string, client: string, fingerprint: string, rule: string, action: 'reviewed' | 'snooze' | 'reopen', until: string | null): Promise<R> {
  const p = z.object({ ws: uuid, client: uuid, fp: z.string().min(1).max(120), until: isoDate.nullable() }).safeParse({ ws, client, fp: fingerprint, until })
  if (!p.success) return { ok: false, error: 'Not found.' }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_wearable_alert_state', { ws, client, p_fingerprint: fingerprint, p_rule: rule, action, until })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${ws}/wearables`)
  return { ok: true }
}

