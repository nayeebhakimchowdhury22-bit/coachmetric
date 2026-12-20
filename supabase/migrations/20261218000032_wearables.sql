-- Wearable devices (WHOOP first; Oura, Garmin, Google Health API for Fitbit, Apple Health and Android Health
-- Connect share the same tables).
--
--   * a client connects a device, chooses which measurements to import and, separately, which of those their
--     coach may see. Both choices are recorded as consent history and can be changed or withdrawn at any time;
--     the coach's read rule checks the current choice on every query, so a withdrawal applies immediately
--   * provider tokens never reach a browser or a client-readable table: they are encrypted by the app server
--     (AES-256-GCM, key outside the database) and stored in wearable_credentials, which no signed-in user can
--     read or write; only the server's job functions (job token, like the email job) touch it
--   * every imported reading keeps its provider, device, original value and unit, standardised value and unit,
--     instant, offset, local date, client time zone, sync time, provider record id and a quality status
--   * imports are idempotent: (connection, provider record, measurement) is unique, so a record received twice
--     is stored once, and a provider correction updates it in place; a provider deletion removes it
--   * wearable readings live beside, never inside, the daily check-in. The client confirms imported values
--     before they become check-in entries (confirm_wearable_values); a manual entry is never overwritten
--     without the client choosing to, and every change to a check-in entry is kept in a revision history
--   * nothing here diagnoses or changes programmes. Coach alerts are worked out by the app from the shared
--     readings; the database keeps only the coach's own rule settings and what they marked reviewed or snoozed
--   * erasing a client removes all of it (on delete cascade); app_controls.wearables pauses every sync

alter table public.app_controls add column wearables boolean not null default true;
alter table public.app_controls add column wearable_retention_days integer not null default 730
  check (wearable_retention_days between 30 and 3650);

-- Providers and measurement types. Reference data, readable by any signed-in person.
create table public.wearable_providers (
  key text primary key check (key ~ '^[a-z_]{2,32}$'),
  label text not null,
  delivery text not null check (delivery in ('web_oauth', 'ios_app', 'android_app')),
  position smallint not null
);
insert into public.wearable_providers (key, label, delivery, position) values
  ('whoop', 'WHOOP', 'web_oauth', 1),
  ('oura', 'Oura Ring', 'web_oauth', 2),
  ('garmin', 'Garmin Connect', 'web_oauth', 3),
  ('google_health', 'Fitbit (Google Health)', 'web_oauth', 4),
  ('apple_health', 'Apple Health', 'ios_app', 5),
  ('health_connect', 'Health Connect', 'android_app', 6);

create table public.wearable_metric_types (
  key text primary key check (key ~ '^[a-z_]{2,32}$'),
  label text not null,
  category text not null check (category in ('activity', 'recovery', 'sleep', 'training', 'body')),
  unit text not null,
  -- daily: one value per day per provider; session: one per sleep or workout
  shape text not null check (shape in ('daily', 'session')),
  -- A provider's own score (recovery, readiness, strain). Never averaged or compared across providers.
  proprietary boolean not null default false,
  -- false when providers measure it differently (HRV: RMSSD vs SDNN, different windows).
  comparable boolean not null default true,
  min_value numeric not null,
  max_value numeric not null,
  -- The daily check-in measure it can fill in, and the factor from this unit to that one.
  checkin_metric text references public.metric_definitions (key),
  checkin_factor numeric,
  position smallint not null,
  check (min_value < max_value),
  check ((checkin_metric is null) = (checkin_factor is null))
);
insert into public.wearable_metric_types (key, label, category, unit, shape, proprietary, comparable, min_value, max_value, checkin_metric, checkin_factor, position) values
  ('steps', 'Daily steps', 'activity', 'steps', 'daily', false, true, 0, 150000, 'steps', 1, 1),
  ('active_energy', 'Active calories', 'activity', 'kcal', 'daily', false, true, 0, 10000, null, null, 2),
  ('total_energy', 'Total calories burned', 'activity', 'kcal', 'daily', false, true, 0, 15000, null, null, 3),
  ('walking_distance', 'Walking distance', 'activity', 'm', 'daily', false, true, 0, 200000, null, null, 4),
  ('active_minutes', 'Active minutes', 'activity', 'min', 'daily', false, true, 0, 1440, null, null, 5),
  ('exercise_minutes', 'Exercise duration', 'activity', 'min', 'daily', false, true, 0, 1440, null, null, 6),
  ('recovery_score', 'Recovery score', 'recovery', '%', 'daily', true, false, 0, 100, null, null, 10),
  ('readiness_score', 'Training readiness', 'recovery', 'score', 'daily', true, false, 0, 100, null, null, 11),
  ('hrv_rmssd', 'Heart rate variability (RMSSD)', 'recovery', 'ms', 'daily', false, false, 1, 300, null, null, 12),
  ('hrv_sdnn', 'Heart rate variability (SDNN)', 'recovery', 'ms', 'daily', false, false, 1, 300, null, null, 13),
  ('resting_hr', 'Resting heart rate', 'recovery', 'bpm', 'daily', false, true, 25, 150, null, null, 14),
  ('respiratory_rate', 'Respiratory rate', 'recovery', 'breaths/min', 'daily', false, true, 4, 40, null, null, 15),
  ('sleep_total', 'Total sleep', 'sleep', 'min', 'session', false, true, 0, 1440, 'sleep_hours', 0.0166666666666667, 20),
  ('sleep_efficiency', 'Sleep efficiency', 'sleep', '%', 'session', false, true, 0, 100, null, null, 21),
  ('sleep_rem', 'REM sleep', 'sleep', 'min', 'session', false, true, 0, 1440, null, null, 22),
  ('sleep_deep', 'Deep sleep', 'sleep', 'min', 'session', false, true, 0, 1440, null, null, 23),
  ('sleep_light', 'Light sleep', 'sleep', 'min', 'session', false, true, 0, 1440, null, null, 24),
  ('sleep_awake', 'Awake time', 'sleep', 'min', 'session', false, true, 0, 1440, null, null, 25),
  ('sleep_consistency', 'Sleep consistency', 'sleep', '%', 'session', true, false, 0, 100, null, null, 26),
  ('sleep_nap', 'Naps', 'sleep', 'min', 'session', false, true, 0, 600, null, null, 27),
  ('workout_duration', 'Workout duration', 'training', 'min', 'session', false, true, 0, 1440, null, null, 30),
  ('workout_avg_hr', 'Average heart rate', 'training', 'bpm', 'session', false, true, 25, 250, null, null, 31),
  ('workout_max_hr', 'Maximum heart rate', 'training', 'bpm', 'session', false, true, 25, 250, null, null, 32),
  ('workout_energy', 'Workout energy', 'training', 'kcal', 'session', false, true, 0, 10000, null, null, 33),
  ('training_strain', 'Workout strain', 'training', 'score', 'session', true, false, 0, 21, null, null, 34),
  ('day_strain', 'Day strain', 'training', 'score', 'daily', true, false, 0, 21, null, null, 35),
  ('weight', 'Weight', 'body', 'kg', 'daily', false, true, 30, 300, 'weight', 1, 40),
  ('body_fat', 'Body fat', 'body', '%', 'daily', false, true, 2, 75, null, null, 41),
  ('lean_mass', 'Lean body mass', 'body', 'kg', 'daily', false, true, 10, 200, null, null, 42);

