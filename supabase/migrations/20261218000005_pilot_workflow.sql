-- CoachMetric pilot workflow (P05).
-- Adds what the coach and client screens need on top of P02–P04:
--   * safe single-record saves for daily metrics (per-record version check, idempotent retries, clearing a day)
--   * explicit opt-in for body weight, recorded in the consent history
--   * effective-dated targets for steps and sleep (never weight)
--   * archiving through a function, so restoring a client respects plan places
--   * programmes saved as a whole draft in one transaction, then published
--   * bounded, scoped read functions: client list (keyset pages), review queue, weekly summaries
-- Read functions run as the caller (security invoker), so row-level security decides what comes back.

-- ---------- body weight is opt-in ----------
-- New clients start with weight switched off. They can switch it on (and off) themselves.
create or replace function public.redeem_invitation(token text, display_name text, adult boolean, notice_version text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); u record; inv public.invitations; places int; active_clients int; mid uuid; cid uuid;
begin
  if uid is null then raise exception 'invitation_invalid' using errcode = '42501'; end if;
  if adult is not true then raise exception 'adult_required' using errcode = '22023'; end if;
  if char_length(coalesce(trim(display_name), '')) not between 1 and 80 then raise exception 'name_invalid' using errcode = '22023'; end if;
  select email, email_confirmed_at into u from auth.users where id = uid;
  select * into inv from public.invitations where token_digest = sha256(convert_to(coalesce(token, ''), 'UTF8')) for update;
  if inv.id is null or inv.consumed_at is not null or inv.revoked_at is not null or inv.expires_at <= now()
     or u.email_confirmed_at is null or lower(u.email) <> inv.email then
    raise exception 'invitation_invalid' using errcode = '42501';
  end if;
  perform 1 from public.workspaces where id = inv.workspace_id and status = 'active' for update;
  if not found then raise exception 'invitation_invalid' using errcode = '42501'; end if;
  if exists (select 1 from public.memberships where workspace_id = inv.workspace_id and user_id = uid and status <> 'removed') then
    raise exception 'already_member' using errcode = '23505';
  end if;
  select p.client_places into places from public.workspace_subscriptions s join public.plans p on p.code = s.plan
    where s.workspace_id = inv.workspace_id and s.status in ('trialing', 'active');
  select count(*) into active_clients from public.client_profiles where workspace_id = inv.workspace_id and archived_at is null;
  if places is null or active_clients >= places then raise exception 'plan_capacity' using errcode = '53400'; end if;

  update public.invitations set consumed_at = now(), consumed_by = uid where id = inv.id;
  insert into public.profiles (user_id, display_name) values (uid, trim(display_name)) on conflict (user_id) do nothing;
  insert into public.memberships (workspace_id, user_id, role) values (inv.workspace_id, uid, 'client') returning id into mid;
  insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at)
    values (inv.workspace_id, mid, trim(display_name), now()) returning id into cid;
  insert into public.consent_events (workspace_id, client_id, purpose, notice_version, granted)
    values (inv.workspace_id, cid, 'adult_declaration', notice_version, true),
           (inv.workspace_id, cid, 'privacy_notice', notice_version, true),
           (inv.workspace_id, cid, 'service_terms', notice_version, true);
  insert into public.client_metric_settings (workspace_id, client_id, metric_key, enabled)
    select inv.workspace_id, cid, key, key <> 'weight' from public.metric_definitions;
  return cid;
end $$;

-- The client switches a metric on or off. Weight changes are also written to the consent history.
create function public.set_metric_enabled(ws uuid, metric text, on_off boolean, notice_version text)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws);
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if on_off is null or not exists (select 1 from public.metric_definitions where key = metric) then
    raise exception 'metric_invalid' using errcode = '22023';
  end if;
  insert into public.client_metric_settings (workspace_id, client_id, metric_key, enabled, updated_at)
    values (ws, me, metric, on_off, now())
    on conflict (workspace_id, client_id, metric_key) do update set enabled = excluded.enabled, updated_at = now();
  if metric = 'weight' then
    insert into public.consent_events (workspace_id, client_id, purpose, notice_version, granted)
      values (ws, me, 'track_weight', left(coalesce(notice_version, 'unknown'), 20), on_off);
  end if;
