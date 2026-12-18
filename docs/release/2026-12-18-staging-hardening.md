# Staging hardening, 18 Dec 2026

Environment: coachmetric-staging (Supabase eu-west-1 Ireland, Vercel). Synthetic data only.

| Change | Where | Status |
| --- | --- | --- |
| Migration 0006: RLS policies call auth.uid() once per query; covering indexes for all 28 foreign keys | Applied to staging via Supabase connector, 18 Dec ~12:40 UTC | PASS: local db:test 43/43 after applying 0001-0006 |
| Content Security Policy with per-request nonce (lib/csp.ts, proxy.ts); every page rendered per request | Code, this PR | PASS: unit 24/24, local browser run-through 24/24 with no CSP violations |
| Vercel functions pinned to dub1 (Dublin), next to the Ireland database | vercel.json + project setting | UNTESTED until the next production build |
| Vercel project framework preset set to Next.js | Project setting | Done |

Notes
- The staging database is in Ireland (eu-west-1), not London. Fine for staging; create production in eu-west-2 (London) if London is required, and move functions to lhr1 then.
- Supabase security advisor: SECURITY DEFINER RPCs and RLS-with-no-policy tables are intentional (see docs/architecture.md). Leaked-password protection is not relevant (no passwords; email codes only).
- Rollback: revert this PR; for 0006 drop the `*_fk` indexes and restore the four policies from 0002.
