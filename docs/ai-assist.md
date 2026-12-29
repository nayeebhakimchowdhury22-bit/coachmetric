# AI-assisted coaching

Seven coach-only helpers, switched on per workspace in **Settings → AI assistance** (off by default). Clients
never see any of it. Nothing is sent to a client, and no programme is changed, without the coach pressing the
button that does it.

Every figure, flag and suggestion comes from fixed rules over the workspace's own records (`lib/ai/rules.ts`,
`lib/ai/compose.ts`, `lib/ai/ask.ts`). A language model is optional and only does two things: it words the weekly
summary and the reply drafts from facts the rules have already computed, and it can pick a question type from a
fixed list when the rules don't recognise the wording. Its output is checked before use (every number must appear
in the facts, cited facts must exist, no advice the rules forbid, length limits). If a check fails, or there is no
provider, the rules text is shown instead and labelled "Written from your records by fixed rules", with the reason
("AI wording not used: …").

## Status

| | Capability | Where | Works without a provider | With a provider |
|---|---|---|---|---|
| A | Weekly client summary | Client record (Overview), client preview drawer; nightly job | Yes: rules text, ≤120 words, win / change / ask / next, coverage, facts with links, earlier weeks, week so far, refresh, stale flag | Worded by the model, checked, falls back on any failure |
| B | Declining adherence | Today → Needs review; nightly job and Check now | Yes: training, check-ins, habits, logging, steps target; 14 vs 14 complete days; ≥4 opportunities; ≥20 points; fractions and % | Not used |
| C | Draft check-in reply | Check-in review → Personal note | Yes: rules drafts in four styles | Worded by the model, checked; client's first name added locally, never sent |
| D | Plateau | Client Training tab (Strength trend), Today → Needs review | Yes: ≥4 comparable sessions over ≥21 days, first-two vs last-two best working sets, maintenance and conflicts handled | Not used |
| E | Programme review | Client Training tab (Programme review) | Yes: up to 3 suggestions, observed / check / consider / assess, Open programme / Open weekly plan | Not used |
| F | Engagement | Today → Needs review | Yes: two overdue check-ins, quiet days, awaiting coach vs awaiting client, resolves when cleared, dismissal per occurrence | Not used |
| G | Questions | Clients → Ask about my clients; client record → Ask about this client | Yes: six question types from fixed rules, window / denominator / caveats / links, clarification for ambiguous names | The model can choose one of the same six types for wording the rules miss (names replaced by C1, C2… first) |

## Turning it on and off

- Per workspace: Settings → AI assistance → tick "Turn on AI assistance for this workspace" → Save. Untick to
  switch off. Off removes every entry point, the nightly job skips the workspace and no provider calls are made.
  Stored summaries and signals stay (owner-readable only) and come back if it is turned on again.
- Thresholds (Settings → AI assistance → Rules): adherence drop (20 points), minimum opportunities (4), plateau
  sessions (4) and span (21 days), quiet days (7), summary length (120 words). Changing one starts a new rule
  version; `ai_rule_history` keeps every version.

## Provider set-up (optional)

Server-side environment variables only, never in the browser:

| Variable | Value |
|---|---|
| `AI_PROVIDER` | `anthropic` to use a model; `none` or unset for rules only |
| `ANTHROPIC_API_KEY` | the API key (needed when `AI_PROVIDER=anthropic`) |
| `AI_MODEL` | optional, default `claude-opus-5-5` |
| `AI_TIMEOUT_MS` | optional, default 20000 (one retry) |
| `AI_DAILY_CALL_CAP` | optional, provider calls per workspace per day, default 300 |

Requests use the official SDK (`@anthropic-ai/sdk`), low effort, short outputs. They carry only pseudonymised
fact text: no names, emails, ids, links, free-text check-in answers or private notes. Another provider can be added
by implementing `AiProvider` in `lib/ai/provider.ts`.

## Scheduler

