-- CoachMetric core schema (P02). Pilot scope only.
-- Assumes Supabase-provided objects: auth.users, auth.uid(), auth.jwt(),
-- roles anon, authenticated, service_role.
-- Default deny: RLS is enabled on every table and access is granted in the next migration.

-- Uses only built-in functions (gen_random_uuid, sha256) so no extension schema is needed.

create schema if not exists app;
revoke all on schema app from public;

-- ---------- enums ----------
create type public.workspace_status as enum ('active', 'suspended', 'closed');
create type public.member_role as enum ('owner', 'assistant', 'client');
create type public.member_status as enum ('active', 'suspended', 'removed');
create type public.unit_system as enum ('metric', 'imperial');
create type public.plan_code as enum ('starter', 'professional', 'business');
create type public.subscription_status as enum ('none', 'incomplete', 'trialing', 'active', 'past_due', 'canceled');

-- ---------- global ----------
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  granted_at timestamptz not null default now()
);

create table public.plans (
  code public.plan_code primary key,
  name text not null,
  monthly_price_pence integer not null check (monthly_price_pence >= 0),
  client_places integer not null check (client_places > 0),
  assistant_seats integer not null default 0,
  enabled boolean not null default false
);

-- Approved daily metrics. Not editable by coaches in the pilot.
create table public.metric_definitions (
  key text primary key check (key ~ '^[a-z_]{2,32}$'),
  label text not null,
  unit text,
  min_value numeric not null,
  max_value numeric not null,
  step numeric not null,
  sensitive boolean not null default false,
  check (min_value < max_value)
);

-- Fixed weekly questionnaire, versioned. Old versions stay for history.
create table public.questionnaires (
  id uuid primary key default gen_random_uuid(),
  version integer not null unique,
  published_at timestamptz not null default now()
);
create table public.questionnaire_questions (
  questionnaire_id uuid not null references public.questionnaires (id),
  key text not null check (key ~ '^[a-z_]{2,32}$'),
  position smallint not null,
  prompt text not null,
  primary key (questionnaire_id, key),
  unique (questionnaire_id, position)
);
create table public.questionnaire_options (
  questionnaire_id uuid not null,
  question_key text not null,
  key text not null check (key ~ '^[a-z0-9_]{1,32}$'),
  position smallint not null,
  label text not null,
  primary key (questionnaire_id, question_key, key),
  foreign key (questionnaire_id, question_key) references public.questionnaire_questions (questionnaire_id, key)
);

-- ---------- tenants ----------
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  status public.workspace_status not null default 'active',
  time_zone text not null default 'Europe/London',
  units public.unit_system not null default 'metric',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.workspace_subscriptions (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  plan public.plan_code not null default 'professional' references public.plans (code),
  status public.subscription_status not null default 'none',
  provider_customer_ref text,
  provider_subscription_ref text,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

-- Webhook replay protection. Service role only.
create table public.billing_events (
  provider_event_id text primary key,
  type text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id),
  user_id uuid not null references auth.users (id),
  role public.member_role not null,
  status public.member_status not null default 'active',
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  version integer not null default 1,
  unique (workspace_id, id)
);
-- One non-removed membership per person per workspace.
create unique index memberships_one_live_per_user on public.memberships (workspace_id, user_id) where status <> 'removed';
-- One owner per workspace in the pilot.
create unique index memberships_one_owner on public.memberships (workspace_id) where role = 'owner' and status <> 'removed';
create index memberships_user on public.memberships (user_id) where status = 'active';

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id),
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role public.member_role not null default 'client' check (role = 'client'),
  token_digest bytea not null unique,
  invited_by uuid not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  consumed_by uuid references auth.users (id),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, invited_by) references public.memberships (workspace_id, id),
  check (expires_at > created_at)
);
-- One open invitation per address per workspace; resending replaces it.
create unique index invitations_one_open on public.invitations (workspace_id, email) where consumed_at is null and revoked_at is null;

create table public.client_profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  membership_id uuid not null,
  display_name text not null check (char_length(display_name) between 1 and 80),
  goal text not null default 'general_fitness' check (goal in ('lose_fat', 'build_muscle', 'get_stronger', 'general_fitness', 'event_prep')),
  adult_declared_at timestamptz not null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  version integer not null default 1,
  unique (workspace_id, id),
  unique (membership_id),
  foreign key (workspace_id, membership_id) references public.memberships (workspace_id, id)
);

-- Append-only history of notice acceptance and optional-purpose choices.
create table public.consent_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  client_id uuid not null,
  purpose text not null check (purpose in ('service_terms', 'privacy_notice', 'adult_declaration', 'track_weight', 'reminders')),
  notice_version text not null check (char_length(notice_version) between 1 and 20),
  granted boolean not null,
  recorded_at timestamptz not null default now(),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id)
);
create index consent_events_client on public.consent_events (workspace_id, client_id, purpose, recorded_at desc);

create table public.client_metric_settings (
  workspace_id uuid not null,
  client_id uuid not null,
  metric_key text not null references public.metric_definitions (key),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, client_id, metric_key),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id)
);

-- One value per client, metric and local business date. Missing = no row; zero is a real 0.
create table public.metric_observations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  metric_key text not null references public.metric_definitions (key),
  local_date date not null,
  value numeric not null,
  recorded_at timestamptz not null default now(),
  version integer not null default 1,
  unique (client_id, metric_key, local_date),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id)
);
create index metric_observations_range on public.metric_observations (workspace_id, client_id, metric_key, local_date desc);