alter table public.wearable_providers enable row level security;
alter table public.wearable_metric_types enable row level security;
revoke all on public.wearable_providers, public.wearable_metric_types from public, anon, authenticated;
grant select on public.wearable_providers, public.wearable_metric_types to authenticated;
create policy readable on public.wearable_providers for select to authenticated using (true);
create policy readable on public.wearable_metric_types for select to authenticated using (true);

-- One connection per client and provider at a time. Disconnected rows stay as history (no tokens).
create table public.wearable_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  provider text not null references public.wearable_providers (key),
  status text not null default 'pending' check (status in (
    'pending', 'active', 'syncing', 'expired', 'reconnect_required', 'permission_required', 'sync_failed', 'disconnected')),
  provider_user_id text check (char_length(provider_user_id) <= 120),
  device_name text check (char_length(device_name) <= 80),
  granted_scopes text[] not null default '{}',
  time_zone text not null default 'Europe/London' check (char_length(time_zone) <= 64),
  is_demo boolean not null default false,
  -- The OAuth state for a connection in progress: a SHA-256 digest, used once, for ten minutes.
  pending_state bytea,
  pending_until timestamptz,
  created_at timestamptz not null default now(),
  connected_at timestamptz,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error text check (char_length(last_error) <= 60),
  failure_count integer not null default 0,
  next_sync_at timestamptz,
  backfilled_at timestamptz,
  disconnected_at timestamptz,
  unique (workspace_id, id),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create unique index wearable_connections_live on public.wearable_connections (client_id, provider) where status <> 'disconnected';
create index wearable_connections_provider_user on public.wearable_connections (provider, provider_user_id) where status <> 'disconnected';
create index wearable_connections_due on public.wearable_connections (next_sync_at) where status in ('active', 'sync_failed', 'syncing');

-- Encrypted tokens. Nobody signed in can see or change this table, not even the client.
create table public.wearable_credentials (
  connection_id uuid primary key references public.wearable_connections (id) on delete cascade,
  access_enc text not null check (char_length(access_enc) <= 8000),
  refresh_enc text check (char_length(refresh_enc) <= 8000),
  expires_at timestamptz,
  key_id text not null check (char_length(key_id) <= 20),
  lease_until timestamptz,
  updated_at timestamptz not null default now()
);

-- What the client imports, what their coach may see, and the preferred source when two devices overlap.
create table public.wearable_metric_prefs (
  workspace_id uuid not null,
  client_id uuid not null,
  metric_key text not null references public.wearable_metric_types (key),
  import_on boolean not null default false,
  share_on boolean not null default false,
  preferred_provider text references public.wearable_providers (key),
  updated_at timestamptz not null default now(),
  primary key (client_id, metric_key),
  check (import_on or not share_on),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);

