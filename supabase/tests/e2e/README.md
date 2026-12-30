# Local browser run-through (TEST ONLY)

Drives the real app in headless Chromium against the disposable local Postgres, with a local
PostgREST and a small stand-in for the Supabase gateway (`stub-auth.mjs`). Nothing here talks to
Supabase, staging or any real account. Every person and value is invented.

1. Start local Postgres (port 54329, socket `/tmp/pg`) as for `npm run db:test`.
2. Make a throwaway secret: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" > /tmp/e2e-secret`
3. Run PostgREST 12 with `db-uri = "postgres://authenticator@/cm_e2e?host=/tmp/pg&port=54329"`,
   `jwt-secret` = that secret, `server-port = 54330`.
4. `E2E_JWT_SECRET=$(cat /tmp/e2e-secret) node supabase/tests/e2e/stub-auth.mjs`
5. Build and start the app with `APP_ENV=local`, `APP_ORIGIN=http://localhost:3000`,
   `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` and any 20+ character publishable key placeholder.
6. `bash supabase/tests/e2e/reset.sh` (rebuilds `cm_e2e`, seeds people, writes `/tmp/e2e-sessions.json`).
7. `node supabase/tests/e2e/run.mjs` (needs `playwright` and `pg` resolvable).

What this does not prove: real Supabase sign-in emails, MFA enrolment and the sign-up hook. Those
are checked by hand on staging with `docs/staging-script-p05.md`.

## Whole-platform sweep

`run-sweep.mjs` opens every public, coach, client and founder page at 360, 390, 768, 1024 and 1440px in light
and dark (about 610 views). It fails on sideways scrolling, page or console errors, a missing h1, and any axe
WCAG 2.2 A/AA violation at 360 and 1440. `CATALOGUE_PACK=<folder>` loads the 1,500-movement catalogue first;
`SHOTS=<dir>` saves a screenshot of every view; `ONLY=<regex>` limits it to matching paths. Takes about 8 minutes.
- `run-password.mjs`: creating, using, changing and resetting a password, for coaches and clients, and staying signed in.
- `run-videos.mjs`: video check-in replies (fake camera). `stub-auth.mjs` also stands in for Storage, keeping files in `/tmp/e2e-storage`.
- `run-billing.mjs`: Pro and Elite, switching, a failed payment, cancelling and resubscribing. Start
  `stub-stripe.mjs` (with the same `STRIPE_WEBHOOK_SECRET`) and give the app and the script `CRON_SECRET`; the app
  also needs `STRIPE_API_BASE=http://127.0.0.1:54350`, a made-up `STRIPE_SECRET_KEY=sk_test_...`,
  `STRIPE_PRICE_PRO=price_StubPro` and `STRIPE_PRICE_ELITE=price_StubElite`.
- `run-templates.mjs`: the programme library (docs/programme-library.md). Reads every week of all 14 templates against
  the dataset, then customise, duplicate, assign, train (holds, cardio), later weeks, calendar and review. Needs `CATALOGUE_PACK`.
- `run-mobile.mjs`: the client portal below 768px: Today, the Daily log editors, device readings, earlier days, offline
  and failed saves, the workout screen from start to finish, Check-in, feedback and Progress, then widths from 320 to
  440px, light and dark, three brand colours, long names and larger text. `phone.mjs` holds the shared phone steps and
  `seed-mobile.mjs` the invented data. `SHOTS=<dir>` saves screenshots. Emulated Chromium, not a real phone.
- `run-landing-tour.mjs`: the public website: menus, hero steps, product tour, full-size view, pricing, FAQs, widths 360 to 1440.
- `run-demo.mjs`: booking a demo from the website: times on offer, a time that goes, both emails, diary links, a visitor abroad (same setup as run-emails.mjs).
- `run-emails.mjs`: emails about new messages, sent soon after and not while the conversation is open (setup in its header).
- `run-custom-forms.mjs`: the coach's own forms, free text answers and intake documents, including both emails (same setup as run-emails.mjs).
- `run-mfp.mjs`: MyFitnessPal import, its analytics, and the nutrition switch.
- `run-meal-plan.mjs`: Nutrition Planning, from the coach's meals to the client's daily answer and the weekly review.
- `run-new-version.mjs`: an open tab picks up a new release: it reloads on the next page change, or offers a refresh.
- `run-ease.mjs`: the builder's exercise search, a new coach's Get started list from sign-up to their first reply, and messages being on for a client who has just joined.