end $$;

-- Direct writes are replaced by save_metric, which checks versions. Reads stay as they were.
revoke insert, update on public.metric_observations from authenticated;
revoke insert, update on public.client_metric_settings from authenticated;

-- ---------- daily metrics: one record at a time ----------
-- value null clears the day (back to "missing", which is different from a measured zero).
-- expected_version: the version the screen showed, or null when it showed nothing.
-- Outcomes: saved, unchanged (a retry of the same value), cleared. A stale version raises 'conflict'.
create function public.save_metric(ws uuid, metric text, on_date date, value numeric, expected_version integer)
returns table (outcome text, version integer) language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); cur public.metric_observations;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into cur from public.metric_observations o
    where o.client_id = me and o.metric_key = metric and o.local_date = on_date for update;

  if value is null then
    if cur.id is null then outcome := 'cleared'; version := null; return next; return; end if;
    if expected_version is distinct from cur.version then raise exception 'conflict' using errcode = 'P0001'; end if;
    if on_date < app.local_today(ws) - 30 then raise exception 'date_out_of_window' using errcode = '22008'; end if;
    delete from public.metric_observations where id = cur.id;
    outcome := 'cleared'; version := null; return next; return;
  end if;

  if cur.id is null then
    if expected_version is not null then raise exception 'conflict' using errcode = 'P0001'; end if;
    begin
      insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value)
        values (ws, me, metric, on_date, value) returning metric_observations.version into version;
      outcome := 'saved';
    exception when unique_violation then
      -- Another request saved this day first. If it was the same value (a retry), that is fine.
      select * into cur from public.metric_observations o
        where o.client_id = me and o.metric_key = metric and o.local_date = on_date;
      if cur.value is distinct from save_metric.value then raise exception 'conflict' using errcode = 'P0001'; end if;
      outcome := 'unchanged'; version := cur.version;
    end;
    return next; return;
  end if;

  if cur.value = value then outcome := 'unchanged'; version := cur.version; return next; return; end if;
  if expected_version is distinct from cur.version then raise exception 'conflict' using errcode = 'P0001'; end if;
  update public.metric_observations o set value = save_metric.value where o.id = cur.id
    returning o.version into version;
  outcome := 'saved'; return next;
end $$;

-- ---------- targets: effective-dated, steps and sleep only ----------
create table public.client_targets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  metric_key text not null references public.metric_definitions (key) check (metric_key in ('steps', 'sleep_hours')),
  target numeric not null check (target > 0),
  starts_on date not null,
  ends_on date,
  set_by uuid not null,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id),
  foreign key (workspace_id, set_by) references public.memberships (workspace_id, id)
);
create unique index client_targets_one_open on public.client_targets (client_id, metric_key) where ends_on is null;
create index client_targets_range on public.client_targets (client_id, metric_key, starts_on);
alter table public.client_targets enable row level security;
revoke all on public.client_targets from anon, authenticated;
grant select on public.client_targets to authenticated;
create policy owner_or_self_read on public.client_targets for select to authenticated
  using (app.is_owner(workspace_id) or client_id = app.my_client(workspace_id));