create table public.wearable_consents (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  client_id uuid not null,
  provider text references public.wearable_providers (key),
  purpose text not null check (purpose in ('connect', 'import', 'share_with_coach', 'disconnect', 'delete_data')),
  metric_key text references public.wearable_metric_types (key),
  granted boolean not null,
  notice_version text not null check (char_length(notice_version) between 1 and 20),
  recorded_at timestamptz not null default now(),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create index wearable_consents_client on public.wearable_consents (client_id, recorded_at desc);

create table public.wearable_observations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  connection_id uuid not null references public.wearable_connections (id) on delete cascade,
  provider text not null references public.wearable_providers (key),
  source_device text check (char_length(source_device) <= 80),
  metric_key text not null references public.wearable_metric_types (key),
  original_value numeric,
  original_unit text check (char_length(original_unit) <= 20),
  value numeric,
  unit text not null check (char_length(unit) <= 20),
  measured_at timestamptz not null,
  measured_end timestamptz,
  utc_offset_minutes smallint check (utc_offset_minutes between -840 and 840),
  client_time_zone text not null check (char_length(client_time_zone) <= 64),
  local_date date not null,
  synced_at timestamptz not null default now(),
  provider_record_id text not null check (char_length(provider_record_id) between 1 and 200),
  provider_updated_at timestamptz,
  -- valid: a real reading. pending: the provider has not scored it yet. unscorable: worn but no score.
  -- calibrating: the provider says its baseline is still forming. Missing data is simply no row.
  quality text not null default 'valid' check (quality in ('valid', 'pending', 'unscorable', 'calibrating')),
  -- Session detail with no location: workout type, heart-rate zone minutes, nap flag. Small by design.
  details jsonb check (details is null or (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 2000)),
  is_demo boolean not null default false,
  unique (connection_id, provider_record_id, metric_key),
  check (value is not null or quality in ('pending', 'unscorable')),
  check (measured_end is null or measured_end >= measured_at),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create index wearable_observations_client_day on public.wearable_observations (client_id, local_date, metric_key);
create index wearable_observations_ws_day on public.wearable_observations (workspace_id, local_date);

create table public.wearable_sync_runs (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  client_id uuid not null,
  connection_id uuid not null references public.wearable_connections (id) on delete cascade,
  trigger text not null check (trigger in ('initial', 'scheduled', 'manual', 'webhook')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  outcome text not null default 'running' check (outcome in ('running', 'ok', 'partial', 'failed')),
  fetched integer not null default 0,
  written integer not null default 0,
  unchanged integer not null default 0,
  deleted integer not null default 0,
  error_code text check (char_length(error_code) <= 60),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create index wearable_sync_runs_conn on public.wearable_sync_runs (connection_id, started_at desc);

-- Signed webhook notifications, queued durably and worked off by the app. No health values are stored here.
create table public.wearable_webhook_events (
  id bigint generated always as identity primary key,
  provider text not null references public.wearable_providers (key),
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 200),
  provider_user_id text check (char_length(provider_user_id) <= 120),
  event_type text not null check (char_length(event_type) <= 60),
  object_id text check (char_length(object_id) <= 200),
  received_at timestamptz not null default now(),
  status text not null default 'queued' check (status in ('queued', 'done', 'ignored', 'failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text check (char_length(last_error) <= 60),
  unique (provider, dedupe_key)
);
create index wearable_webhook_events_queue on public.wearable_webhook_events (next_attempt_at) where status = 'queued';

-- Integration errors: codes only, never tokens, bodies or health values.
create table public.wearable_errors (
  id bigint generated always as identity primary key,
  connection_id uuid references public.wearable_connections (id) on delete cascade,
  provider text not null references public.wearable_providers (key),
  stage text not null check (char_length(stage) <= 40),
  code text not null check (char_length(code) <= 60),
  http_status integer,
  at timestamptz not null default now()
);

-- Coach alert rules (per workspace) and what the coach did with an alert. The alerts themselves are worked
-- out from shared readings every time, so a withdrawn permission also withdraws the alert.
create table public.wearable_alert_rules (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  rule text not null check (rule in ('missed_steps', 'sleep_decline', 'recovery_decline', 'resting_hr_change',
    'hrv_change', 'training_drop', 'missing_data', 'sync_failed')),
  enabled boolean not null default true,
  threshold numeric not null check (threshold > 0 and threshold <= 1000),
  days integer not null check (days between 1 and 60),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, rule)
);
create table public.wearable_alert_states (
  workspace_id uuid not null,
  client_id uuid not null,
  fingerprint text not null check (char_length(fingerprint) between 1 and 120),
  rule text not null,
  status text not null check (status in ('reviewed', 'snoozed')),
  snoozed_until date,
  acted_at timestamptz not null default now(),
  primary key (client_id, fingerprint),
  check (status <> 'snoozed' or snoozed_until is not null),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);

-- Daily check-in entries now say where they came from, and every change is kept.
alter table public.metric_observations
  add column source text not null default 'manual' check (source in ('manual', 'wearable')),
  add column source_provider text references public.wearable_providers (key),
  add column source_observation uuid,
  add constraint metric_observations_source_pair check ((source = 'wearable') = (source_provider is not null));

create table public.metric_observation_revisions (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  client_id uuid not null,
  metric_key text not null,
  local_date date not null,
  old_value numeric,
  new_value numeric,
  old_source text,
  new_source text,
  changed_at timestamptz not null default now(),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create index metric_observation_revisions_client on public.metric_observation_revisions (client_id, local_date);

-- A value typed over an imported one becomes the client's own entry.
create function app.observation_source() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.value is distinct from old.value and new.source_observation is not distinct from old.source_observation then
    new.source := 'manual'; new.source_provider := null; new.source_observation := null;
  end if;
  return new;
end $$;
create trigger observation_source before update on public.metric_observations
  for each row execute function app.observation_source();

create function app.observation_revision() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    insert into public.metric_observation_revisions (workspace_id, client_id, metric_key, local_date, old_value, new_value, old_source, new_source)
      values (old.workspace_id, old.client_id, old.metric_key, old.local_date, old.value, null, old.source, null);
    return old;
  end if;
  if new.value is distinct from old.value or new.source is distinct from old.source then
    insert into public.metric_observation_revisions (workspace_id, client_id, metric_key, local_date, old_value, new_value, old_source, new_source)
      values (new.workspace_id, new.client_id, new.metric_key, new.local_date, old.value, new.value, old.source, new.source);
  end if;
  return new;
end $$;
create trigger observation_revision after update or delete on public.metric_observations
  for each row execute function app.observation_revision();

-- Read rules -----------------------------------------------------------------------------------------------

-- The coach sees a measurement only while the client shares it. Checked on every read.
create function app.wearable_shared(client uuid, metric text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.wearable_metric_prefs p where p.client_id = client and p.metric_key = metric and p.share_on)
$$;
create function app.wearable_shares_any(client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.wearable_metric_prefs p where p.client_id = client and p.share_on)
$$;
revoke all on function app.wearable_shared(uuid, text), app.wearable_shares_any(uuid) from public, anon;
grant execute on function app.wearable_shared(uuid, text), app.wearable_shares_any(uuid) to authenticated;

alter table public.wearable_connections enable row level security;
alter table public.wearable_credentials enable row level security;
alter table public.wearable_metric_prefs enable row level security;
alter table public.wearable_consents enable row level security;
alter table public.wearable_observations enable row level security;
alter table public.wearable_sync_runs enable row level security;
alter table public.wearable_webhook_events enable row level security;
alter table public.wearable_errors enable row level security;
alter table public.wearable_alert_rules enable row level security;
alter table public.wearable_alert_states enable row level security;
alter table public.metric_observation_revisions enable row level security;
revoke all on public.wearable_connections, public.wearable_credentials, public.wearable_metric_prefs, public.wearable_consents,
  public.wearable_observations, public.wearable_sync_runs, public.wearable_webhook_events, public.wearable_errors,
  public.wearable_alert_rules, public.wearable_alert_states, public.metric_observation_revisions from public, anon, authenticated;

-- Connection rows carry no tokens; the pending OAuth state is never readable.
grant select (id, workspace_id, client_id, provider, status, provider_user_id, device_name, granted_scopes, time_zone, is_demo,
  created_at, connected_at, last_attempt_at, last_success_at, last_error, failure_count, next_sync_at, backfilled_at, disconnected_at)
  on public.wearable_connections to authenticated;
create policy self_or_sharing_coach on public.wearable_connections for select to authenticated using (
  (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r)
  or (workspace_id in (select app.owned_workspaces()) and app.wearable_shares_any(client_id)));

grant select on public.wearable_metric_prefs to authenticated;
create policy self_or_owner on public.wearable_metric_prefs for select to authenticated using (
  (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r)
  or workspace_id in (select app.owned_workspaces()));

grant select on public.wearable_consents to authenticated;
create policy self_or_owner on public.wearable_consents for select to authenticated using (
  (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r)
  or workspace_id in (select app.owned_workspaces()));

grant select on public.wearable_observations to authenticated;
create policy self_or_shared on public.wearable_observations for select to authenticated using (
  (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r)
  or (workspace_id in (select app.owned_workspaces()) and app.wearable_shared(client_id, metric_key)));

grant select on public.wearable_sync_runs to authenticated;
create policy self_or_sharing_coach on public.wearable_sync_runs for select to authenticated using (
  (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r)
  or (workspace_id in (select app.owned_workspaces()) and app.wearable_shares_any(client_id)));

grant select on public.wearable_alert_rules, public.wearable_alert_states to authenticated;
create policy owner_read on public.wearable_alert_rules for select to authenticated using (workspace_id in (select app.owned_workspaces()));
create policy owner_read on public.wearable_alert_states for select to authenticated using (workspace_id in (select app.owned_workspaces()));

grant select on public.metric_observation_revisions to authenticated;
create policy self_or_owner on public.metric_observation_revisions for select to authenticated using (
  (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r)
  or workspace_id in (select app.owned_workspaces()));

-- Readings for charts and dashboards in one compact answer (row-level security applies: invoker rights).
-- Each element: [client, date, metric, provider, value, quality, observation id, measured_at, measured_end, details].
create function public.wearable_series(ws uuid, client uuid, from_d date, to_d date, metrics text[])
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(o.client_id, o.local_date, o.metric_key, o.provider, o.value, o.quality, o.id,
           o.measured_at, o.measured_end, o.details, o.is_demo) order by o.local_date, o.client_id), '[]'::jsonb)
    from public.wearable_observations o
   where o.workspace_id = ws and (client is null or o.client_id = client)
     and o.local_date between from_d and to_d and to_d - from_d <= 400
     and (metrics is null or o.metric_key = any (metrics))
$$;
revoke all on function public.wearable_series(uuid, uuid, date, date, text[]) from public, anon;
grant execute on function public.wearable_series(uuid, uuid, date, date, text[]) to authenticated;

-- Client functions ------------------------------------------------------------------------------------------

create function app.wearable_notice(v text) returns text language sql immutable set search_path = '' as $$
  select left(coalesce(nullif(btrim(v), ''), 'unknown'), 20)
$$;

-- Records choices for the metrics named, with a consent entry for each change. Sharing needs importing.
create function app.wearable_set_prefs(ws uuid, me uuid, provider text, prefs jsonb, notice text)
returns integer language plpgsql security definer set search_path = '' as $$
declare p jsonb; cur public.wearable_metric_prefs; imp boolean; shr boolean; pref text; n integer := 0;
begin
  if jsonb_typeof(prefs) <> 'array' or jsonb_array_length(prefs) > 60 then raise exception 'prefs_invalid' using errcode = 'P0001'; end if;
  for p in select * from jsonb_array_elements(prefs) loop
    if not exists (select 1 from public.wearable_metric_types t where t.key = p ->> 'metric') then
      raise exception 'metric_invalid' using errcode = 'P0001';
    end if;
    select * into cur from public.wearable_metric_prefs x where x.client_id = me and x.metric_key = p ->> 'metric' for update;
    imp := coalesce((p ->> 'import')::boolean, cur.import_on, false);
    shr := coalesce((p ->> 'share')::boolean, cur.share_on, false) and imp;
    pref := case when p ? 'preferred' then nullif(p ->> 'preferred', '') else cur.preferred_provider end;
    if pref is not null and not exists (select 1 from public.wearable_providers w where w.key = pref) then
      raise exception 'provider_invalid' using errcode = 'P0001';
    end if;
    insert into public.wearable_metric_prefs (workspace_id, client_id, metric_key, import_on, share_on, preferred_provider, updated_at)
      values (ws, me, p ->> 'metric', imp, shr, pref, now())
      on conflict (client_id, metric_key) do update set import_on = excluded.import_on, share_on = excluded.share_on,
        preferred_provider = excluded.preferred_provider, updated_at = now();
    if imp is distinct from coalesce(cur.import_on, false) then
      insert into public.wearable_consents (workspace_id, client_id, provider, purpose, metric_key, granted, notice_version)
        values (ws, me, provider, 'import', p ->> 'metric', imp, notice);
    end if;
    if shr is distinct from coalesce(cur.share_on, false) then
      insert into public.wearable_consents (workspace_id, client_id, provider, purpose, metric_key, granted, notice_version)
        values (ws, me, provider, 'share_with_coach', p ->> 'metric', shr, notice);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.wearable_set_prefs(uuid, uuid, text, jsonb, text) from public, anon, authenticated;

-- Wizard steps 4 and 5 plus the start of step 3: the choices are saved and a one-time OAuth state is
-- attached to the (new or existing) connection. The server keeps the state itself in a sealed cookie.
create function public.wearable_begin(ws uuid, p_provider text, prefs jsonb, state_digest bytea, notice_version text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); conn uuid; tz text; notice text := app.wearable_notice(notice_version);
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if not app.control_on('wearables') then raise exception 'wearables_paused' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.wearable_providers where key = p_provider) then raise exception 'provider_invalid' using errcode = 'P0001'; end if;
  if state_digest is not null and octet_length(state_digest) <> 32 then raise exception 'state_invalid' using errcode = 'P0001'; end if;
  perform app.rate_limit('wearable_begin:' || me, 20, 3600);
  select w.time_zone into tz from public.workspaces w where w.id = ws;
  select c.id into conn from public.wearable_connections c where c.client_id = me and c.provider = p_provider and c.status <> 'disconnected';
  if conn is null then
    insert into public.wearable_connections (workspace_id, client_id, provider, status, time_zone)
      values (ws, me, p_provider, 'pending', tz) returning id into conn;
  end if;
  update public.wearable_connections set pending_state = state_digest,
         pending_until = case when state_digest is null then null else now() + interval '10 minutes' end
   where id = conn;
  perform app.wearable_set_prefs(ws, me, p_provider, coalesce(prefs, '[]'::jsonb), notice);
  insert into public.wearable_consents (workspace_id, client_id, provider, purpose, granted, notice_version)
    values (ws, me, p_provider, 'connect', true, notice);
  return conn;
end $$;
revoke all on function public.wearable_begin(uuid, text, jsonb, bytea, text) from public, anon;
grant execute on function public.wearable_begin(uuid, text, jsonb, bytea, text) to authenticated;

-- The OAuth callback: the returned state must match the one attached to this person's connection, once.
-- Returns the provider, or null when the state does not match.
create function public.wearable_consume_state(ws uuid, connection uuid, state_digest bytea)
returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); c public.wearable_connections;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into c from public.wearable_connections x where x.id = connection and x.client_id = me and x.workspace_id = ws for update;
  -- A mismatch burns the state too (returns null rather than raising, so the clearing is kept).
  if c.id is null or c.pending_state is null or c.pending_until < now() or c.pending_state <> state_digest then
    if c.id is not null then update public.wearable_connections set pending_state = null, pending_until = null where id = c.id; end if;
    return null;
  end if;
  update public.wearable_connections set pending_state = null, pending_until = null where id = c.id;
  return c.provider;
