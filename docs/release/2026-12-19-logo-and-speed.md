# Logo upload and roster speed-up (19 December 2026)

Environment: local disposable Postgres 16 + PostgREST 12 + stub gateway (see supabase/tests/e2e/README.md).
Build: branch claude/project-thread-hss0f9. Mocks: the Supabase gateway is a local stand-in; no vendor-backed checks.

## Changes
- Migration 0025: logo and Home Screen icons. One PNG set per workspace (logo up to 512 px, icons 192/512/180),
  owner-only save/remove (second factor required), fingerprinted public addresses, per-workspace Home Screen manifest.
- Upload checks (lib/app/logo-check.ts, lib/app/logo-image.ts): 2 MB limit; type judged by bytes (PNG, JPEG, WebP only;
  SVG, GIF, HEIC refused); decoding limited to 36 million pixels; animated images refused; at least 64 px; not thinner than 1:8;
  re-drawn as fresh PNGs so metadata and appended data are dropped. The database checks PNG signature and sizes again.
- Migration 0026: read rules rewritten to look up the caller's owned workspaces and own client records once per query.
  Write checks unchanged. Two indexes.

## Evidence
| Check | Result |
| --- | --- |
| Unit tests (npm test) | 136 pass, 0 fail |
| Database tests (npm run db:test) | 159 pass, 0 fail (includes logo.test.mjs 7, z-policy-equivalence.test.mjs 2) |
| Rule equivalence | 35 rewritten tables x 47 people x aal1/aal2: rows identical to the old rules |
| Browser suites | 22 suites, all PASS (run-logo 36 new checks) |
| Accessibility scan (run-qa, axe) | 8 PASS |

## Speed (150 synthetic clients, median of 7, ms)
| Query | Rows | Before | After |
| --- | --- | --- | --- |
| clients: all profiles | 152 | 16.3 | 1.2 |
| clients: coach_client_list page | 50 | 846.2 | 8 |
| today: review queue | 34 | 231.2 | 9.7 |
| today: 12 weeks of check-ins | 878 | 91.7 | 2.2 |
| today: waiting check-ins | 34 | 228.6 | 3.7 |
| today: 30 days of daily metrics | 9051 | 961.1 | 15 |
| today: workouts this fortnight | 543 | 56.7 | 1.8 |
| clients: open actions and phases | 109 | 11.9 | 0.9 |
| clients: programme assignments | 112 | 24.5 | 1.6 |
| profile: one client, 120 days of metrics | 6 | 1.2 | 0.7 |
| profile: one client, check-in answers | 16 | 2.8 | 1.9 |
| profile: one client, set logs | 0 | 0.5 | 0.7 |
| client: own 120 days of metrics | 216 | 4685.6 | 5.5 |
| client: own check-ins | 17 | 337.8 | 1.6 |

## Rollback
- Code: revert the merge; the old code ignores the new columns and functions.
- 0026: re-create the previous policy expressions (see migrations 0002-0024) with ALTER POLICY; drop the three app.* helpers.
- 0025: drop table public.brand_assets; drop functions save_logo, remove_logo, brand_asset, brand_card, app.is_png, app.png_size;
  alter table public.workspaces drop column logo_version, drop column logo_ratio. Only after the code is reverted.

## Manual steps
1. Run /mnt/project-files/coachmetric/19-logo-and-speed.sql in the Supabase SQL editor (after file 18).
2. Merge the pull request; check the deploy and upload a logo on staging.
