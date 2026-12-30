import 'server-only'
import { cache } from 'react'
import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { currentUserId, userClient } from '@/lib/supabase/server'
import { localDate } from '@/lib/domain/dates'
import type { Units } from '@/lib/domain/units'

export type Workspace = {
  id: string; name: string; time_zone: string; units: Units
  business_name: string | null; brand_color: string; dark_accent: string | null; brand_on_dashboard: boolean
  logo_version: string | null; logo_ratio: number | null
  nutrition_on: boolean // the coach uses nutrition: off hides it here and in every client's portal
}

// Loads a workspace the signed-in person belongs to. Row-level security decides:
// an id the person has no membership for simply returns nothing, and we show "not found".
// cache(): the layout and the page of one request share a single read instead of each making their own.
export const loadWorkspace = cache(async (ws: string) => {
  if (!z.uuid().safeParse(ws).success) notFound()
  if (!(await currentUserId())) redirect('/sign-in')
  const supabase = await userClient()
  const { data } = await supabase.from('workspaces').select('id, name, time_zone, units, business_name, brand_color, dark_accent, brand_on_dashboard, logo_version, logo_ratio, nutrition_on').eq('id', ws).maybeSingle()
  if (!data) notFound()
  const workspace = data as Workspace
  return { supabase, workspace, today: localDate(new Date(), workspace.time_zone) }
})

// The caller's own client profile in this workspace, or null for a coach.
// The three reads run side by side (one round trip, not three), and once per request.
export const loadMyClient = cache(async (ws: string) => {
  if (!z.uuid().safeParse(ws).success) notFound()
  if (!(await currentUserId())) redirect('/sign-in')
  const supabase = await userClient()
  const [ctx, mine, profile] = await Promise.all([
    loadWorkspace(ws),
    supabase.rpc('my_memberships'),
    // The client can read only their own profile, so this is theirs.
    supabase.from('client_profiles').select('id, display_name, archived_at, goal, checkin_day, created_at').eq('workspace_id', ws).maybeSingle(),
  ])
  const me = (mine.data as { workspace_id: string; role: string }[] | null)?.find((m) => m.workspace_id === ws && m.role === 'client')
  if (!me) redirect('/home')
  const client = profile.data
  if (!client) redirect('/home')
  // The day they joined, in the business's time zone: nothing is asked for from before it.
  return { ...ctx, client: { ...client, joined: localDate(new Date(client.created_at), ctx.workspace.time_zone) } }
})

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
export const uuid = z.uuid()

// Coach pages: the caller must own this workspace.
export async function loadCoach(ws: string) {
  if (!z.uuid().safeParse(ws).success) notFound()
  if (!(await currentUserId())) redirect('/sign-in')
  const supabase = await userClient()
  const { data } = await supabase.rpc('my_memberships')
  const me = (data as { workspace_id: string; role: string }[] | null)?.find((m) => m.workspace_id === ws && m.role === 'owner')
  if (!me) notFound()
  return loadWorkspace(ws)
}