end $$;
revoke all on function public.wearable_consume_state(uuid, uuid, bytea) from public, anon;
grant execute on function public.wearable_consume_state(uuid, uuid, bytea) to authenticated;

create function public.save_wearable_prefs(ws uuid, prefs jsonb, notice_version text)
returns integer language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws);
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('wearable_prefs:' || me, 120, 3600);
  return app.wearable_set_prefs(ws, me, null, prefs, app.wearable_notice(notice_version));
end $$;
revoke all on function public.save_wearable_prefs(uuid, jsonb, text) from public, anon;
grant execute on function public.save_wearable_prefs(uuid, jsonb, text) to authenticated;

-- Disconnect: tokens are destroyed straight away. Imported readings stay unless the client asks to delete them.
-- The app revokes access at the provider first (best effort) using the stored token.
create function public.wearable_disconnect(ws uuid, connection uuid, delete_data boolean, notice_version text)
returns integer language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_client(ws); c public.wearable_connections; n integer := 0; notice text := app.wearable_notice(notice_version);
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into c from public.wearable_connections x where x.id = connection and x.client_id = me and x.workspace_id = ws for update;
  if c.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  delete from public.wearable_credentials where connection_id = c.id;
  update public.wearable_connections set status = 'disconnected', disconnected_at = coalesce(disconnected_at, now()),
         pending_state = null, pending_until = null, next_sync_at = null
   where id = c.id;
  insert into public.wearable_consents (workspace_id, client_id, provider, purpose, granted, notice_version)
    values (ws, me, c.provider, 'disconnect', false, notice);
  if coalesce(delete_data, false) then
    delete from public.wearable_observations where connection_id = c.id;
    get diagnostics n = row_count;
    insert into public.wearable_consents (workspace_id, client_id, provider, purpose, granted, notice_version)
      values (ws, me, c.provider, 'delete_data', false, notice);
  end if;
  return n;
