import 'server-only'
import type { userClient } from '@/lib/supabase/server'
import { exerciseIds } from './library'
import type { LibraryProgramme } from './library-types'

type Client = Awaited<ReturnType<typeof userClient>>
export type TemplateExercise = { id: string; name: string; muscle_group: string }

// The template's exercises in this database, by catalogue id (cm_...). Matched on the id only, never on a name.
export async function templateExercises(supabase: Client, t: LibraryProgramme): Promise<Map<string, TemplateExercise>> {
  const { data, error } = await supabase.from('exercises').select('id, name, muscle_group, catalogue_id').is('workspace_id', null).is('archived_at', null).in('catalogue_id', exerciseIds(t))
  if (error) throw new Error('load_failed')
  return new Map((data ?? []).map((x) => [x.catalogue_id as string, { id: x.id, name: x.name, muscle_group: x.muscle_group }]))
}

// Active clients for the assign form, with the programme each is on, so nobody is moved off one by accident.
export async function assignableClients(supabase: Client, ws: string, today: string) {
  const [{ data: c }, { data: a }] = await Promise.all([
    supabase.from('client_profiles').select('id, display_name').eq('workspace_id', ws).is('archived_at', null).order('display_name').limit(1000),
    supabase.from('programme_assignments').select('client_id, starts_on, programme_versions(programmes(name))').eq('workspace_id', ws).or(`ends_on.is.null,ends_on.gte.${today}`).order('starts_on').limit(5000),
  ])
  const on = new Map((a ?? []).map((x) => [x.client_id as string, (x.programme_versions as unknown as { programmes: { name: string } } | null)?.programmes.name ?? null]))
  return (c ?? []).map((x) => ({ id: x.id as string, name: x.display_name as string, current: on.get(x.id) ?? null }))
}
