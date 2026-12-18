# Privacy controls (P07)

Date: 18 Dec 2026. Branch `feat/privacy-controls`. Local disposable Postgres 16, local PostgREST and test
gateway stub. Invented people only.

## What changed

- Migration 0009 (additive): `rights_requests`, `deletion_ledger`, `app_controls.retention_delete` (off),
  export functions, request functions, owner erasure, retention job (report-only until switched on),
  restore reconciliation.
- Client Settings > Your data: download, ask to delete / correct / object, withdraw.
- Coach: Data requests page (notice on Today), download a client's data, erase an archived client.
- `/api/jobs/retention` daily cron, same job token as the email job.
- docs/privacy-controls.md: what exists, proposed periods, where a person must act.

## Evidence

| Check | Result |
| --- | --- |
| `npm run db:test` | PASS 69/69 (5 new: export isolation, request queue rules, erasure completeness, restore reconciliation, retention dry run / paused / applied) |
| `npm run db:backup-test` | PASS: 41 tables, 475 rows, 49 policies identical after restore |
| `npm test`, typecheck, build | PASS 42/42 |
| `npm run check:secrets` | PASS |
| Browser run-through | PASS 24/24 (existing) and 14/14 privacy (download is own data only, no-store, request sent, coach queue, archive-then-erase with name check, erased client and other coach refused) |

Not done: legal sign-off of purposes and periods (P06); deleting the sign-in account after erasure is a
manual Supabase step.