end $$;
revoke all on function public.wearable_disconnect(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.wearable_disconnect(uuid, uuid, boolean, text) to authenticated;

-- Delete every imported reading (optionally one provider's). Check-in entries the client confirmed stay:
-- they are the client's own entries now and are deleted like any other entry.
create function public.delete_my_wearable_data(ws uuid, p_provider text, notice_version text)
returns integer language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_client(ws); n integer;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.wearable_observations where client_id = me and workspace_id = ws and (p_provider is null or provider = p_provider);
  get diagnostics n = row_count;
  delete from public.wearable_sync_runs where client_id = me and workspace_id = ws
    and connection_id in (select id from public.wearable_connections where client_id = me and status = 'disconnected'
                          and (p_provider is null or provider = p_provider));
  insert into public.wearable_consents (workspace_id, client_id, provider, purpose, granted, notice_version)
    values (ws, me, p_provider, 'delete_data', false, app.wearable_notice(notice_version));
  return n;
end $$;
revoke all on function public.delete_my_wearable_data(uuid, text, text) from public, anon;
grant execute on function public.delete_my_wearable_data(uuid, text, text) to authenticated;

-- The client confirms imported readings as daily check-in entries. Each item names an observation of theirs;
-- the value comes from that observation, never from the request. A manual entry is kept unless replace is set.
create function public.confirm_wearable_values(ws uuid, on_date date, items jsonb)
returns table (metric text, outcome text) language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); it jsonb; o public.wearable_observations; t public.wearable_metric_types;
        d public.metric_definitions; cur public.metric_observations; v numeric; today date := app.local_today(ws);
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if on_date is null or on_date > today or on_date < today - 30 then raise exception 'date_out_of_window' using errcode = '22008'; end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 10 then raise exception 'items_invalid' using errcode = 'P0001'; end if;
  for it in select * from jsonb_array_elements(items) loop
    select * into o from public.wearable_observations x where x.id = (it ->> 'observation')::uuid and x.client_id = me and x.workspace_id = ws;
    select * into t from public.wearable_metric_types x where x.key = o.metric_key;
    if o.id is null or t.checkin_metric is null or o.local_date <> on_date or o.quality not in ('valid', 'calibrating') or o.value is null then
      metric := coalesce(t.checkin_metric, it ->> 'observation'); outcome := 'skipped'; return next; continue;
    end if;
    select * into d from public.metric_definitions x where x.key = t.checkin_metric;
    if exists (select 1 from public.client_metric_settings s where s.client_id = me and s.metric_key = d.key and not s.enabled)
       or (d.key = 'weight' and not exists (select 1 from public.client_metric_settings s where s.client_id = me and s.metric_key = 'weight' and s.enabled)) then
      metric := d.key; outcome := 'metric_off'; return next; continue;
    end if;
    v := round(o.value * t.checkin_factor, case when d.key = 'steps' then 0 else 1 end);
    if v < d.min_value or v > d.max_value then metric := d.key; outcome := 'out_of_range'; return next; continue; end if;
    select * into cur from public.metric_observations x where x.client_id = me and x.metric_key = d.key and x.local_date = on_date for update;
    if cur.id is null then
      insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value, source, source_provider, source_observation)
        values (ws, me, d.key, on_date, v, 'wearable', o.provider, o.id);
      metric := d.key; outcome := 'saved';
    elsif cur.source = 'manual' and not coalesce((it ->> 'replace')::boolean, false) then
      metric := d.key; outcome := 'kept_manual';
    elsif cur.value = v and cur.source_observation is not distinct from o.id then
      metric := d.key; outcome := 'unchanged';
    else
      update public.metric_observations x set value = v, source = 'wearable', source_provider = o.provider, source_observation = o.id,
             raw_value = null, raw_unit = null
       where x.id = cur.id;
      metric := d.key; outcome := 'saved';
    end if;
    return next;
  end loop;
end $$;
revoke all on function public.confirm_wearable_values(uuid, date, jsonb) from public, anon;
grant execute on function public.confirm_wearable_values(uuid, date, jsonb) to authenticated;

-- Everything wearable about the caller, as one document (no tokens, no OAuth state).
create function public.export_my_wearable_data(ws uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_client(ws);
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('wearable_export:' || me, 10, 3600);
  return jsonb_build_object(
    'format', 'coachmetric-wearables-v1', 'exported_at', now(),
    'connections', (select coalesce(jsonb_agg(jsonb_build_object('provider', c.provider, 'status', c.status, 'device', c.device_name,
        'connected_at', c.connected_at, 'last_success_at', c.last_success_at, 'disconnected_at', c.disconnected_at, 'scopes', c.granted_scopes)
        order by c.created_at), '[]') from public.wearable_connections c where c.client_id = me),
    'preferences', (select coalesce(jsonb_agg(jsonb_build_object('metric', p.metric_key, 'import', p.import_on, 'share_with_coach', p.share_on,
        'preferred_source', p.preferred_provider) order by p.metric_key), '[]') from public.wearable_metric_prefs p where p.client_id = me),
    'consent_history', (select coalesce(jsonb_agg(jsonb_build_object('provider', k.provider, 'purpose', k.purpose, 'metric', k.metric_key,
        'granted', k.granted, 'notice_version', k.notice_version, 'recorded_at', k.recorded_at) order by k.id), '[]')
        from public.wearable_consents k where k.client_id = me),
    'observations', (select coalesce(jsonb_agg(jsonb_build_object('provider', o.provider, 'device', o.source_device, 'metric', o.metric_key,
        'original_value', o.original_value, 'original_unit', o.original_unit, 'value', o.value, 'unit', o.unit,
        'measured_at', o.measured_at, 'measured_end', o.measured_end, 'utc_offset_minutes', o.utc_offset_minutes,
        'time_zone', o.client_time_zone, 'local_date', o.local_date, 'synced_at', o.synced_at, 'provider_record_id', o.provider_record_id,
        'quality', o.quality, 'details', o.details) order by o.local_date, o.metric_key), '[]')
        from public.wearable_observations o where o.client_id = me),
    'sync_history', (select coalesce(jsonb_agg(jsonb_build_object('trigger', r.trigger, 'started_at', r.started_at, 'finished_at', r.finished_at,
        'outcome', r.outcome, 'written', r.written, 'error', r.error_code) order by r.id), '[]')
        from public.wearable_sync_runs r where r.client_id = me));
end $$;
revoke all on function public.export_my_wearable_data(uuid) from public, anon;
grant execute on function public.export_my_wearable_data(uuid) to authenticated;

-- Apple Health and Health Connect: the CoachMetric phone app reads the phone's store and sends readings here,
-- signed in as the client. Opening a connection marks it active straight away (there is no web OAuth step).
create function public.wearable_native_open(ws uuid, p_provider text, p_device text, p_time_zone text, prefs jsonb, notice_version text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); conn uuid; notice text := app.wearable_notice(notice_version);
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if not app.control_on('wearables') then raise exception 'wearables_paused' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.wearable_providers where key = p_provider and delivery in ('ios_app', 'android_app')) then
    raise exception 'provider_invalid' using errcode = 'P0001';
  end if;
  if p_time_zone is not null and not app.valid_time_zone(p_time_zone) then raise exception 'time_zone_invalid' using errcode = 'P0001'; end if;
  perform app.rate_limit('wearable_begin:' || me, 20, 3600);
  select c.id into conn from public.wearable_connections c where c.client_id = me and c.provider = p_provider and c.status <> 'disconnected';
  if conn is null then
    insert into public.wearable_connections (workspace_id, client_id, provider, status, device_name, time_zone, connected_at, next_sync_at)
      values (ws, me, p_provider, 'active', left(p_device, 80), coalesce(p_time_zone, (select time_zone from public.workspaces where id = ws)), now(), null)
      returning id into conn;
  else
    update public.wearable_connections set status = 'active', device_name = coalesce(left(p_device, 80), device_name),
           time_zone = coalesce(p_time_zone, time_zone), connected_at = coalesce(connected_at, now()) where id = conn;
  end if;
  perform app.wearable_set_prefs(ws, me, p_provider, coalesce(prefs, '[]'::jsonb), notice);
  insert into public.wearable_consents (workspace_id, client_id, provider, purpose, granted, notice_version)
    values (ws, me, p_provider, 'connect', true, notice);
  return conn;
