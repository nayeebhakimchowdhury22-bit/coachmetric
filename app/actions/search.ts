'use server'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'

export type SearchHit = { id: string; name: string; archived?: boolean }

// The command palette's lookup: clients and programmes whose name contains the text. Row-level security
// decides what the caller may see, so a client calling this finds only what they could already read.
export async function searchWorkspace(ws: string, text: string): Promise<{ clients: SearchHit[]; programmes: SearchHit[] }> {
  const p = z.object({ ws: z.uuid(), q: z.string().trim().min(1).max(80) }).safeParse({ ws, q: text })
  if (!p.success) return { clients: [], programmes: [] }
  const pattern = `%${p.data.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  const supabase = await userClient()
  const [clients, programmes] = await Promise.all([
    supabase.from('client_profiles').select('id, display_name, archived_at').eq('workspace_id', p.data.ws).ilike('display_name', pattern).order('archived_at', { nullsFirst: true }).order('display_name').limit(8),
    supabase.from('programmes').select('id, name, archived_at').eq('workspace_id', p.data.ws).ilike('name', pattern).is('archived_at', null).order('name').limit(5),
  ])
  return {
    clients: (clients.data ?? []).map((c) => ({ id: c.id, name: c.display_name, archived: !!c.archived_at })),
    programmes: (programmes.data ?? []).map((x) => ({ id: x.id, name: x.name })),
  }
}
