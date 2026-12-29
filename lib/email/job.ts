// The email job (P10): queue the reminders that are due, then send everything waiting in batches and report each result.
// The database decides who is due and re-checks each email just before it goes out.
// This module talks to the database only through the four job functions, using the job token.
import { reminderEmail, type ReminderKind } from './reminders.ts'
import { activityEmail, intakeFilesEmail, isActivity, planEmail, type ActivityContext, type ActivityKind, type IntakeFile, type PlanChange } from './activity.ts'
import { sendViaResend } from './resend.ts'
import { stopLinks } from './unsubscribe.ts'
import { fetchAttachments } from './attachments.ts'

type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>
type Claimed = { outbox_id: string; email: string; kind: ReminderKind | ActivityKind | 'plan_changed' | 'intake_files'; attempts: number; plan?: PlanChange | null; person?: string | null; files?: IntakeFile[] | null } & Partial<ActivityContext>

export type JobSummary = {
  queued: number; claimed: number; accepted: number; failed: number; skipped: 'email_not_configured' | null
}

export async function runEmailJob(opts: {
  rpc: Rpc; token: string; origin: string; apiKey?: string; from?: string
  fetchImpl?: typeof fetch; batch?: number; maxBatches?: number
  pauseMs?: number      // the least time between two sends (the provider limits how many a second)
  budgetMs?: number     // stop starting new batches after this long; the next run carries on
  storage?: string      // where attached documents are fetched from (the Supabase address)
  reminders?: boolean // false: only send what is already queued, don't look for new reminders
}): Promise<JobSummary> {
  const s: JobSummary = { queued: 0, claimed: 0, accepted: 0, failed: 0, skipped: null }
  if (opts.reminders !== false) {
    const q = await opts.rpc('job_enqueue_reminders', { token: opts.token })
    if (q.error) throw new Error('enqueue failed')
    s.queued = Number(q.data) || 0
  }
  // Without a provider, leave everything queued for the next run rather than burning retries.
  if (!opts.apiKey || !opts.from) {
    s.skipped = 'email_not_configured'
    return s
  }
  const started = Date.now()
  for (let b = 0; b < (opts.maxBatches ?? 25) && Date.now() - started < (opts.budgetMs ?? 35_000); b++) {
    const c = await opts.rpc('job_claim_emails', { token: opts.token, max_rows: opts.batch ?? 20 })
    if (c.error) throw new Error('claim failed')
    const rows = (c.data ?? []) as Claimed[]
    if (rows.length === 0) break
    s.claimed += rows.length
    for (const r of rows) {
      const at = Date.now()
      if (r.kind === 'plan_changed' && !r.plan) throw new Error('plan email without its plan')
      // Optional emails only: a plan email or a client's documents can't be switched off.
      const stop = r.person && r.kind !== 'plan_changed' && r.kind !== 'intake_files'
        ? stopLinks(opts.origin, r.person, isActivity(r.kind) ? 'updates' : 'reminders', opts.token) : undefined
      const docs = r.kind === 'intake_files' ? await fetchAttachments(r.files ?? [], opts.storage, opts.fetchImpl) : null
      const mail = r.kind === 'intake_files' ? intakeFilesEmail(r.workspace_id ?? '', r.business ?? null, r.files ?? [], !!docs, opts.origin)
        : r.kind === 'plan_changed' ? planEmail(r.workspace_id ?? '', r.plan!, opts.origin)
        : isActivity(r.kind)
        ? activityEmail(r.kind, { workspace_id: r.workspace_id ?? '', to_coach: r.to_coach === true, business: r.business ?? null, subject: r.subject ?? null }, opts.origin, stop?.page)
        : reminderEmail(r.kind, opts.origin, stop?.page)
      // A hiccup fetching the documents is worth another try; after that the email goes with a link instead.
      const res = r.kind === 'intake_files' && !docs && r.attempts < 3 && r.files?.every((f) => f.token) ? { sent: false as const, reason: 'failed' as const, status: 0 } : await sendViaResend({
        apiKey: opts.apiKey, from: opts.from, to: r.email, ...mail, unsubscribe: stop?.oneClick,
        // Same key for every attempt of this outbox row, so a retry after a lost reply is not a duplicate.
        idempotencyKey: `outbox-${r.outbox_id}`, label: r.kind, fetchImpl: opts.fetchImpl,
        ...(docs ? { attachments: docs, timeoutMs: 20_000 } : {}),
      })
      if (res.sent) s.accepted++
      else s.failed++
      const rep = await opts.rpc('job_report_email', {
        token: opts.token, outbox_id: r.outbox_id, accepted: res.sent,
        provider_id: res.sent ? res.providerId : null, error_code: res.sent ? null : String(res.status),
      })
      if (rep.error) throw new Error('report failed')
      const left = (opts.pauseMs ?? 0) - (Date.now() - at)
      if (left > 0) await new Promise((done) => setTimeout(done, left))
    }
  }
  return s
}

// Constant-time comparison for the bearer token.
export function tokenMatches(given: string | null, expected: string | undefined): boolean {
  if (!given || !expected || expected.length < 32) return false
  const a = new TextEncoder().encode(given)
  const b = new TextEncoder().encode(expected)
  let diff = a.length ^ b.length
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i]
  return diff === 0
}
