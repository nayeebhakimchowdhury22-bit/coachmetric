# Stripe test billing (P09)

Date: 18 Dec 2026. Branch `feat/stripe-test-billing`. Local disposable Postgres 16, local PostgREST,
test gateway stub. No Stripe account was called; no money moved.

## What changed

- Migration 0008 (additive): subscription detail columns, unique customer/subscription refs, event
  outcomes, `billing_begin_event` / `billing_finish_event` / `billing_sync` /
  `billing_workspace_for_customer` (job-token protected), `checkout_on()`, checkout switch on.
- `/api/stripe/webhook`: raw-body signature check, live-mode events refused, current subscription fetched
  from Stripe, idempotent by event id, 500 on failure so Stripe retries.
- Billing tab for coaches: status, places, Stripe Checkout and customer portal (hosted by Stripe).
- Env: `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PROFESSIONAL`; test keys only (`sk_test_`/`rk_test_`).

## Evidence

| Check | Result |
| --- | --- |
| `npm test` | PASS 42/42 (8 webhook tests incl. signature over raw body, out-of-order, retry, live refusal) |
| `npm run db:test` | PASS 64/64 (9 billing tests: token, idempotency, incomplete keeps trial, price allowlist, customer isolation, past due + capacity, cancel, resubscribe, duplicate) |
| `npm run typecheck`, `npm run build` | PASS |
| `npm run check:secrets` | PASS, 110 files |
| Local browser run-through | PASS 24/24 |
| Billing page | Coach sees plan, places, pilot status and the return notice; a client gets Not found |
| Webhook without configuration | 503, no processing |

Mocked: Stripe API (fake subscription retrieval). Vendor-backed checks pending on staging: a test-card
checkout, a failed payment (card 4000 0000 0000 0341), cancellation in the portal, and a resent event.

## Open

- Over-capacity downgrade is not reachable (one plan); capacity checks already stop new clients.
- First live billing needs a separate audited decision; live keys are refused.
- Data export on cancellation: handled by request through the founder for now.

## Rollback

Vercel Instant Rollback; or `update public.app_controls set checkout = false`. Migration is additive.
