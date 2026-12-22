import 'server-only'
import type { userClient } from '@/lib/supabase/server'
import { RX_COLS, toEditorExercise, type ExerciseRow } from './plan-rows'
import type { DayRow, Phase, Plan } from './weekly'

type Client = Awaited<ReturnType<typeof userClient>>
type SessionRow = { id: string; name: string; position: number; session_exercises: (ExerciseRow & { position: number })[] }
export type VersionInfo = { weeks: number | null; progression: string | null; template_key: string | null; template_version: number | null; customised: boolean }

// A version's schedule rows, in order. Empty for a programme without one.
export async function loadDays(supabase: Client, versionId: string): Promise<DayRow[]> {
  const { data } = await supabase.from('programme_days').select('week, day, phase, session_id, rx').eq('version_id', versionId).order('week').order('day')
  return (data ?? []) as DayRow[]
}

// One programme version in the shape the builder, the preview and the database function share.
export async function loadVersion(supabase: Client, versionId: string) {
  const [{ data: v }, { data: s, error }, days] = await Promise.all([
    supabase.from('programme_versions').select('weeks, progression, template_key, template_version, customised').eq('id', versionId).maybeSingle(),
    supabase.from('programme_sessions').select(`id, name, position, session_exercises(${RX_COLS})`).eq('version_id', versionId).order('position'),
    loadDays(supabase, versionId),
  ])
  if (error) throw new Error('load_failed')
  const rows = (s ?? []) as unknown as SessionRow[]
  const info = (v ?? { weeks: null, progression: null, template_key: null, template_version: null, customised: false }) as VersionInfo
  const at = new Map(rows.map((x, i) => [x.id, i + 1]))
  const plan: Plan = {
    weeks: info.weeks ? Array.from({ length: info.weeks }, (_, i) => {
      const mine = days.filter((d) => d.week === i + 1)
      return { phase: (mine[0]?.phase ?? 'build') as Phase, days: mine.map((d) => ({ day: d.day, session: at.get(d.session_id)!, rx: d.rx })) }
    }) : null,
    progression: info.progression, template_key: info.template_key, template_version: info.template_version,
  }
  return { info, plan, sessions: rows.map((x) => ({ id: x.id, name: x.name, exercises: [...x.session_exercises].sort((a, b) => a.position - b.position).map(toEditorExercise) })) }
}
