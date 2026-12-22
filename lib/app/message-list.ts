import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { preview, type Person } from './messages'

export type ThreadItem = { id: string; name: string; enabled: boolean; archived: boolean; unread: boolean; last: string | null; preview: string | null; fromCoach: boolean | null }

// The coach's conversations: every client with messages on, or with any message, newest activity first.
// Previews come from the 600 latest messages in the workspace; an older conversation shows no preview.
export async function loadThreadList(supabase: SupabaseClient, ws: string) {
  const [threads, clients, recent] = await Promise.all([
    supabase.from('message_threads').select('client_id, enabled, coach_read_at, last_message_at').eq('workspace_id', ws).limit(5000),
    supabase.from('client_profiles').select('id, display_name, archived_at').eq('workspace_id', ws).limit(5000),
    supabase.from('messages').select('client_id, body, from_coach, created_at').eq('workspace_id', ws).order('created_at', { ascending: false }).limit(600),
  ])
  if (threads.error || clients.error || recent.error) throw new Error('load_failed')
  const who = new Map((clients.data ?? []).map((c) => [c.id as string, c as { id: string; display_name: string; archived_at: string | null }]))
  const latest = new Map<string, { body: string; from_coach: boolean }>()
  for (const m of recent.data ?? []) if (!latest.has(m.client_id)) latest.set(m.client_id, m)
  const items: ThreadItem[] = ((threads.data ?? []) as { client_id: string; enabled: boolean; coach_read_at: string | null; last_message_at: string | null }[])
    .filter((t) => t.enabled || t.last_message_at)
    .map((t) => {
      const c = who.get(t.client_id), l = latest.get(t.client_id)
      return { id: t.client_id, name: c?.display_name ?? 'Client', enabled: t.enabled, archived: !!c?.archived_at,
        unread: !!t.last_message_at && (!t.coach_read_at || t.last_message_at > t.coach_read_at),
        last: t.last_message_at, preview: l ? preview(l.body) : null, fromCoach: l ? l.from_coach : null }
    })
    .sort((a, b) => (b.last ?? '').localeCompare(a.last ?? '') || a.name.localeCompare(b.name))
  const on = new Set(items.filter((i) => i.enabled).map((i) => i.id))
  const active = (clients.data ?? []).filter((c) => !c.archived_at) as { id: string; display_name: string }[]
  const lastOf = new Map(items.map((i) => [i.id, i.last]))
  // Everyone the coach can write to, for "New message".
  const people: Person[] = active.map((c) => ({ id: c.id, name: c.display_name, on: on.has(c.id), last: lastOf.get(c.id) ?? null })).sort((a, b) => a.name.localeCompare(b.name))
  return { items, people, activeIds: active.map((c) => c.id), off: active.filter((c) => !on.has(c.id)).map((c) => ({ id: c.id, name: c.display_name })).sort((a, b) => a.name.localeCompare(b.name)) }
}
