# P00: read-only baseline of the CoachMetric demo export

Date: 18 December 2026. Source: `CoachMetric-Source.zip` (158 files), unpacked read-only to a temporary folder. No files in the export were changed, no dependencies were installed and nothing was run from it.

## Result

The demo is a broad, well-guarded single-player sandbox. Its UI, validation rules and domain list are worth keeping as reference. Its identity, tenancy, storage and concurrency model cannot carry real customers and must be replaced, as the launch plan says.

## How a request flows today

1. `worker/index.ts` sends every `/api/*` request to `core/api.mjs`, passing the `oai-authenticated-user-id` header as identity. In development it falls back to the fixed identity `local-demo`.
2. `api()` hashes that identity (`SHA-256("cm-demo:" + id)`) into an **arena**. On `start`, it seeds two synthetic workspaces into that arena with `core/seed.mjs`.
3. `open` issues a **persona ticket** for any membership in the caller's own arena (owner, assistant, any client, or `admin`). The ticket is stored in the `tickets` table for 8 hours. `app/portal.jsx` keeps it in `sessionStorage` and sends it as `x-demo-session`.
4. On `state` or `act`, the handler loads **every row of all 37 entity tables** for the workspace (in groups of four `UNION ALL` queries), filtered by role, into memory. `core/actions.mjs` `act()` mutates that whole object, and `changes()` diff-writes it back.
5. Every write checks one **arena-wide revision**. Any other write in the meantime fails with "Records changed".

### Tracing one check-in

Client persona → `POST /api/act {op: "daily"}` → ticket lookup → full workspace load → `allowed()` (client may only touch `c.id === user.id`) → `act()` case `daily` validates and pushes into `d.entries` → `changes()` upserts the JSON row into `entries` → revision bump → audit row.

### Tracing one report

Coach persona → `POST /api/state` → full scoped load → `view()` → browser. `app/insights.jsx` computes rates and means **in the browser** from that payload, partly from current schedules and fees rather than the history in force at the time. Printing uses the browser.

## Why separate users can't share a real tenant

The arena key is derived from the caller's own identity. A second signed-in person hashes to a different arena and gets their own seeded copy. Invitations (`invite`, `join`) only link personas inside the same arena, opened by the same sandbox owner. So there is no path for a real coach and a real client to reach the same workspace. That is intentional for a demo and is the main thing the production build must replace.

## Items located

| Item | Where |
| --- | --- |
| Persona selection | `api.mjs` modes `open`, `start`; `portal.jsx` `switchTo()` |
| Synthetic seed and reset | `core/seed.mjs`; `api.mjs` modes `start`, `reset` (needs `confirm: "RESET"`) |
| Sample credentials | `local-demo` identity in `worker/index.ts`; README's mock `local_seedy` sign-in |
| Ticket persistence | `tickets` table; `sessionStorage.ticket` in `portal.jsx` |
| Platform access | `admin` persona: aggregate counts only, but can change pricing and suspend workspaces in its own arena |
| Broad state reads | `api.mjs` grouped `UNION ALL` load of all tables per request |
| File handling | `upload` and `read` modes; R2 key `arena/id`; PNG-only signature and chunk walk; served with `sandbox` CSP; read is audited |
| Sites identity | `.openai/hosting.json` holds the Sites `project_id`; `app/chatgpt-auth.ts` |

## Tests

`tests/flows.mjs` calls `api()` directly. It substitutes in-memory `node:sqlite` for D1, a `Map` for R2, and passes identity as a plain string, so it never exercises the Worker, Vinext or real sign-in. It has 24 `call()` sites; loops raise the response count. The prior **116 response checks: UNTESTED**, because dependencies (`zod` and others) are not installed and P00 forbids installing them.

## Gap table

| File / function | Current behaviour | Customer risk | Decision | Depends on | Acceptance test | Days |
| --- | --- | --- | --- | --- | --- | --- |
| `worker/index.ts` | Trusts a Sites header; dev fallback identity | Identity spoofing if deployed elsewhere | Replace | P01, P04 | Request with no verified session gets 401 | 0.5 |
| `api.mjs` arena hashing | One sandbox per signed-in identity | No real multi-user tenant possible | Replace | P02, P03 | Coach A invites client A; both see the same check-in | 2 |
| `api.mjs` persona tickets | Any persona in own arena; 8 h ticket in `sessionStorage` | Role chosen by the browser | Replace | P04 | Role comes only from membership in the database | 1 |
| `api.mjs` full-state load | Reads every table for the workspace per request | Slow, over-fetching, broad exposure | Replace | P05 | Paginated, scoped reads; response size bounded | 3 |
| `api.mjs` arena revision | One global revision guards every write | Two clients can't submit together | Replace | P05 | Two concurrent check-ins both persist | 1 |
| `api.mjs` CSRF header and origin check | Custom header plus origin check | Low; sound pattern | Retain idea | P04 | Cross-origin POST rejected | 0.5 |
| `actions.mjs` `act()` | 40-plus ops on an in-memory document | Logic coupled to the whole-document model | Replace, keep validation rules as reference | P05 | Each op becomes a scoped server action with tests | 6 |
| `actions.mjs` `allowed()` | Owner all, client self, assistant assigned | Rules live only in app code | Replace with RLS | P03 | Policy tests deny every cross-client read | 3 |
| `actions.mjs` billing and requests | Simulated subscriptions and data requests | A saved request looks fulfilled | Replace | P07, P09 | Request queue shows real fulfilment state | 4 |
| `model.mjs` + `drizzle/*.sql` | 41 tables, attributes in a JSON `data` column | No typed constraints on most values | Replace; use as domain reference | P02 | Typed schema with composite tenant keys | 3 |
| `core/import.mjs` | CSV parser and validation for 4 kinds | Formula injection, identity merge risks | Defer | P08 | Staged import with preview and reversal | 4 |
| `core/seed.mjs` | Synthetic sandboxes | Demo data in a customer build | Remove from build; keep for tests | P01 | Release artifact contains no seed code | 0.5 |
| `upload` / `read` | PNG-only, 4 MB, chunk walk, private keys | Media is high-risk health data | Defer (off) | P17 | Upload path rejected server-side when disabled | 0.5 |
| `admin` persona | Aggregates, pricing, suspend | Real admin powers need audit and MFA | Replace | P03, P04 | Admin sees counts only; MFA enforced | 2 |
| `app/insights.jsx` | Client-side analytics from current settings | Historical rates can be wrong | Replace calculations server-side | P05 | Means and rates match hand-worked fixtures | 3 |
| `app/*.jsx` UI | Coach desktop and mobile client screens | Low | Retain and port | P01, P05 | Accessibility review during port | 5 |
| `tests/flows.mjs` | Substitute-backed API flows | Gives no hosted security evidence | Retain as reference; add real Postgres tests | P03 | Policy suite runs against real Postgres | 1 |

Approximate total: about 40 engineering days, in line with the launch plan's 40–60 day range.

## Stack comparison

Recommendation stands: **Next.js on Node with Supabase (London)**. See `architecture.md`. A Cloudflare Worker deployment would keep more of the current code but still needs a new identity gateway, a new tenant model and a new database. D1 has no row-level security, so tenant rules would stay in application code only.

## Decisions needed before P01

1. Approve the stack in `architecture.md`.
2. Approve the private repository (asked in the project thread).
3. Confirm the pilot metric set and the Professional plan cap.
4. Name a technical lead and an independent reviewer.
