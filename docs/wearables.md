# Wearable devices

How CoachMetric brings in readings from wearables, what is working today, and what still needs a provider's
approval or the phone app. Synthetic data only until the founder approves otherwise.

## Status at a glance

| Provider | How the client connects | Code | Tested against | Can real clients use it? |
| --- | --- | --- | --- | --- |
| WHOOP (API v2) | Sign in on the web (OAuth 2.0) | **Built end to end**: sign-in, token refresh, 30-day import, incremental sync, webhooks, corrections, deletions, revocation | A local stand-in that follows WHOOP's published API (`supabase/tests/e2e/stub-whoop.mjs`) | **Partly.** 20 Dec 2026: sign-in, token exchange, account link and the first import worked on staging with the founder's real WHOOP account and app. Still to confirm with live data: sleep, recovery and workout records (the test account had none in the last 30 days), token refresh after an hour, and a signed webhook from WHOOP. WHOOP's app approval is needed before inviting clients. |
| Oura (API v2) | Sign in on the web (OAuth 2.0) | Adapter written (OAuth, daily activity, readiness, sleep, signature check), switched off in the app | Unit tests on sample payloads only | No. Needs an Oura developer app, then end-to-end testing. Shows "Coming soon". |
| Garmin Connect (Health API) | Sign in on the web (OAuth 2.0 with PKCE) | Catalogue, consent and storage ready; no adapter yet | – | No. Garmin must approve the business (Connect Developer Program). Shows "Coming soon". |
| Fitbit via the Google Health API | Sign in with Google (OAuth 2.0) | Catalogue, consent and storage ready; no adapter yet | – | No. The scopes are Google "restricted" scopes, so the app needs Google's verification and a security assessment. The old Fitbit Web API is not used. Shows "Coming soon". |
| Apple Health (HealthKit) | CoachMetric iOS app | Server side ready: `POST /api/wearables/native/ingest` | Database tests | No. HealthKit is on-device only; needs the iOS app. Shows "Needs the CoachMetric phone app". |
| Android Health Connect | CoachMetric Android app | Server side ready: same ingest endpoint | Database tests | No. Needs the Android app. Shows "Needs the CoachMetric phone app". |

Nothing in the app pretends a connection worked. Providers without credentials say "Coming soon"; demo
connections are labelled "Demo" everywhere and cannot sync.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    C[Client: Connected devices, wizard, check-in autofill]
    K[Coach: Wearable insights, client Wearable analytics, check-in review]
  end
  subgraph Vercel["Next.js on Vercel (server only)"]
    A[Server actions\napp/actions/wearables.ts]
    CB[OAuth callback\n/api/wearables/:provider/callback]
    WH[Webhook\n/api/wearables/:provider/webhook]
    J[Daily sweep\n/api/jobs/wearables]
    N[Native ingest\n/api/wearables/native/ingest]
    E[Sync engine\nlib/wearables/engine.ts\nAES-256-GCM token sealing]
  end
  subgraph Supabase["Supabase Postgres (RLS)"]
    T[(wearable_connections\nwearable_credentials\nwearable_observations\nprefs, consents, runs,\nwebhook queue, errors,\nalert rules and states)]
  end
  P[(Provider APIs\nWHOOP, Oura, ...)]
  Phone[iOS / Android app\nHealthKit, Health Connect]

  C -- start / choices / sync now --> A
  A -- authorise redirect --> P
  P -- code + state --> CB --> E
  P -- signed event --> WH -- queue once --> T
  WH -- after response --> E
  J --> E
  E -- refresh, fetch window --> P
  E -- job functions (CRON_SECRET token) --> T
  Phone -- user token --> N --> T
  C & K -- row-level security --> T