-- Sets a target from a date onward (target null removes it from that date). Earlier history is kept:
-- the open target is closed the day before, or replaced if it only started on that same date.
create function public.set_target(client uuid, metric text, target numeric, starts date)
returns void language plpgsql security definer set search_path = '' as $$
declare ws uuid; me uuid; d public.metric_definitions; open_t public.client_targets;
begin
  select workspace_id into ws from public.client_profiles where id = client and archived_at is null;
  me := case when ws is null then null else app.membership_id(ws, array['owner']::public.member_role[]) end;
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if metric not in ('steps', 'sleep_hours') then raise exception 'metric_invalid' using errcode = '22023'; end if;
  select * into d from public.metric_definitions where key = metric;
  if target is not null and (target <= 0 or target > d.max_value) then raise exception 'value_out_of_range' using errcode = '22003'; end if;
  if starts is null or starts < app.local_today(ws) - 7 or starts > app.local_today(ws) + 60 then
    raise exception 'date_out_of_window' using errcode = '22008';
  end if;
  select * into open_t from public.client_targets t where t.client_id = client and t.metric_key = metric and t.ends_on is null for update;
  if open_t.id is not null then
    if open_t.starts_on >= starts then
      delete from public.client_targets where id = open_t.id;
    else
      update public.client_targets set ends_on = starts - 1 where id = open_t.id;
    end if;
  end if;
  if exists (select 1 from public.client_targets t where t.client_id = client and t.metric_key = metric and t.starts_on >= starts) then
    raise exception 'target_overlap' using errcode = '23P01';
  end if;
  if target is not null then
    insert into public.client_targets (workspace_id, client_id, metric_key, target, starts_on, set_by)
      values (ws, client, metric, target, starts, me);
  end if;
  perform app.write_audit(ws, 'set', 'client_targets', client::text);
end $$;

-- ---------- archiving ----------
revoke update (archived_at) on public.client_profiles from authenticated;

-- Archived clients keep their history and can still read it, but cannot add to it.
-- Restoring needs a free place on the plan.
create function public.set_client_archived(client uuid, archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare ws uuid; places int; used int;
begin
  select workspace_id into ws from public.client_profiles where id = client;
  if ws is null or not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform 1 from public.workspaces where id = ws for update;
  if archived then
    update public.client_profiles set archived_at = coalesce(archived_at, now()), version = version + 1 where id = client;
  else
    select p.client_places into places from public.workspace_subscriptions s join public.plans p on p.code = s.plan
      where s.workspace_id = ws and s.status in ('trialing', 'active');
    select count(*) into used from public.client_profiles where workspace_id = ws and archived_at is null and id <> client;
    if places is null or used >= places then raise exception 'plan_capacity' using errcode = '53400'; end if;
    update public.client_profiles set archived_at = null, version = version + 1 where id = client;
  end if;
  perform app.write_audit(ws, case when archived then 'archive' else 'restore' end, 'client_profiles', client::text);
end $$;

-- ---------- programmes: save a whole draft at once ----------
-- sessions: [{"name": text, "exercises": [{"exercise_id": uuid, "sets": int, "rep_low": int, "rep_high": int, "start_kg": number|null}]}]
-- Creates the programme when programme is null. Replaces any unpublished draft. Published versions never change.
-- Runs as the caller, so the owner policies and the frozen-when-published triggers apply.
create function public.save_programme(ws uuid, programme uuid, name text, sessions jsonb, publish boolean)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare pid uuid := programme; vid uuid; next_v int; s jsonb; s_pos int := 0; sid uuid; e jsonb; e_pos int;
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(coalesce(trim(name), '')) not between 1 and 80 then raise exception 'name_invalid' using errcode = '22023'; end if;
  if jsonb_typeof(sessions) <> 'array' or jsonb_array_length(sessions) not between 1 and 7 then
    raise exception 'sessions_invalid' using errcode = '22023';
  end if;
  if pid is null then
    insert into public.programmes (workspace_id, name) values (ws, trim(name)) returning id into pid;
  else
    update public.programmes p set name = trim(save_programme.name) where p.id = pid and p.workspace_id = ws and p.archived_at is null;
    if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  end if;
  -- Throw away an unpublished draft, then write the new one.
  delete from public.session_exercises x using public.programme_sessions ps, public.programme_versions v
    where x.session_id = ps.id and ps.version_id = v.id and v.programme_id = pid and v.published_at is null;
  delete from public.programme_sessions ps using public.programme_versions v
    where ps.version_id = v.id and v.programme_id = pid and v.published_at is null;
  select v.id into vid from public.programme_versions v where v.programme_id = pid and v.published_at is null;
  if vid is null then
    select coalesce(max(v.version), 0) + 1 into next_v from public.programme_versions v where v.programme_id = pid;
    insert into public.programme_versions (workspace_id, programme_id, version) values (ws, pid, next_v) returning id into vid;
  end if;
  for s in select * from jsonb_array_elements(sessions) loop
    s_pos := s_pos + 1;
    if jsonb_typeof(s -> 'exercises') <> 'array' or jsonb_array_length(s -> 'exercises') not between 1 and 12 then
      raise exception 'exercises_invalid' using errcode = '22023';
    end if;
    insert into public.programme_sessions (workspace_id, version_id, position, name)
      values (ws, vid, s_pos, trim(s ->> 'name')) returning id into sid;
    e_pos := 0;
    for e in select * from jsonb_array_elements(s -> 'exercises') loop
      e_pos := e_pos + 1;
      insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high, start_kg)
        values (ws, sid, e_pos, (e ->> 'exercise_id')::uuid, (e ->> 'sets')::smallint, (e ->> 'rep_low')::smallint,
                (e ->> 'rep_high')::smallint, nullif(e ->> 'start_kg', '')::numeric);
    end loop;
  end loop;
  if publish then
    update public.programme_versions set published_at = now() where id = vid;
  end if;
  return vid;
