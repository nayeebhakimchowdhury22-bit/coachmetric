import type { SupabaseClient } from '@supabase/supabase-js'
import type { Units } from '@/lib/domain/units'
import type { DirRow } from '@/lib/app/directory'
import type { ProfileClient } from '@/lib/app/client-profile'

export type Ctx = { supabase: SupabaseClient; ws: string; id: string; client: ProfileClient; row: DirRow; today: string; units: Units; tz: string; range?: string; nutrition: boolean; wfrom?: string; wto?: string; photo?: { a?: string; b?: string; pose?: string } }
export const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export const dayLabel = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
