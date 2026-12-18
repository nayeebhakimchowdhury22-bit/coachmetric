# Evidence: foundation build, 18 December 2026

Covers P00 (read-only review), P01 (separate build, partial), P02 (schema) and P03 (authorisation).
All checks below ran locally in a disposable container. **None is vendor-backed.** Nothing was deployed.

| Check | Environment | Result |
| --- | --- | --- |
| Policy and integrity suite, `npm run db:test` (rebuilds the DB from empty first) | PostgreSQL 16.15, local, with a test-only Supabase shim | PASS, 28 of 28 |
| Unit tests, `npm test` (config checks, dates, means, adherence) | Node 22.23.5 | PASS, 13 of 13 |
| Type check, `npm run typecheck` | TypeScript 5.9.3 | PASS |
| Clean build, `next build` with placeholder local settings | Next.js 16.5.3 | PASS |
| Signed-out visitor requests `/home` and `/api/state` | Local `next start` | PASS, both redirect to `/sign-in` |
| Security headers on `/` | Local `next start` | PASS, `X-Robots-Tag`, `X-Frame-Options`, `Referrer-Policy` present |
| Staging settings pointing at a local database | Local `next start` | PASS, startup refused |
| Build output scanned for demo personas, dev identity, Sites header or project id | `.next/server` | PASS, no matches (one false match: `personal_sign` in the Supabase library) |
| Original demo test suite (`tests/flows.mjs`, 116 checks) | Not run | UNTESTED, P00 forbids installing its dependencies |

## Mocks versus real services

- Mocked: `auth.users`, `auth.uid()` and the `anon`, `authenticated`, `service_role` roles (`supabase/tests/supabase_shim.sql`). These exist in a real Supabase project; the shim is never applied there.
- Not yet exercised: Supabase Auth, cookies and sessions against a real project, email, Stripe, Vercel.

## Rollback and recovery

Migrations are additive and nothing is deployed, so rollback is "don't apply". Once applied to staging, recovery is a forward migration. Never edit an applied migration.

## Remaining blockers and manual steps

1. Founder approval of the stack and pilot scope (`docs/architecture.md`).
2. A Supabase staging project in London and its keys, created by the founder (P04, P11).
3. Run the policy suite against a real Supabase local stack (`supabase start`) once Docker is available, to confirm the shim matches.
4. Confirm the Supabase `postgres` role owns the `security definer` functions and has `BYPASSRLS`, as assumed.
5. Branch protection on `main` and required checks (needs GitHub Pro or Team for private repos).