end $$;

-- ---------- coach: client list, one page at a time ----------
-- Keyset pages ordered by name then id. page_size is capped at 50.
create function public.coach_client_list(ws uuid, include_archived boolean, after_name text, after_id uuid, page_size integer)
returns table (client_id uuid, display_name text, archived_at timestamptz, last_entry date,
               days_logged_7 integer, last_checkin_week date, awaiting_review integer, last_workout date)
language sql stable security invoker set search_path = '' as $$
  with today as (select app.local_today(ws) as d)
  select cp.id, cp.display_name, cp.archived_at,
    (select max(o.local_date) from public.metric_observations o where o.client_id = cp.id),
    (select count(distinct o.local_date)::int from public.metric_observations o, today
       where o.client_id = cp.id and o.local_date between today.d - 6 and today.d),
    (select max(c.week_start) from public.weekly_checkins c where c.client_id = cp.id),
    (select count(*)::int from public.weekly_checkins c
       where c.client_id = cp.id and not exists (select 1 from public.checkin_reviews r where r.checkin_id = c.id)),
    (select max(w.local_date) from public.workout_logs w where w.client_id = cp.id)
  from public.client_profiles cp
  where cp.workspace_id = ws and app.is_owner(ws)
    and (include_archived or cp.archived_at is null)
    and (after_name is null or (cp.display_name, cp.id) > (after_name, after_id))
  order by cp.display_name, cp.id
  limit least(greatest(coalesce(page_size, 20), 1), 50)
$$;

