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

---

# Addendum: P04 sign-in and invitations, 18 December 2026

| Check | Environment | Result |
| --- | --- | --- |
| Policy suite incl. sign-up gate, coach approval, owner MFA (aal2) | PostgreSQL 16.15 local, test shim | PASS, 32 of 32 |
| Unit tests incl. email, code, token and error-message handling | Node 22.23.5 | PASS, 17 of 17 |
| Type check and clean build | TypeScript 5.9.3, Next.js 16.5.3 | PASS |
| Signed-out access to `/home`, `/mfa`, `/welcome`, `/coach/<id>` | Local `next start` | PASS, all redirect to `/sign-in` |
| Join link token removed from the address bar on load | Headless Chrome, local | PASS |
| Malformed join link shows "not recognised" | Headless Chrome, local | PASS |
| Email validation message on sign-in | Headless Chrome, local | PASS |
| Real email codes, sessions, cookie refresh, TOTP enrolment | Supabase staging | UNTESTED, needs migrations applied (see `docs/setup-supabase-staging.md`) |
| Coach A invites client A in separate browsers; client check-in visible to coach | Supabase staging | UNTESTED, check-ins arrive in P05 |
| Hook fires for OTP sign-ups in a real project | Supabase staging | UNTESTED |

Design notes:
- One-time **codes** instead of magic links, so mail scanners and referrers can't use a link.
- Invitation token lives in the URL **fragment**, which is never sent to servers; the page removes it from history on load. Opening the page changes nothing; joining needs a code from the invited inbox and a POST.
- Sign-in replies are identical whether or not an account exists.
- Owners and the platform admin need an `aal2` (MFA) session for any access; this is checked in the database, not the UI.
  (Changed 20 Dec, migration 0033: they need a verified authenticator, set up once; the code is not asked at each sign-in.)
- Coach onboarding is manual: the founder runs `approve_coach()` in the SQL editor.
