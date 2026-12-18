# CoachMetric architecture decision (P00)

Status: proposed, 18 December 2026. Needs founder approval before P04.

## Decision

Build the paid pilot as a **Next.js (App Router) + TypeScript** app on a supported Node LTS, with **Supabase** (Postgres, Auth, row-level security) in the **London (eu-west-2)** region, and **Stripe** test mode for coach subscriptions. Host on **Vercel** with functions pinned to **London (lhr1)** once staging is approved.

This matches the stack proposed in the launch plan and the production prompts.

## Starting point

The original demo export (`CoachMetric-Source.zip`) was reviewed read-only in `p00-gap-analysis.md`. Its UI and validation rules are reference material. Its identity, tenancy and storage model are replaced. No demo personas, seed data, Sites project identity or trust headers are carried into this build.

## Why this stack

| Concern | Next.js on Node + Supabase | Independent Worker (Cloudflare) + D1 |
| --- | --- | --- |
| Team familiarity | Most common React stack, widest hiring pool | Smaller pool, Worker-specific APIs |
| Access control | Postgres RLS enforces tenant rules in the database itself | Rules live only in application code |
| UK/EU processing | Supabase London project, Vercel lhr1 functions | Edge locations vary; D1 location hints only |
| Lock-in | Plain Postgres and SQL migrations; can move to any Postgres host | D1 and Worker bindings are proprietary |
| Reversibility | `pg_dump` restores anywhere | Export path is narrower |
| Migration effort | New build either way, since the demo export isn't in hand | Same |

## Pilot scope (enforced server-side)

On: one owner per workspace, invited adult clients, an approved daily metric set, a fixed weekly check-in with bounded answers, template-based coach feedback, versioned programmes, set-by-set workout logs, private progress reports.

Off by default (no tables expose them to users, or policies deny them): assistant coaches, free-text fields, custom metric definitions, CSV import, photos and media, live AI, wearables, self-service sign-up, client-to-coach payments.

The wider product spec asks for many of these. Each needs its own privacy and security review (P06, P07, P08, P17) before it is switched on.

## Layers

| Layer | Where | Notes |
| --- | --- | --- |
| UI | `app/` (React server and client components) | No data access in components; calls server actions |
| Business logic | `lib/domain/` | Pure functions: adherence, means, week boundaries |
| Data access | `lib/data/` | Typed adapters on the user's own Supabase session |
| Authentication | Supabase Auth via `@supabase/ssr` cookies | Verified on every protected request in middleware and server code |
| Authorisation | Postgres RLS + column grants + `security definer` functions with pinned `search_path` | The browser never supplies a role, tenant or email as authority |
| Privileged work | Separate server-only module, service role key | Only provisioning, webhooks and scheduled jobs. Never on a normal read or write path |
| Configuration | `lib/env.ts` | Startup fails on missing or mixed environment settings |

## Tenant model

- Every tenant-owned row carries `workspace_id`.
- Parents expose `unique (workspace_id, id)`. Children reference `(workspace_id, parent_id)` so a child can never point at another workspace's parent, even through a bug or a privileged client.
- Access is decided by an **active membership** in an **active workspace**, checked at request time. Removing or suspending someone takes effect on their next request.

## Open decisions for the founder

1. Approve this stack, or name an alternative.
2. Approve creating a private GitHub repository owned by the business.
3. Confirm the pilot's daily metric set: weight (optional), steps, sleep hours, energy 1–5, hunger 1–5.
4. Confirm the plan cap: Professional, £39/month, 30 client places, one owner, no assistant.
5. Name the technical lead and independent reviewer (launch plan page 3).