-- ---------- coach: check-ins waiting for feedback, oldest first ----------
create function public.review_queue(ws uuid, max_rows integer)
returns table (checkin_id uuid, client_id uuid, display_name text, week_start date, submitted_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.client_id, cp.display_name, c.week_start, c.submitted_at
  from public.weekly_checkins c
  join public.client_profiles cp on cp.id = c.client_id
  where c.workspace_id = ws and app.is_owner(ws) and cp.archived_at is null
    and not exists (select 1 from public.checkin_reviews r where r.checkin_id = c.id)
  order by c.submitted_at, c.id
  limit least(greatest(coalesce(max_rows, 20), 1), 50)
$$;

-- ---------- weekly metric summary ----------
-- One row per week (Monday start, local business dates) and enabled-or-recorded metric, at most 26 weeks.
--   days_recorded: days with a value. Missing days are not counted as zero.
--   mean: average of recorded values only; null when nothing was recorded.
--   target: the target in effect on the last day of the week, if any.
--   days_on_target: recorded days where the value met the target in effect THAT day.
create function public.metric_weekly(client uuid, from_week date, to_week date)
returns table (week_start date, metric_key text, days_recorded integer, mean numeric, min_value numeric, max_value numeric,
               target numeric, days_on_target integer)
language sql stable security invoker set search_path = '' as $$
  with weeks as (
    select g::date as w from generate_series(from_week, to_week, interval '7 days') g
    where extract(isodow from from_week) = 1 and to_week >= from_week and to_week - from_week <= 25 * 7
  ),
  obs as (
    select o.metric_key, o.local_date, o.value,
           (select t.target from public.client_targets t
             where t.client_id = o.client_id and t.metric_key = o.metric_key
               and t.starts_on <= o.local_date and (t.ends_on is null or t.ends_on >= o.local_date)) as day_target
    from public.metric_observations o
    where o.client_id = client and o.local_date between from_week and to_week + 6
  )
  select weeks.w, m.key,
    count(obs.value)::int,
    round(avg(obs.value), 2),
    min(obs.value), max(obs.value),
    (select t.target from public.client_targets t
      where t.client_id = client and t.metric_key = m.key
        and t.starts_on <= weeks.w + 6 and (t.ends_on is null or t.ends_on >= weeks.w + 6)),
    count(*) filter (where obs.day_target is not null and obs.value >= obs.day_target)::int
  from weeks
  cross join public.metric_definitions m
  left join obs on obs.metric_key = m.key and obs.local_date between weeks.w and weeks.w + 6
  where exists (select 1 from public.client_profiles cp where cp.id = client)
  group by weeks.w, m.key
  order by weeks.w, m.key
$$;

-- ---------- weekly training summary ----------
-- planned: sessions in the programme version assigned for the WHOLE week (Monday to Sunday); null for part weeks
--          or weeks with no programme, so they never count against the client.
-- completed: distinct sessions logged that week (a repeated session counts once).
-- rate_pct: completed of that version / planned, capped at 100; null when planned is null.
create function public.training_weekly(client uuid, from_week date, to_week date)
returns table (week_start date, version_id uuid, planned integer, completed integer, rate_pct integer)
language sql stable security invoker set search_path = '' as $$
  with weeks as (
    select g::date as w from generate_series(from_week, to_week, interval '7 days') g
    where extract(isodow from from_week) = 1 and to_week >= from_week and to_week - from_week <= 25 * 7
  ),
  full_week as (
    select weeks.w, a.version_id,
           (select count(*)::int from public.programme_sessions s where s.version_id = a.version_id) as planned
    from weeks
    left join lateral (
      select pa.version_id from public.programme_assignments pa
      where pa.client_id = client and pa.starts_on <= weeks.w and (pa.ends_on is null or pa.ends_on >= weeks.w + 6)
      order by pa.starts_on desc limit 1
    ) a on true
  ),
  done as (
    select f.w, count(distinct l.session_id)::int as all_sessions,
           count(distinct l.session_id) filter (where l.version_id = f.version_id)::int as of_version
    from full_week f
    left join public.workout_logs l on l.client_id = client and l.local_date between f.w and f.w + 6
    group by f.w
  )
  select f.w, f.version_id, case when f.version_id is null then null else f.planned end,
         d.all_sessions,
         case when f.version_id is null or f.planned = 0 then null
              else least(100, round(100.0 * d.of_version / f.planned))::int end
  from full_week f join done d on d.w = f.w
  where exists (select 1 from public.client_profiles cp where cp.id = client)
  order by f.w
$$;

-- ---------- grants ----------
revoke all on function public.set_metric_enabled(uuid, text, boolean, text), public.save_metric(uuid, text, date, numeric, integer),
  public.set_target(uuid, text, numeric, date), public.set_client_archived(uuid, boolean),
  public.save_programme(uuid, uuid, text, jsonb, boolean),
  public.coach_client_list(uuid, boolean, text, uuid, integer), public.review_queue(uuid, integer),
  public.metric_weekly(uuid, date, date), public.training_weekly(uuid, date, date) from public, anon;
grant execute on function public.set_metric_enabled(uuid, text, boolean, text), public.save_metric(uuid, text, date, numeric, integer),
  public.set_target(uuid, text, numeric, date), public.set_client_archived(uuid, boolean),
  public.save_programme(uuid, uuid, text, jsonb, boolean),
  public.coach_client_list(uuid, boolean, text, uuid, integer), public.review_queue(uuid, integer),
  public.metric_weekly(uuid, date, date), public.training_weekly(uuid, date, date) to authenticated;

create trigger audit after insert or update or delete on public.client_targets for each row execute function app.audit_trigger();