```

- **Tokens** are sealed by the app server with AES-256-GCM (`WEARABLE_TOKEN_KEY`, bound to the connection id)
  before they reach the database, and kept in `wearable_credentials`, which no signed-in person can read. Only
  job functions guarded by the job token touch it. Tokens never reach the browser, browser storage or logs.
- **OAuth state** is random, kept as a SHA-256 digest on the connection row and in a sealed, httpOnly cookie
  scoped to `/api/wearables`, valid for 10 minutes and used once. A mismatch burns it.
- **Imports are idempotent**: (connection, provider record, measurement) is unique. A record received twice is
  stored once; a provider correction updates in place (older versions never replace newer ones); a provider
  deletion removes it. Values outside the measurement's range and measurements the client did not choose to
  import are refused by the database.
- **Time**: every reading keeps its instant, UTC offset, the client's time zone and the local date worked out
  from them (sleep belongs to the morning you wake up), so DST changes never move a day.
- **One provider per day**: if two devices report the same thing, the client's preferred source wins, then a
  fixed priority per category. Steps are never added across devices. Provider scores (recovery, readiness,
  strain) and HRV are never mixed across brands or methods in one series. Missing means no row; a genuine zero
  stays zero; "not scored yet" is stored as pending with no value.
- **Serverless-safe sync**: no long-running process. Webhooks are verified, queued (deduplicated by trace id)
  and processed after the response with `after()`; a daily cron sweeps due connections and retries queued
  events with exponential backoff (5 min doubling, capped at 12 h); clients can "Sync now" (throttled to once
  per 2 minutes). A DB lease stops two refreshes of the same token. On Vercel Pro, change the cron in
  `vercel.json` to hourly (`15 * * * *`).
- **Consent**: importing and sharing with the coach are separate choices per measurement, both recorded in
  `wearable_consents` with the notice version. The coach's read rule checks the client's current choice on
  every query, so withdrawing access applies on the coach's next page load. Clients can export or delete their
  device data, disconnect (revokes at the provider and destroys tokens), and erasure cascades everything.
- **Check-in**: device values are offered above the daily check-in for the client to review and add. Nothing is
  submitted automatically; a typed value is never overwritten unless the client chooses the device value;
  typing over an imported value makes it the client's own; every change is kept in
  `metric_observation_revisions`.
- **Coach alerts** are worked out from shared readings each time (rules in `lib/wearables/alerts.ts`, 28-day
  baselines, minimum coverage before anything is flagged). The database keeps only the coach's thresholds and
  what they marked reviewed or snoozed. Alerts are advisory: no diagnosis, no automatic programme changes.
- **AI**: no wearable data is sent to any AI service. The weekly draft summary is built by deterministic code.
  Do not add an AI step without confirming provider terms, client consent, contracts and data protection.

## Measurements by provider

✓ = supplied through the provider's API (or the phone's health store) and supported here. Only these are ever
shown for a provider.

| Measurement | WHOOP | Oura | Garmin | Fitbit (Google) | Apple Health | Health Connect |
| --- | --- | --- | --- | --- | --- | --- |
| Steps | | ✓ | ✓ | ✓ | ✓ | ✓ |
| Active / total calories | total | ✓ | ✓ | total | ✓ | ✓ |
| Walking distance, active minutes | | ✓ | ✓ | ✓ | distance | distance |
| Recovery score (WHOOP's own) | ✓ | | | | | |
| Readiness (Oura's own) | | ✓ | | | | |
| HRV (RMSSD) | ✓ | ✓ | ✓ | ✓ | | ✓ |
| HRV (SDNN) | | | | | ✓ | |
| Resting heart rate | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Respiratory rate | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Sleep total and stages | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Sleep efficiency | ✓ | ✓ | | | | |
| Workouts (duration, HR, energy) | ✓ | duration, energy | ✓ | ✓ | ✓ | ✓ |
| Strain (WHOOP's own) | ✓ | | | | | |
| Weight | ✓ | | ✓ | ✓ | ✓ | ✓ |
| Body fat | | | ✓ | ✓ | ✓ | ✓ |

The source of truth is `lib/wearables/catalogue.ts` (a unit test keeps it in step with the migration).
No location, GPS routes or medical records are requested from any provider.

## Environment variables

Add these in Vercel (Production; Preview only if you test there). Server-only: none are `NEXT_PUBLIC_`.

```
# Required for any wearable sync
WEARABLE_TOKEN_KEY=            # 32 random bytes, base64: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
CRON_SECRET=                   # already set for the email job; the wearable job uses the same token
# Only while rotating the token key (old key, so existing tokens still open)
WEARABLE_TOKEN_KEY_PREVIOUS=
# One pair per provider, from its developer portal. A provider without a pair shows "Coming soon".
WHOOP_CLIENT_ID=
WHOOP_CLIENT_SECRET=           # also the WHOOP webhook signing secret
OURA_CLIENT_ID=
OURA_CLIENT_SECRET=
GARMIN_CLIENT_ID=
GARMIN_CLIENT_SECRET=
GOOGLE_HEALTH_CLIENT_ID=
GOOGLE_HEALTH_CLIENT_SECRET=
# Never set outside local automated tests (refused unless APP_ENV=local and a loopback address)
WEARABLE_PROVIDER_BASE=
```

Wearable syncing can be paused for everyone with `update public.app_controls set wearables = false;`.

## Callback and webhook URLs

Use the app's own address (`APP_ORIGIN`). For staging:

| Provider | OAuth redirect (callback) URL | Webhook URL |
| --- | --- | --- |
| WHOOP | `https://coachmetric-staging.vercel.app/api/wearables/whoop/callback` | `https://coachmetric-staging.vercel.app/api/wearables/whoop/webhook` |
| Oura | `https://coachmetric-staging.vercel.app/api/wearables/oura/callback` | `https://coachmetric-staging.vercel.app/api/wearables/oura/webhook` (not switched on yet) |
| Garmin | `https://coachmetric-staging.vercel.app/api/wearables/garmin/callback` | set in Garmin's portal once approved |
| Google Health | `https://coachmetric-staging.vercel.app/api/wearables/google_health/callback` | project-level subscriber, set once approved |
| Apple Health, Health Connect | – (phone app posts to `/api/wearables/native/ingest`) | – |