end $$;
revoke all on function public.wearable_native_open(uuid, text, text, text, jsonb, text) from public, anon;
grant execute on function public.wearable_native_open(uuid, text, text, text, jsonb, text) to authenticated;

-- Shared upsert used by the phone app (as the client) and by the server's sync jobs. Only metrics the client
-- imports are kept; values outside a metric's range are refused; the same record twice is stored once.
create function app.wearable_upsert(c public.wearable_connections, rows jsonb)
returns table (written integer, unchanged integer, refused integer) language plpgsql security definer set search_path = '' as $$
declare r jsonb; t public.wearable_metric_types; v numeric; q text; w integer := 0; u integer := 0; f integer := 0; n integer;
begin
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) > 1000 then raise exception 'rows_invalid' using errcode = 'P0001'; end if;
  for r in select * from jsonb_array_elements(rows) loop
    select * into t from public.wearable_metric_types x where x.key = r ->> 'metric';
    q := coalesce(r ->> 'quality', 'valid');
    v := (r ->> 'value')::numeric;
    if t.key is null or q not in ('valid', 'pending', 'unscorable', 'calibrating')
       or (v is null and q not in ('pending', 'unscorable'))
       or (v is not null and (v < t.min_value or v > t.max_value))
       or coalesce(r ->> 'record', '') = '' or (r ->> 'at') is null or (r ->> 'date') is null
       or not exists (select 1 from public.wearable_metric_prefs p where p.client_id = c.client_id and p.metric_key = t.key and p.import_on) then
      f := f + 1; continue;
    end if;
    insert into public.wearable_observations as o (workspace_id, client_id, connection_id, provider, source_device, metric_key,
        original_value, original_unit, value, unit, measured_at, measured_end, utc_offset_minutes, client_time_zone, local_date,
        provider_record_id, provider_updated_at, quality, details, is_demo)
      values (c.workspace_id, c.client_id, c.id, c.provider, left(coalesce(r ->> 'device', c.device_name), 80), t.key,
        (r ->> 'original_value')::numeric, left(r ->> 'original_unit', 20), v, t.unit, (r ->> 'at')::timestamptz, (r ->> 'end')::timestamptz,
        (r ->> 'offset')::smallint, coalesce(left(r ->> 'tz', 64), c.time_zone), (r ->> 'date')::date,
        left(r ->> 'record', 200), (r ->> 'updated')::timestamptz, q, nullif(r -> 'details', 'null'::jsonb), c.is_demo)
      on conflict (connection_id, provider_record_id, metric_key) do update set
        value = excluded.value, original_value = excluded.original_value, original_unit = excluded.original_unit,
        measured_at = excluded.measured_at, measured_end = excluded.measured_end, utc_offset_minutes = excluded.utc_offset_minutes,
        client_time_zone = excluded.client_time_zone, local_date = excluded.local_date, quality = excluded.quality,
        details = excluded.details, source_device = excluded.source_device, provider_updated_at = excluded.provider_updated_at,
        synced_at = now()
      where (o.value, o.quality, o.measured_at, o.measured_end, o.local_date, o.details)
            is distinct from (excluded.value, excluded.quality, excluded.measured_at, excluded.measured_end, excluded.local_date, excluded.details)
        and (o.provider_updated_at is null or excluded.provider_updated_at is null or excluded.provider_updated_at >= o.provider_updated_at);
    get diagnostics n = row_count;
    if n > 0 then w := w + 1; else u := u + 1; end if;
  end loop;
  written := w; unchanged := u; refused := f; return next;
end $$;
revoke all on function app.wearable_upsert(public.wearable_connections, jsonb) from public, anon, authenticated;

create function public.wearable_native_ingest(ws uuid, connection uuid, rows jsonb, deleted text[])
returns table (written integer, unchanged integer, refused integer, removed integer) language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); c public.wearable_connections; r record; n integer := 0;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if not app.control_on('wearables') then raise exception 'wearables_paused' using errcode = 'P0001'; end if;
  select * into c from public.wearable_connections x where x.id = connection and x.client_id = me and x.workspace_id = ws and x.status = 'active';
  if c.id is null or c.provider not in ('apple_health', 'health_connect') then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform app.rate_limit('wearable_ingest:' || me, 240, 3600);
  select * into r from app.wearable_upsert(c, coalesce(rows, '[]'::jsonb));
  if deleted is not null and cardinality(deleted) between 1 and 500 then
    delete from public.wearable_observations where connection_id = c.id and provider_record_id = any (deleted);
    get diagnostics n = row_count;
  end if;
  update public.wearable_connections set last_success_at = now(), last_attempt_at = now(), last_error = null, failure_count = 0 where id = c.id;
  insert into public.wearable_sync_runs (workspace_id, client_id, connection_id, trigger, finished_at, outcome, fetched, written, unchanged, deleted)
    values (c.workspace_id, c.client_id, c.id, 'manual', now(), 'ok', jsonb_array_length(coalesce(rows, '[]'::jsonb)), r.written, r.unchanged, n);
  written := r.written; unchanged := r.unchanged; refused := r.refused; removed := n; return next;
