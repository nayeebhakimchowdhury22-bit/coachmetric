import 'server-only'
import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { currentUserId, userClient } from '@/lib/supabase/server'
import { localDate } from '@/lib/domain/dates'
import type { Units } from '@/lib/domain/units'

export type Workspace = {
  id: string; name: string; time_zone: string; units: Units
  business_name: string | null; brand_color: string; dark_accent: string | null; brand_on_dashboard: boolean
  logo_version: string | null; logo_ratio: number | null
}

// Loads a workspace the signed-in person belongs to. Row-level security decides:
// an id the person has no membership for simply returns nothing, and we show "not found".
export async function loadWorkspace(ws: string) {
  if (!z.uuid().safeParse(ws).success) notFound()
  if (!(await currentUserId())) redirect('/sign-in')
  const supabase = await userClient()
  const { data } = await supabase.from('workspaces').select('id, name, time_zone, units, business_name, brand_color, dark_accent, brand_on_dashboard, logo_version, logo_ratio').eq('id', ws).maybeSingle()
  if (!data) notFound()
  const workspace = data as Workspace
  return { supabase, workspace, today: localDate(new Date(), workspace.time_zone) }
}

// The caller's own client profile in this workspace, or null for a coach.
export async function loadMyClient(ws: string) {
  const ctx = await loadWorkspace(ws)
  const { data } = await ctx.supabase.rpc('my_memberships')
  const me = (data as { workspace_id: string; role: string }[] | null)?.find((m) => m.workspace_id === ws && m.role === 'client')
  if (!me) redirect('/home')
  // The client can read only their own profile, so this is theirs.
  const { data: client } = await ctx.supabase.from('client_profiles').select('id, display_name, archived_at, goal').eq('workspace_id', ws).maybeSingle()
  if (!client) redirect('/home')
  return { ...ctx, client }
}

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
export const uuid = z.uuid()

// Coach pages: the caller must own this workspace with a second factor. Without MFA they go to /mfa.
export async function loadCoach(ws: string) {
  if (!z.uuid().safeParse(ws).success) notFound()
  if (!(await currentUserId())) redirect('/sign-in')
  const supabase = await userClient()
  const { data } = await supabase.rpc('my_memberships')
  const me = (data as { workspace_id: string; role: string; needs_mfa: boolean }[] | null)?.find((m) => m.workspace_id === ws && m.role === 'owner')
  if (!me) notFound()
  if (me.needs_mfa) redirect('/mfa')
  return loadWorkspace(ws)
}