For production, swap in the production domain. The redirect URL must match exactly, including `https` and no
trailing slash. Vercel Deployment Protection must leave the main address reachable (it does for staging today).

## Developer registration

### WHOOP (do this first)
1. Sign in at developer.whoop.com with a WHOOP account and create a Team, then an App.
2. Name: CoachMetric. Contact email, your privacy policy URL and logo.
3. Redirect URL: the WHOOP callback above.
4. Scopes: tick `read:recovery`, `read:cycles`, `read:sleep`, `read:workout`, `read:profile` (to link the
   account) and `read:body_measurement` (weight). Nothing else. `offline` (refresh tokens) is not a checkbox in
   the portal: CoachMetric asks for it at sign-in.
5. Webhooks: v2, URL above. WHOOP signs each event with the app's client secret.
6. Copy the Client ID and Client Secret (each from its own field; swapping them gives `invalid_client` at
   WHOOP's page or "unauthorised" in the logs after sign-in) into Vercel as `WHOOP_CLIENT_ID` / `WHOOP_CLIENT_SECRET`, add
   `WEARABLE_TOKEN_KEY`, redeploy.
7. Test with your own WHOOP account (Connected devices → WHOOP → Sign in with WHOOP). Check WHOOP's current limits on
   members for apps that are not yet approved, and apply for approval before inviting clients.

### Oura
Create an application at cloud.ouraring.com (API Applications). Redirect URI as above. Scopes: `daily`,
`heartrate`, `workout`, `session`, `personal`. Webhook subscriptions are created by API with the client id and
secret and must be renewed before they expire. Tell me when the app exists; the adapter is ready to switch on
after an end-to-end test.

### Garmin Connect
Apply to the Garmin Connect Developer Program (Health API) as a business. Approval is required; Garmin's tiers
differ in history and pull access, and fees apply from April 2027 for some tiers. Once approved: OAuth 2.0
with PKCE, push or ping/pull notifications, endpoint URLs above. Adapter to be built after approval.

### Fitbit via the Google Health API
Create a Google Cloud project, enable the Google Health API, configure the OAuth consent screen and request the
read-only scopes for activity and fitness, health metrics and measurements, and sleep. These are restricted
scopes: Google verification and an annual third-party security assessment are needed before real users. The
Fitbit Web API is retired and is not used.

## Native apps (Apple Health, Health Connect)

Recommendation: wrap the existing app with **Capacitor** (keeps this codebase; a native plugin reads the health
store). React Native would mean rebuilding the screens.

- iOS: HealthKit entitlement, `NSHealthShareUsageDescription` text, read-only types (steps, active energy,
  sleep analysis, heart rate variability SDNN, resting heart rate, workouts, body mass, body fat). App Store
  review requires a privacy policy and a clear reason. Background delivery via `HKObserverQuery`.
- Android: Health Connect permissions declared in the manifest (read steps, sleep, heart rate variability,
  resting heart rate, exercise, weight, body fat), a privacy-policy activity, and Google Play's health apps
  declaration.
- The app signs in like the web app and posts batches to `POST /api/wearables/native/ingest` with the user's
  session token. The database checks it is the client's own phone connection and applies the same import,
  range and dedupe rules.

## Demo data

`supabase/demo/wearables-demo-seed.sql` (after `demo-seed.sql`) gives 24 demo clients 90 days of readings
across all six providers: improving and declining recovery, gaps, overlapping devices, expired / reconnect /
failing / permission-removed / disconnected connections, several time zones, some days confirmed into the
check-in and some kept as typed. Everything is `is_demo`, labelled "Demo" in the UI and skipped by sync.
`wearables-demo-remove.sql` takes it out. Both refuse to touch real connections.

## Tests

- `node --test lib/wearables/wearables.test.ts`: crypto (incl. the RFC 7636 PKCE vector), DST, catalogue vs
  migration, WHOOP and Oura normalisation, webhook signatures, retries, source resolution, weekly figures,
  alerts, token refresh.
- `supabase/tests/wearables.test.mjs` (in `npm run db:test`): token isolation, job token, OAuth state once,
  idempotent import and corrections, unimported/out-of-range refusals, zero vs pending, coach sharing and
  immediate withdrawal, cross-tenant isolation, aal1 owners, check-in confirmation and revisions, native ingest,
  webhook queue, backoff, alert permissions, export without tokens, disconnect/delete/erasure.
- `supabase/tests/e2e/run-wearables.mjs` with `stub-whoop.mjs`: the full wizard in a browser, sealed tokens,
  no duplicates on re-sync, autofill, coach insights and analytics, withdrawal, other-tenant 404, signed and
  unsigned webhooks, replay, cron auth, disconnect revoking at the provider, accessibility (axe).

Local run: start the stand-in with `node supabase/tests/e2e/stub-whoop.mjs`, start the app with
`WHOOP_CLIENT_ID=stub-client-id WHOOP_CLIENT_SECRET=stub-secret-value WEARABLE_PROVIDER_BASE=http://127.0.0.1:54340`
plus a `WEARABLE_TOKEN_KEY` and `CRON_SECRET` (add the job token digest to `cm_e2e`, as in the DB tests), then run
the suite after `reset.sh`.

## Deploying

1. Run paste file `25-wearables.sql` in the Supabase SQL editor (migration 0032).
2. Merge the pull request. The daily cron `/api/jobs/wearables` (05:15 UTC) is added by `vercel.json`.
3. Optional now, needed before WHOOP testing: add `WEARABLE_TOKEN_KEY`, `WHOOP_CLIENT_ID`,
   `WHOOP_CLIENT_SECRET` in Vercel and redeploy.
4. Optional for demos: run `wearables-demo-seed.sql` in the SQL editor.

## Outstanding

- WHOOP developer app and one successful test with a real WHOOP account (founder).
- Oura application; Garmin program approval; Google verification for the Health API (founder).
- iOS and Android apps for Apple Health and Health Connect (separate project).
- Vercel Pro for hourly syncs (Hobby allows daily crons only; webhooks and "Sync now" still work).
- Privacy notice update for wearable data (special category health data: explicit consent is the basis
  recorded here) and DPIA, then sign-off by the privacy specialist.
