import { createClient } from '@supabase/supabase-js'
import { env } from '@/lib/env'
import { tokenMatches } from '@/lib/email/job'
import { parseBundle } from '@/lib/ai/bundle'
import { buildSummary, SIGNAL_KINDS } from '@/lib/ai/server'
import { signalsFor, hrefsFor, type RuleSettings } from '@/lib/ai/rules'
import { addDays } from '@/lib/domain/dates'

// Hourly AI run (Vercel Cron, see vercel.json; it only does work once a week per client), authenticated like the other jobs. For every client in a workspace
// with AI assistance on, it writes last week's summary once (a stored summary is never redone here) and refreshes
// the adherence, plateau, engagement and concern flags. Rules do the work; a provider, if configured, only words
// the summary, under the same daily cap as the coach's own requests. Logs counts only, never client data.
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Due = { workspace_id: string; client_id: string; period_start: string; period_end: string; rule_version: number; summary_words: number
  adherence_drop_pts: number; adherence_min_opps: number; plateau_min_exposures: number; plateau_min_days: number; quiet_days: number }

export async function GET(request: Request) {
  const e = env()
  const auth = request.headers.get('authorization')
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null
  if (!e.CRON_SECRET) return Response.json({ error: 'not_configured' }, { status: 503 })
  if (!tokenMatches(token, e.CRON_SECRET)) return Response.json({ error: 'unauthorised' }, { status: 401 })
  const secret = e.CRON_SECRET
  const db = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  const max = Math.min(Math.max(Number(new URL(request.url).searchParams.get('max')) || 150, 1), 500)
  const { data, error } = await db.rpc('job_ai_due', { token: secret, max_rows: max })
  if (error) { console.error('ai job failed', { code: error.code }); return Response.json({ error: 'job_failed' }, { status: 500 }) }
  const due = (data ?? []) as Due[]
  const started = Date.now()
  const out = { due: due.length, written: 0, worded: 0, failed: 0, skipped: 0 }
  // Days past the client's local today hold no records, so one day ahead covers every time zone.
  const to = addDays(new Date().toISOString().slice(0, 10), 1), from = addDays(to, -119)
  for (let i = 0; i < due.length; i += 5) {
    if (Date.now() - started > 45_000) { out.skipped += due.length - i; break } // the next run picks the rest up
    await Promise.all(due.slice(i, i + 5).map(async (d) => {
      try {
        const s: RuleSettings = { rule_version: d.rule_version, summary_words: d.summary_words, adherence_drop_pts: d.adherence_drop_pts, adherence_min_opps: d.adherence_min_opps,
          plateau_min_exposures: d.plateau_min_exposures, plateau_min_days: d.plateau_min_days, quiet_days: d.quiet_days }
        const raw = await db.rpc('job_ai_bundle', { token: secret, client: d.client_id, from_d: from, to_d: to })
        if (raw.error) throw new Error('bundle')
        const b = parseBundle(raw.data)
        const take = async () => { const r = await db.rpc('job_ai_take_call', { token: secret, ws: d.workspace_id, cap: e.AI_DAILY_CALL_CAP ?? 300 }); return !r.error && r.data === true }
        const v = await buildSummary(null, d.workspace_id, b, { start: d.period_start, end: d.period_end, soFar: false }, s, take)
        const sig = signalsFor(b, s, hrefsFor(d.workspace_id, d.client_id))
        const saved = await db.rpc('job_ai_save', { token: secret, ws: d.workspace_id, client: d.client_id, p_start: v.period.start, p_end: v.period.end, p_body: v.body,
          p_facts: v.facts.map((f) => ({ id: f.id, metric: f.metric, text: f.text, href: f.href, period: f.period, coverage: f.coverage })), p_coverage: v.coverage.slice(0, 300),
          p_source: v.source, p_model: v.model, p_rule_version: s.rule_version, p_hash: v.hash, kinds: [...SIGNAL_KINDS], signals: sig })
        if (saved.error) throw new Error('save')
        out.written++
        if (v.source === 'model') out.worded++
      } catch { out.failed++ }
    }))
  }
  console.info('ai job', out)
  return Response.json(out, { headers: { 'Cache-Control': 'no-store' } })
}
