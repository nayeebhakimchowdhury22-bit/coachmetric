'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { templateBySlug, templateProgramme } from '@/lib/app/library'
import { templateExercises } from '@/lib/app/template-data'

// Programme templates. Using one writes an ordinary programme; the database checks ownership and every value again.
const uuid = z.uuid()
type Client = Awaited<ReturnType<typeof userClient>>
type Err = { ok: false; error: string }

async function create(supabase: Client, ws: string, slug: string, publish: boolean): Promise<{ ok: true; versionId: string; programmeId: string } | Err> {
  const t = templateBySlug(slug)
  if (!t) return { ok: false, error: "That template isn't available any more." }
  const { data: w } = await supabase.from('workspaces').select('units').eq('id', ws).maybeSingle()
  const have = await templateExercises(supabase, t)
  let p: ReturnType<typeof templateProgramme>
  try { p = templateProgramme(t, (id) => have.get(id)?.id, w?.units === 'imperial' ? 'lb' : 'kg') } catch (e) {
    const missing = e instanceof Error && e.message.startsWith('missing_exercise:') ? e.message.slice(17) : null
    return { ok: false, error: missing ? `This template needs ${missing}, which isn't in the exercise library yet. Nothing was saved.` : friendlyError(undefined) }
  }
  const { data, error } = await supabase.rpc('save_programme', { ws, programme: null, name: p.name, sessions: p.sessions, publish, plan: p.plan })
  if (error) return { ok: false, error: friendlyError(error.message) }
  const { data: v } = await supabase.from('programme_versions').select('programme_id').eq('id', data as string).single()
  revalidatePath(`/coach/${ws}/programmes`, 'layout')
  return { ok: true, versionId: data as string, programmeId: v!.programme_id }
}

// A draft copy in the coach's own programmes, to edit before using.
export async function copyTemplate(ws: string, slug: string): Promise<{ ok: true; programmeId: string } | Err> {
  const p = z.object({ ws: uuid, slug: z.string().max(60) }).safeParse({ ws, slug })
  if (!p.success) return { ok: false, error: friendlyError(undefined) }
  return create(await userClient(), p.data.ws, p.data.slug, false)
}

// Assigns the template as it stands. The first use publishes it in the coach's programmes; later uses share that
// copy, as long as it was never edited or archived.
export async function assignTemplate(ws: string, slug: string, clientId: string, starts: string, time: string): Promise<{ ok: true; programmeId: string } | Err> {
  const p = z.object({ ws: uuid, slug: z.string().max(60), c: uuid, s: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), t: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) })
    .safeParse({ ws, slug, c: clientId, s: starts, t: time })
  if (!p.success) return { ok: false, error: 'Choose a client, a start date and a time.' }
  const t = templateBySlug(p.data.slug)
  if (!t) return { ok: false, error: "That template isn't available any more." }
  const supabase = await userClient()
  const { data: same, error: e1 } = await supabase.from('programme_versions')
    .select('id, version, programme_id, programmes!inner(name, archived_at, programme_versions(version))')
    .eq('workspace_id', p.data.ws).eq('template_key', t.template_key).eq('template_version', t.version).eq('customised', false).not('published_at', 'is', null).is('programmes.archived_at', null)
    .order('created_at').limit(50)
  if (e1) return { ok: false, error: friendlyError(undefined) }
  const found = (same ?? []).find((v) => {
    const pr = v.programmes as unknown as { name: string; programme_versions: { version: number }[] }
    return pr.name === t.name && pr.programme_versions.every((x) => x.version <= v.version)
  })
  const use = found ? { ok: true as const, versionId: found.id as string, programmeId: found.programme_id as string } : await create(supabase, p.data.ws, p.data.slug, true)
  if (!use.ok) return use
  const { error } = await supabase.rpc('assign_programme_from', { client: p.data.c, version: use.versionId, starts: p.data.s, at_time: p.data.t })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/clients/${p.data.c}`); revalidatePath(`/coach/${p.data.ws}/programmes`, 'layout')
  return { ok: true, programmeId: use.programmeId }
}
