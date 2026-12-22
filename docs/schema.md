# Database schema (P02)

Migrations live in `supabase/migrations/` and run in filename order. They are additive: never edit one that has been applied anywhere; add a new file instead.

## Entity relationships

```mermaid
erDiagram
  workspaces ||--|| workspace_subscriptions : has
  plans ||--o{ workspace_subscriptions : priced_by
  workspaces ||--o{ memberships : has
  users ||--o{ memberships : holds
  workspaces ||--o{ invitations : issues
  memberships ||--o{ invitations : invited_by
  memberships ||--|| client_profiles : "client role"
  client_profiles ||--o{ consent_events : records
  client_profiles ||--o{ client_metric_settings : chooses
  metric_definitions ||--o{ client_metric_settings : for
  client_profiles ||--o{ metric_observations : logs
  metric_definitions ||--o{ metric_observations : of
  questionnaires ||--o{ questionnaire_questions : has
  questionnaire_questions ||--o{ questionnaire_options : offers
  client_profiles ||--o{ weekly_checkins : submits
  weekly_checkins ||--o{ checkin_answers : contains
  questionnaire_options ||--o{ checkin_answers : chosen
  weekly_checkins ||--o| checkin_reviews : reviewed_in
  checkin_reviews ||--o{ checkin_review_items : contains
  feedback_templates ||--o{ checkin_review_items : snapshot_of
  workspaces ||--o{ programmes : owns
  programmes ||--o{ programme_versions : versioned_as
  programme_versions ||--o{ programme_sessions : has
  programme_versions ||--o{ programme_days : scheduled_by
  programme_sessions ||--o{ programme_days : placed_on
  programme_sessions ||--o{ session_exercises : has
  exercises ||--o{ session_exercises : used_in
  client_profiles ||--o{ programme_assignments : given
  programme_versions ||--o{ programme_assignments : assigned
  client_profiles ||--o{ workout_logs : logs
  programme_sessions ||--o{ workout_logs : performed
  workout_logs ||--o{ set_logs : contains
  memberships ||--o{ notifications : receives
```

## Rules the schema enforces

| Rule | How |
| --- | --- |
| Every tenant row belongs to one workspace | `workspace_id` on every tenant table |
| A child can't point at another workspace's parent | Composite foreign keys on `(workspace_id, parent_id)` against `unique (workspace_id, id)` |
| One live membership per person per workspace | Partial unique index where `status <> 'removed'` |
| One owner per workspace (pilot) | Partial unique index on owner role |
| One value per client, metric and day | `unique (client_id, metric_key, local_date)`; updates bump `version` |
| Missing is not zero | Missing day = no row; `0` is stored as a value |
| One weekly check-in per client per week | `unique (client_id, week_start)`, week must start Monday |
| Answers are bounded choices | `checkin_answers` foreign key to `questionnaire_options` |
| Sent feedback never changes | Template text copied into `checkin_review_items.body_snapshot` |
| History survives programme edits | Published versions are frozen by trigger; workouts reference a version |
| Workout retries don't duplicate | `unique (client_id, client_request_id)` |
| Invitation tokens are never stored | Only the SHA-256 digest; owners can't read the digest column |
| Business dates follow the workspace time zone | `local_date` columns; `app.local_today(ws)` |

## Use of JSON

JSON appears only as the **input format** of three functions (`submit_weekly_checkin` answers, `log_workout` sets, and none in storage). It is unpacked into typed rows inside the function. No table stores JSON.

## Access model (P03)

See `supabase/migrations/20261218000002_access_rules.sql`. In short:

| Who | Can |
| --- | --- |
| Anonymous | Nothing |
| Client | Read and write their own measurements; submit their own check-ins and workouts; read their own feedback, programme and notifications; acknowledge feedback |
| Owner | Read everything in their own workspace; manage clients, invitations and programmes; review check-ins. Cannot write client measurements |
| Assistant | Nothing yet (pilot: disabled) |
| Platform admin | `platform_overview()` counts only. No row access |
| Suspended, removed, or suspended workspace | Nothing, from the next request |
