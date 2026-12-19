import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Msg } from './messages'

export const PAGE = 200
const COLS = 'id, from_coach, body, created_at'

export type Thread = { client_id: string; enabled: boolean; coach_read_at: string | null; client_read_at: string | null; last_message_at: string | null }

// One conversation through row-level security: the coach can read any of their clients', a client only
// their own (so for a client `clientId` is their own profile id). The latest PAGE messages, oldest first.
export async function loadConversation(supabase: SupabaseClient, ws: string, clientId: string) {
  const [t, m] = await Promise.all([
    supabase.from('message_threads').select('client_id, enabled, coach_read_at, client_read_at, last_message_at').eq('workspace_id', ws).eq('client_id', clientId).maybeSingle(),
    supabase.from('messages').select(COLS).eq('workspace_id', ws).eq('client_id', clientId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(PAGE + 1),
  ])
  if (t.error || m.error) throw new Error('load_failed')
  const rows = (m.data ?? []) as Msg[]
  return { thread: (t.data as Thread | null), msgs: rows.slice(0, PAGE).reverse(), more: rows.length > PAGE }
}

// Messages after `since`, for the open conversation's refresh.
export async function messagesSince(supabase: SupabaseClient, ws: string, clientId: string, since: string | null) {
  let q = supabase.from('messages').select(COLS).eq('workspace_id', ws).eq('client_id', clientId)
  if (since) q = q.gte('created_at', since)
  const { data, error } = await q.order('created_at').order('id').limit(PAGE)
  if (error) throw new Error('load_failed')
  return (data ?? []) as Msg[]
}

// The client's own conversation: whether it is on and how many coach messages are unread. Null if the
// coach has never turned it on.
export async function myThread(supabase: SupabaseClient, ws: string) {
  const { data } = await supabase.from('message_threads').select('client_id, enabled, coach_read_at, client_read_at, last_message_at').eq('workspace_id', ws).maybeSingle()
  const t = data as Thread | null
  if (!t) return null
  let unread = 0
  if (t.last_message_at && (!t.client_read_at || t.last_message_at > t.client_read_at)) {
    let q = supabase.from('messages').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).eq('client_id', t.client_id).eq('from_coach', true)
    if (t.client_read_at) q = q.gt('created_at', t.client_read_at)
    unread = (await q).count ?? 0
  }
  return { ...t, unread }
}

// Conversations with a client message the coach hasn't read, for the sidebar badge.
export async function coachUnreadThreads(supabase: SupabaseClient, ws: string) {
  const { data } = await supabase.from('message_threads').select('coach_read_at, last_message_at').eq('workspace_id', ws).not('last_message_at', 'is', null).limit(2000)
  return ((data ?? []) as { coach_read_at: string | null; last_message_at: string }[]).filter((t) => !t.coach_read_at || t.last_message_at > t.coach_read_at).length
}