end $$;
revoke all on function public.wearable_native_ingest(uuid, uuid, jsonb, text[]) from public, anon;
grant execute on function public.wearable_native_ingest(uuid, uuid, jsonb, text[]) to authenticated;

-- Coach functions -------------------------------------------------------------------------------------------

create function public.save_wearable_alert_rule(ws uuid, p_rule text, p_enabled boolean, p_threshold numeric, p_days integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.wearable_alert_rules (workspace_id, rule, enabled, threshold, days, updated_at)
    values (ws, p_rule, coalesce(p_enabled, true), p_threshold, p_days, now())
    on conflict (workspace_id, rule) do update set enabled = excluded.enabled, threshold = excluded.threshold, days = excluded.days, updated_at = now();
end $$;
revoke all on function public.save_wearable_alert_rule(uuid, text, boolean, numeric, integer) from public, anon;
grant execute on function public.save_wearable_alert_rule(uuid, text, boolean, numeric, integer) to authenticated;

-- reviewed: hidden until a new episode (a new fingerprint). snooze: hidden until the date. reopen: shown again.
create function public.set_wearable_alert_state(ws uuid, client uuid, p_fingerprint text, p_rule text, action text, until date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.client_profiles where id = client and workspace_id = ws) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if action = 'reopen' then
    delete from public.wearable_alert_states where client_id = client and fingerprint = p_fingerprint;
  elsif action = 'reviewed' then
    insert into public.wearable_alert_states (workspace_id, client_id, fingerprint, rule, status)
      values (ws, client, p_fingerprint, left(p_rule, 40), 'reviewed')
      on conflict (client_id, fingerprint) do update set status = 'reviewed', snoozed_until = null, acted_at = now();
  elsif action = 'snooze' and until > app.local_today(ws) and until <= app.local_today(ws) + 60 then
    insert into public.wearable_alert_states (workspace_id, client_id, fingerprint, rule, status, snoozed_until)
      values (ws, client, p_fingerprint, left(p_rule, 40), 'snoozed', until)
      on conflict (client_id, fingerprint) do update set status = 'snoozed', snoozed_until = excluded.snoozed_until, acted_at = now();
  else
    raise exception 'action_invalid' using errcode = 'P0001';
  end if;
end $$;
revoke all on function public.set_wearable_alert_state(uuid, uuid, text, text, text, date) from public, anon;
grant execute on function public.set_wearable_alert_state(uuid, uuid, text, text, text, date) to authenticated;

-- Server job functions (job token) --------------------------------------------------------------------------

create function app.wearable_job(token text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
end $$;
revoke all on function app.wearable_job(text) from public, anon, authenticated;

-- A connection with its encrypted tokens, for the server to use. Never exposed to a browser.
create function public.job_wearable_connection(token text, connection uuid)
returns table (id uuid, workspace_id uuid, client_id uuid, provider text, status text, provider_user_id text, device_name text,
               time_zone text, is_demo boolean, last_success_at timestamptz, backfilled_at timestamptz, failure_count integer,
               access_enc text, refresh_enc text, expires_at timestamptz, key_id text, lease_until timestamptz, metrics text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.wearable_job(token);
  return query select c.id, c.workspace_id, c.client_id, c.provider, c.status, c.provider_user_id, c.device_name, c.time_zone, c.is_demo,
      c.last_success_at, c.backfilled_at, c.failure_count, k.access_enc, k.refresh_enc, k.expires_at, k.key_id, k.lease_until,
      -- The measurements this client imports: nothing else is requested from the provider.
      array(select p.metric_key from public.wearable_metric_prefs p where p.client_id = c.client_id and p.import_on order by p.metric_key)
    from public.wearable_connections c left join public.wearable_credentials k on k.connection_id = c.id
   where c.id = connection;
end $$;

-- A short lease so two refreshes of the same token never race (providers rotate refresh tokens).
create function public.job_wearable_lease(token text, connection uuid, seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform app.wearable_job(token);
  update public.wearable_credentials set lease_until = case when seconds > 0 then now() + make_interval(secs => least(seconds, 120)) else null end
   where connection_id = connection and (seconds <= 0 or lease_until is null or lease_until < now());
  get diagnostics n = row_count;
  return n > 0;
end $$;

create function public.job_wearable_save_credentials(token text, connection uuid, p_access text, p_refresh text, p_expires timestamptz,
  p_key text, p_scopes text[], p_provider_user text, p_device text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.wearable_job(token);
  if not exists (select 1 from public.wearable_connections where id = connection and status <> 'disconnected') then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into public.wearable_credentials (connection_id, access_enc, refresh_enc, expires_at, key_id, lease_until, updated_at)
    values (connection, p_access, p_refresh, p_expires, p_key, null, now())
    on conflict (connection_id) do update set access_enc = excluded.access_enc,
      refresh_enc = coalesce(excluded.refresh_enc, public.wearable_credentials.refresh_enc),
      expires_at = excluded.expires_at, key_id = excluded.key_id, lease_until = null, updated_at = now();
  update public.wearable_connections set
      status = case when status in ('pending', 'expired', 'reconnect_required', 'permission_required') then 'active' else status end,
      granted_scopes = coalesce(p_scopes, granted_scopes), provider_user_id = coalesce(left(p_provider_user, 120), provider_user_id),
      device_name = coalesce(left(p_device, 80), device_name), connected_at = coalesce(connected_at, now()),
      last_error = case when status in ('expired', 'reconnect_required', 'permission_required') then null else last_error end
   where id = connection;
end $$;

-- Status after an attempt. ok resets the failure count; a failure backs off exponentially (5 min to 12 h).
create function public.job_wearable_set_status(token text, connection uuid, p_status text, p_error text, ok boolean, backfilled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.wearable_job(token);
  update public.wearable_connections c set
      status = case when c.status = 'disconnected' then c.status else p_status end,
      last_attempt_at = now(),
      last_success_at = case when ok then now() else c.last_success_at end,
      last_error = case when ok then null else left(p_error, 60) end,
      failure_count = case when ok then 0 else c.failure_count + 1 end,
      next_sync_at = case when c.status = 'disconnected' or p_status in ('expired', 'reconnect_required', 'permission_required') then null
                          when ok then now() + interval '6 hours'
                          else now() + least(interval '12 hours', interval '5 minutes' * power(2, least(c.failure_count, 8))) end,
      backfilled_at = case when backfilled then coalesce(c.backfilled_at, now()) else c.backfilled_at end
   where c.id = connection;
end $$;

create function public.job_wearable_upsert(token text, connection uuid, rows jsonb)
returns table (written integer, unchanged integer, refused integer) language plpgsql security definer set search_path = '' as $$
declare c public.wearable_connections;
begin
  perform app.wearable_job(token);
  select * into c from public.wearable_connections where id = connection and status <> 'disconnected';
  if c.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  return query select * from app.wearable_upsert(c, rows);
end $$;

-- The provider deleted a record: remove every reading taken from it.
create function public.job_wearable_delete_record(token text, connection uuid, record_ids text[])
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform app.wearable_job(token);
  delete from public.wearable_observations where connection_id = connection and provider_record_id = any (record_ids);
  get diagnostics n = row_count;
  return n;
end $$;

create function public.job_wearable_begin_run(token text, connection uuid, p_trigger text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare rid bigint;
begin
  perform app.wearable_job(token);
  insert into public.wearable_sync_runs (workspace_id, client_id, connection_id, trigger)
    select workspace_id, client_id, id, p_trigger from public.wearable_connections where id = connection returning id into rid;
  update public.wearable_connections set status = 'syncing', last_attempt_at = now()
   where id = connection and status in ('active', 'sync_failed');
  return rid;
end $$;

create function public.job_wearable_finish_run(token text, run bigint, p_outcome text, p_fetched integer, p_written integer,
  p_unchanged integer, p_deleted integer, p_error text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.wearable_job(token);
  update public.wearable_sync_runs set finished_at = now(), outcome = p_outcome, fetched = p_fetched, written = p_written,
         unchanged = p_unchanged, deleted = p_deleted, error_code = left(p_error, 60)
   where id = run;
end $$;

-- Connections due for a scheduled sync. Demo connections never sync.
create function public.job_wearable_due(token text, max_rows integer)
returns table (connection uuid, provider text) language plpgsql security definer set search_path = '' as $$
begin
  perform app.wearable_job(token);
  if not app.control_on('wearables') then return; end if;
  -- A run that died mid-way (function timeout) leaves 'syncing'; after 15 minutes it is due again.
  update public.wearable_connections set status = 'sync_failed', last_error = 'interrupted'
   where status = 'syncing' and last_attempt_at < now() - interval '15 minutes';
  return query select c.id, c.provider from public.wearable_connections c
   where c.status in ('active', 'sync_failed') and not c.is_demo
     and exists (select 1 from public.wearable_credentials k where k.connection_id = c.id)
     and (c.next_sync_at is null or c.next_sync_at <= now())
   order by c.next_sync_at nulls first limit least(greatest(max_rows, 1), 200);
end $$;

create function public.job_wearable_connections_for(token text, p_provider text, p_user text)
returns setof uuid language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.wearable_job(token);
  return query select c.id from public.wearable_connections c
   where c.provider = p_provider and c.provider_user_id = p_user and c.status not in ('disconnected', 'pending') and not c.is_demo;
end $$;

-- Webhook queue. Returns false for a notification already received (providers retry), so it is ignored.
create function public.job_wearable_webhook_in(token text, p_provider text, p_key text, p_user text, p_type text, p_object text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform app.wearable_job(token);
  insert into public.wearable_webhook_events (provider, dedupe_key, provider_user_id, event_type, object_id)
    values (p_provider, left(p_key, 200), left(p_user, 120), left(p_type, 60), left(p_object, 200))
    on conflict (provider, dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Claim queued notifications. Each claim pushes the next attempt back, so a crashed worker's events come back.
create function public.job_wearable_webhook_claim(token text, max_rows integer)
returns table (id bigint, provider text, provider_user_id text, event_type text, object_id text, attempts integer)
language plpgsql security definer set search_path = '' as $$
begin
  perform app.wearable_job(token);
  if not app.control_on('wearables') then return; end if;
  return query
  with picked as (
    select e.id from public.wearable_webhook_events e
     where e.status = 'queued' and e.next_attempt_at <= now()
     order by e.next_attempt_at limit least(greatest(max_rows, 1), 100) for update skip locked)
  update public.wearable_webhook_events e set attempts = e.attempts + 1,
         next_attempt_at = now() + least(interval '6 hours', interval '2 minutes' * power(2, least(e.attempts, 8)))
    from picked where e.id = picked.id
  returning e.id, e.provider, e.provider_user_id, e.event_type, e.object_id, e.attempts;
end $$;

create function public.job_wearable_webhook_done(token text, event bigint, p_status text, p_error text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.wearable_job(token);
  update public.wearable_webhook_events set
      status = case when p_status = 'retry' and attempts < 8 then 'queued' when p_status = 'retry' then 'failed' else p_status end,
      last_error = left(p_error, 60)
   where id = event;
end $$;

create function public.job_wearable_log_error(token text, connection uuid, p_provider text, p_stage text, p_code text, p_http integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.wearable_job(token);
  insert into public.wearable_errors (connection_id, provider, stage, code, http_status)
    values (connection, p_provider, left(p_stage, 40), left(p_code, 60), p_http);
end $$;

-- Retention: readings older than the configured period, and the operational logs, are removed.
create function public.job_wearable_retention(token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare days integer; a integer; b integer; c integer; d integer;
begin
  perform app.wearable_job(token);
  select wearable_retention_days into days from public.app_controls where id;
  delete from public.wearable_observations where local_date < current_date - days; get diagnostics a = row_count;
  delete from public.wearable_webhook_events where received_at < now() - interval '30 days'; get diagnostics b = row_count;
  delete from public.wearable_errors where at < now() - interval '90 days'; get diagnostics c = row_count;
  delete from public.wearable_sync_runs where started_at < now() - interval '180 days'; get diagnostics d = row_count;
  return jsonb_build_object('observations', a, 'webhook_events', b, 'errors', c, 'sync_runs', d, 'retention_days', days);
end $$;

create function public.job_wearable_stats(token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.wearable_job(token);
  return jsonb_build_object(
    'connections', (select coalesce(jsonb_object_agg(s, n), '{}') from (select status s, count(*) n from public.wearable_connections where not is_demo group by status) x),
    'queued_events', (select count(*) from public.wearable_webhook_events where status = 'queued'),
    'failed_events', (select count(*) from public.wearable_webhook_events where status = 'failed'));
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.job_wearable_connection(text, uuid)', 'public.job_wearable_lease(text, uuid, integer)',
    'public.job_wearable_save_credentials(text, uuid, text, text, timestamptz, text, text[], text, text)',
    'public.job_wearable_set_status(text, uuid, text, text, boolean, boolean)', 'public.job_wearable_upsert(text, uuid, jsonb)',
    'public.job_wearable_delete_record(text, uuid, text[])', 'public.job_wearable_begin_run(text, uuid, text)',
    'public.job_wearable_finish_run(text, bigint, text, integer, integer, integer, integer, text)', 'public.job_wearable_due(text, integer)',
    'public.job_wearable_connections_for(text, text, text)', 'public.job_wearable_webhook_in(text, text, text, text, text, text)',
    'public.job_wearable_webhook_claim(text, integer)', 'public.job_wearable_webhook_done(text, bigint, text, text)',
    'public.job_wearable_log_error(text, uuid, text, text, text, integer)', 'public.job_wearable_retention(text)', 'public.job_wearable_stats(text)']
  loop
    execute format('revoke all on function %s from public, authenticated', f);
    -- The server calls these with the public key and no session (like the email job); the token is the check.
    execute format('grant execute on function %s to anon', f);
  end loop;
end $$;