-- ---------- weekly check-ins ----------
create table public.weekly_checkins (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  questionnaire_id uuid not null references public.questionnaires (id),
  week_start date not null check (extract(isodow from week_start) = 1),
  submitted_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (client_id, week_start),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id)
);
create index weekly_checkins_queue on public.weekly_checkins (workspace_id, submitted_at);

-- Bounded answers only: each answer must be an option of the same questionnaire.
create table public.checkin_answers (
  workspace_id uuid not null,
  checkin_id uuid not null,
  questionnaire_id uuid not null,
  question_key text not null,
  option_key text not null,
  primary key (checkin_id, question_key),
  foreign key (workspace_id, checkin_id) references public.weekly_checkins (workspace_id, id) on delete cascade,
  foreign key (questionnaire_id, question_key, option_key) references public.questionnaire_options (questionnaire_id, question_key, key)
);

create table public.feedback_templates (
  id uuid primary key default gen_random_uuid(),
  grp text not null check (grp in ('encourage', 'adjust', 'support')),
  body text not null check (char_length(body) between 1 and 200),
  active boolean not null default true
);

create table public.checkin_reviews (
  checkin_id uuid primary key,
  workspace_id uuid not null,
  reviewer_id uuid not null,
  reviewed_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  unique (workspace_id, checkin_id),
  foreign key (workspace_id, checkin_id) references public.weekly_checkins (workspace_id, id),
  foreign key (workspace_id, reviewer_id) references public.memberships (workspace_id, id)
);

-- The template text is copied so later template edits never rewrite sent feedback.
create table public.checkin_review_items (
  workspace_id uuid not null,
  checkin_id uuid not null,
  position smallint not null check (position between 1 and 3),
  template_id uuid not null references public.feedback_templates (id),
  body_snapshot text not null,
  primary key (checkin_id, position),
  foreign key (workspace_id, checkin_id) references public.checkin_reviews (workspace_id, checkin_id) on delete cascade
);

-- ---------- training ----------
create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 60),
  muscle_group text not null check (muscle_group in ('chest', 'back', 'shoulders', 'arms', 'legs', 'core', 'cardio', 'mobility')),
  equipment text not null check (equipment in ('barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'other'))
);

create table public.programmes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id),
  name text not null check (char_length(name) between 1 and 80),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, id)
);

-- A published version is immutable. Editing creates a new version.
create table public.programme_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  programme_id uuid not null,
  version integer not null check (version > 0),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (programme_id, version),
  foreign key (workspace_id, programme_id) references public.programmes (workspace_id, id)
);

create table public.programme_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  version_id uuid not null,
  position smallint not null,
  name text not null check (char_length(name) between 1 and 40),
  unique (workspace_id, id),
  unique (version_id, position),
  foreign key (workspace_id, version_id) references public.programme_versions (workspace_id, id)
);

create table public.session_exercises (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  session_id uuid not null,
  position smallint not null,
  exercise_id uuid not null references public.exercises (id),
  sets smallint not null check (sets between 1 and 10),
  rep_low smallint not null check (rep_low between 1 and 100),
  rep_high smallint not null check (rep_high between 1 and 100),
  start_kg numeric(6, 2) check (start_kg >= 0),
  unique (session_id, position),
  check (rep_low <= rep_high),
  foreign key (workspace_id, session_id) references public.programme_sessions (workspace_id, id)
);

create table public.programme_assignments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  version_id uuid not null,
  starts_on date not null,
  ends_on date,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id),
  foreign key (workspace_id, version_id) references public.programme_versions (workspace_id, id)
);
create unique index programme_assignments_one_open on public.programme_assignments (client_id) where ends_on is null;

create table public.workout_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  version_id uuid not null,
  session_id uuid not null,
  local_date date not null,
  completed_at timestamptz not null default now(),
  client_request_id uuid not null,
  unique (workspace_id, id),
  unique (client_id, client_request_id),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id),
  foreign key (workspace_id, version_id) references public.programme_versions (workspace_id, id),
  foreign key (workspace_id, session_id) references public.programme_sessions (workspace_id, id)
);
create index workout_logs_history on public.workout_logs (workspace_id, client_id, local_date desc);

create table public.set_logs (
  workspace_id uuid not null,
  workout_id uuid not null,
  exercise_id uuid not null references public.exercises (id),
  set_number smallint not null check (set_number between 1 and 20),
  kg numeric(6, 2) not null check (kg >= 0 and kg <= 1000),
  reps smallint not null check (reps between 0 and 200),
  primary key (workout_id, exercise_id, set_number),
  foreign key (workspace_id, workout_id) references public.workout_logs (workspace_id, id) on delete cascade
);

-- ---------- notifications and audit ----------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  recipient_id uuid not null,
  kind text not null check (kind in ('checkin_submitted', 'feedback_sent', 'programme_assigned', 'reminder')),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  foreign key (workspace_id, recipient_id) references public.memberships (workspace_id, id)
);
create index notifications_inbox on public.notifications (recipient_id, created_at desc);

create table public.audit_log (
  id bigint generated always as identity primary key,
  workspace_id uuid,
  actor_user_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  at timestamptz not null default now()
);

-- ---------- RLS on, default deny ----------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
