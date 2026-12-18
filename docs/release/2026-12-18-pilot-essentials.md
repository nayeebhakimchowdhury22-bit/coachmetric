# Pilot essentials: reminders, alerts, emergency stop, backup proof (P10 + P11 parts)

Date: 18 Dec 2026. Branch `feat/pilot-essentials`. Environment for every check below: this
container's local disposable Postgres 16 (`cm_test`, `cm_e2e`), local PostgREST 12 and the test
gateway stub. Nothing was sent to a real inbox and no real data was used.

## What changed

- Migration 0007 (additive): `app_controls` emergency stop, `email_preferences`, `email_suppressions`,
  `email_outbox`, `job_tokens`, job functions, stop triggers on invitations, client memberships and
  workspaces, sign-up hook re-created with the sign-up switch.
- Daily job `/api/jobs/email` (Vercel Cron, 08:00 UTC) with bearer `CRON_SECRET`; the database checks
  the same token by digest. No Supabase secret key is used.
- Generic reminder and alert emails; opt-out toggle for clients (Settings) and coaches (Today).
- Invite email respects the `email` switch.
- `docs/runbook-operations.md`: emergency stop, reminders, token rotation, rollback, backups, incidents.

## Evidence

| Check | Result |
| --- | --- |
| `npm test` (unit) | PASS 34/34 (6 new: templates, idempotency keys, outage, not configured, log redaction, token compare) |
| `npm run db:test` (database) | PASS 55/55 (12 new email/stop tests) |
| `npm run typecheck` | PASS |
| `npm run build` | PASS, `/api/jobs/email` dynamic |
| `npm run check:secrets` | PASS, 98 files |
| `npm run db:backup-test` | PASS: 39 tables, 402 rows, 48 policies identical after restore; dump 0.1 s, restore 0.3 s |
| Local browser run-through | PASS 24/24; only expected 404s and the offline test's disconnect |
| Job route locally | 401 without and with a wrong token; 200 with the right token; with no provider set, rows stay queued |
| Toggles in browser | Client and coach toggles default on, save off, survive reload; client consent row recorded |

Mocked: the email provider (fetch stand-in in unit tests). Not yet vendor-checked: a real reminder
through Resend from the staging job (first natural run is a Monday or Wednesday).

## Not done / open

- Resend bounce webhook: suppressions are added by hand for now (runbook section 2).
- Monitoring alerts (login failures, 5xx, job lag) beyond the job's log line: needs a monitoring choice.
- Staging Supabase is on the Free plan: no automatic backups, so RPO 24 h is not met on staging.
  Production needs Pro (daily backups) and a timed restore into a new project before launch.
- Retries are bounded by the once-a-day Hobby cron.

## Rollback

App: Vercel Instant Rollback to the previous deployment. The migration only adds objects; the previous
app ignores them. To disable the feature without a deploy: `update public.app_controls set email = false`.