`/api/jobs/ai` (Vercel Cron, hourly at 45 minutes past, `CRON_SECRET` bearer like the other jobs). For each client in a
workspace with assistance on, it writes last week's summary once (never redoing a stored one) and refreshes the
flags. Once a client's week is written, later runs that week find nothing to do, so hourly runs cost nothing extra
and pick up each time zone's new week soon after it starts. Batches of five, stops at 45 s and leaves the rest for the next run. Logs counts only. Coaches can also
press **Check now** on Today.

## Database

Migration `20261218000037_ai_assist.sql` (paste file `30-ai-assist.sql`). Additive: tables `ai_settings`,
`ai_rule_history`, `ai_summaries`, `ai_signals`, `ai_events`, `ai_usage`; columns `review_drafts.note`,
`checkin_reviews.note`; owner-only read policies; writes only through functions that check the owner (with a
second factor) or the job token. `send_review` is unchanged; `send_review_with_note` is used only when assistance
is on. The client's data download gains `feedback_notes`. AI rows go when a client is erased (cascade);
`ai_events` keeps only the kind, client id and rule/model version.

Rollback (after turning it off everywhere):

```sql
drop function if exists public.send_review_with_note(uuid, uuid, integer), public.save_review_note(uuid, integer, text),
  public.job_ai_take_call(text, uuid, integer), public.job_ai_save(text, uuid, uuid, date, date, text, jsonb, text, text, text, integer, text, text[], jsonb),
  public.job_ai_bundle(text, uuid, date, date), public.job_ai_due(text, integer), public.ai_roster_facts(uuid, date, date),
  public.ai_client_bundle(uuid, date, date), app.ai_client_bundle(uuid, date, date), public.act_ai_signal(uuid, text, date),
  public.sync_ai_signals(uuid, uuid, text[], jsonb, integer), app.sync_ai_signals(uuid, uuid, text[], jsonb, integer),
  public.save_ai_summary(uuid, uuid, date, date, text, jsonb, text, text, text, integer, text),
  app.save_ai_summary(uuid, uuid, date, date, text, jsonb, text, text, text, integer, text, uuid),
  public.log_ai_event(uuid, text, uuid, text, text, integer), public.ai_record_usage(uuid, integer, integer, boolean),
  public.ai_take_call(uuid, integer), app.ai_take_call(uuid, integer), public.set_ai_settings(uuid, boolean, text, integer, integer, integer, integer, integer, integer),
  app.ai_on(uuid), app.ai_owner(uuid);
drop function app.client_export(uuid);
alter function app.client_export_v13(uuid) rename to client_export;
drop table if exists public.ai_usage, public.ai_events, public.ai_signals, public.ai_summaries, public.ai_rule_history, public.ai_settings;
alter table public.checkin_reviews drop column if exists note;
alter table public.review_drafts drop column if exists note;
```

Removing the notes columns deletes coach notes already sent; export them first if any were sent.

## Limitations

- No per-set effort (RPE/RIR) is logged, so plateau comparisons match the prescribed rep range and effort, not the
  effort actually reached.
- Cancelled sessions leave no record when the weekly plan changes, so they cannot be told apart from never planned;
  they are simply not counted. A session from yesterday not logged yet counts as pending, not missed.
- Programmes have no end date except an assignment's `ends_on`; "programme ending" uses that.
- Pain or injury is spotted only in the choices a client ticks (such as "Niggle or injury"), which are flagged for the
  coach and stop any training suggestion. Free-text answers are left out of what AI assistance reads altogether
  (migration 0052), so neither the rules nor a provider ever see them: the coach must read those answers themselves.
- Assistants have no access to any of this, as with the rest of the pilot.

## Tests

`lib/ai/*.test.ts` (rules, composition, verification, questions), `supabase/tests/ai.test.mjs` (database: access,
isolation, idempotence, dismissals, job token, cap, notes), `supabase/tests/e2e/run-ai.mjs` with
`seed-ai.mjs` and the local provider stand-in `stub-ai.mjs` (browser acceptance flow, provider failures, privacy of
provider requests).
