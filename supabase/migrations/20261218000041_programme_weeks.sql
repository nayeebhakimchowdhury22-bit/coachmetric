-- Programme library: programmes that change week by week.
--   * a version can carry a week-by-week schedule: which session falls on which day of which week, the phase of
--     the week (learn, build, reset, review) and which of the session's prescriptions applies that week
--   * a prescription can be timed (holds, cardio, stretches), per side, and say what kind of work it is
--   * each exercise keeps its usual prescription in the existing columns, so everything that reads one
--     prescription still works; `rx` holds the full set of weekly prescriptions when there is a schedule
--   * assigning a scheduled programme puts its sessions on the client's calendar, counted from the start date
--   * a timed set stores seconds, with reps 0, so it is never mistaken for a one-rep lift
-- Nothing existing is rewritten: programmes, versions, assignments, calendar plans and logs keep their rows.

-- ---------- prescriptions ----------
-- rx: [{"sets", "low", "high", "rest", "effort"}], prescription 1 first. Each one is final, not a change to another.
create function app.valid_rx(rx jsonb, unit text) returns boolean language sql immutable set search_path = '' as $$
  select case when rx is null then true
    when jsonb_typeof(rx) <> 'array' or jsonb_array_length(rx) not between 1 and 52 then false
    else coalesce((select bool_and(
           jsonb_typeof(r) = 'object'
           and (r ->> 'sets') ~ '^[0-9]{1,2}$' and (r ->> 'sets')::int between 1 and 10
           and (r ->> 'low') ~ '^[0-9]{1,4}$' and (r ->> 'high') ~ '^[0-9]{1,4}$'
           and (r ->> 'low')::int between 1 and (r ->> 'high')::int
           and (r ->> 'high')::int <= case when unit = 'seconds' then 7200 else 100 end
           and ((r ->> 'rest') is null or ((r ->> 'rest') ~ '^[0-9]{1,3}$' and (r ->> 'rest')::int <= 900))
           and ((r ->> 'effort') is null or ((r ->> 'effort') ~ '^[0-9]{1,2}(\.[05])?$' and (r ->> 'effort')::numeric <= 10)))
         from jsonb_array_elements(rx) r), false) end
$$;
revoke all on function app.valid_rx(jsonb, text) from public, anon;
grant execute on function app.valid_rx(jsonb, text) to authenticated;

alter table public.session_exercises
  drop constraint session_exercises_rep_low_check,
  drop constraint session_exercises_rep_high_check,
  add column unit text not null default 'reps' check (unit in ('reps', 'seconds')),
  add column per_side boolean not null default false,
  add column mode text not null default 'strength' check (mode in ('strength', 'control', 'hold', 'cardio', 'mobility')),
  add column rx jsonb,
  add constraint session_exercises_amount check (rep_low >= 1 and rep_high <= case when unit = 'seconds' then 7200 else 100 end),
  add constraint session_exercises_rx check (app.valid_rx(rx, unit));

alter table public.set_logs add column seconds smallint check (seconds between 1 and 7200);

-- ---------- schedule ----------
alter table public.programme_versions
  add column weeks smallint check (weeks between 1 and 52),
  add column progression text check (char_length(progression) <= 1000),
  add column template_key text check (template_key ~ '^[a-z0-9.-]{3,80}$'),
  add column template_version smallint check (template_version > 0),
  add column customised boolean not null default false,
  add constraint programme_versions_template check ((template_key is null) = (template_version is null));

-- One row per scheduled session. day 1 is the first day of the programme week (Monday in a sample week).
create table public.programme_days (
  workspace_id uuid not null,
  version_id uuid not null,
  week smallint not null check (week between 1 and 52),
  day smallint not null check (day between 1 and 7),
  phase text not null check (phase in ('learn', 'build', 'reset', 'review')),
  session_id uuid not null,
  rx smallint not null check (rx between 1 and 52),
  primary key (version_id, week, day),
  foreign key (workspace_id, version_id) references public.programme_versions (workspace_id, id),
  foreign key (workspace_id, session_id) references public.programme_sessions (workspace_id, id)
);
create index programme_days_session on public.programme_days (session_id);
alter table public.programme_days enable row level security;
revoke all on public.programme_days from anon, authenticated;
grant select, insert, delete on public.programme_days to authenticated;
create policy owner_all on public.programme_days for all to authenticated
  using (workspace_id in (select app.owned_workspaces())) with check (app.is_owner(workspace_id));
create policy client_assigned on public.programme_days for select to authenticated
  using (app.assigned_version(workspace_id, version_id));
create trigger frozen_when_published before insert or update or delete on public.programme_days for each row execute function app.freeze_published();

-- ---------- save ----------
-- As before, plus: exercises may carry unit, per_side, mode and rx; `plan` may carry
--   {"weeks": [{"phase", "days": [{"day", "session" (position), "rx" (number)}]}], "progression",
--    "template_key", "template_version", "customised"}
-- With weeks, every exercise in a session needs the same number of prescriptions. Without weeks, none.
drop function public.save_programme(uuid, uuid, text, jsonb, boolean);
create function public.save_programme(ws uuid, programme uuid, name text, sessions jsonb, publish boolean, plan jsonb default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare pid uuid := programme; vid uuid; next_v int; s jsonb; s_pos int := 0; sid uuid; e jsonb; e_pos int; alts uuid[];
  wk jsonb; d jsonb; w_pos int := 0; sids uuid[] := '{}'; counts int[] := '{}'; n int;
  weekly boolean := coalesce(jsonb_typeof(plan -> 'weeks') = 'array', false);
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(coalesce(trim(name), '')) not between 1 and 80 then raise exception 'name_invalid' using errcode = '22023'; end if;
  if jsonb_typeof(sessions) <> 'array' or jsonb_array_length(sessions) not between 1 and 7 then
    raise exception 'sessions_invalid' using errcode = '22023';
  end if;
  if weekly and jsonb_array_length(plan -> 'weeks') not between 1 and 52 then raise exception 'weeks_invalid' using errcode = '22023'; end if;
  if pid is null then
    insert into public.programmes (workspace_id, name) values (ws, trim(name)) returning id into pid;
  else
    update public.programmes p set name = trim(save_programme.name) where p.id = pid and p.workspace_id = ws and p.archived_at is null;
    if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  end if;
  delete from public.programme_days pd using public.programme_versions v
    where pd.version_id = v.id and v.programme_id = pid and v.published_at is null;
  delete from public.session_exercises x using public.programme_sessions ps, public.programme_versions v
    where x.session_id = ps.id and ps.version_id = v.id and v.programme_id = pid and v.published_at is null;
  delete from public.programme_sessions ps using public.programme_versions v
    where ps.version_id = v.id and v.programme_id = pid and v.published_at is null;
  select v.id into vid from public.programme_versions v where v.programme_id = pid and v.published_at is null;
  if vid is null then
    select coalesce(max(v.version), 0) + 1 into next_v from public.programme_versions v where v.programme_id = pid;
    insert into public.programme_versions (workspace_id, programme_id, version) values (ws, pid, next_v) returning id into vid;
  end if;
  update public.programme_versions v set
      weeks = case when weekly then jsonb_array_length(plan -> 'weeks') end, progression = nullif(btrim(plan ->> 'progression'), ''),
      template_key = nullif(plan ->> 'template_key', ''), template_version = nullif(plan ->> 'template_version', '')::smallint,
      customised = coalesce((plan ->> 'customised')::boolean, false)
    where v.id = vid;
  for s in select * from jsonb_array_elements(sessions) loop
    s_pos := s_pos + 1;
    if jsonb_typeof(s -> 'exercises') <> 'array' or jsonb_array_length(s -> 'exercises') not between 1 and 12 then
      raise exception 'exercises_invalid' using errcode = '22023';
    end if;
    insert into public.programme_sessions (workspace_id, version_id, position, name)
      values (ws, vid, s_pos, trim(s ->> 'name')) returning id into sid;
    sids := sids || sid;
    e_pos := 0;
    n := null;
    for e in select * from jsonb_array_elements(s -> 'exercises') loop
      e_pos := e_pos + 1;
      if e ? 'alternatives' and jsonb_typeof(e -> 'alternatives') <> 'array' then raise exception 'alternatives_invalid' using errcode = '22023'; end if;
      select coalesce(array_agg(distinct a::uuid), '{}') into alts from jsonb_array_elements_text(coalesce(e -> 'alternatives', '[]')) a;
      -- Alternatives must be exercises this coach can use, not archived, and not the exercise itself.
      if cardinality(alts) > 2 or (e ->> 'exercise_id')::uuid = any(alts)
         or (select count(*) from public.exercises x where x.id = any(alts) and x.archived_at is null
               and (x.workspace_id is null or x.workspace_id = ws)) <> cardinality(alts) then
        raise exception 'alternatives_invalid' using errcode = '22023';
      end if;
      if (coalesce(jsonb_typeof(e -> 'rx'), 'null') = 'array') <> weekly then raise exception 'weeks_invalid' using errcode = '22023'; end if;
      if weekly then
        n := coalesce(n, jsonb_array_length(e -> 'rx'));
        if jsonb_array_length(e -> 'rx') <> n then raise exception 'weeks_invalid' using errcode = '22023'; end if;
      end if;
      insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high, start_kg,
                                            load_unit, effort_kind, effort, rest_seconds, tempo, alternatives, note, unit, per_side, mode, rx)
        values (ws, sid, e_pos, (e ->> 'exercise_id')::uuid, (e ->> 'sets')::smallint, (e ->> 'rep_low')::smallint,
                (e ->> 'rep_high')::smallint, nullif(e ->> 'start_kg', '')::numeric,
                coalesce(nullif(e ->> 'load_unit', ''), 'kg'), nullif(e ->> 'effort_kind', ''), nullif(e ->> 'effort', '')::numeric,
                nullif(e ->> 'rest_seconds', '')::smallint, nullif(upper(btrim(e ->> 'tempo')), ''), alts, nullif(btrim(e ->> 'note'), ''),
                coalesce(nullif(e ->> 'unit', ''), 'reps'), coalesce((e ->> 'per_side')::boolean, false),
                coalesce(nullif(e ->> 'mode', ''), 'strength'), case when weekly then e -> 'rx' end);
    end loop;
    counts := counts || coalesce(n, 0);
  end loop;
  if weekly then
    for wk in select * from jsonb_array_elements(plan -> 'weeks') loop
      w_pos := w_pos + 1;
      if jsonb_typeof(wk -> 'days') is distinct from 'array' or jsonb_array_length(wk -> 'days') not between 1 and 7 then
        raise exception 'weeks_invalid' using errcode = '22023';
      end if;
      for d in select * from jsonb_array_elements(wk -> 'days') loop
        if coalesce((d ->> 'session')::int, 0) not between 1 and s_pos
           or coalesce((d ->> 'rx')::int, 0) not between 1 and counts[(d ->> 'session')::int] then
          raise exception 'weeks_invalid' using errcode = '22023';
        end if;
        insert into public.programme_days (workspace_id, version_id, week, day, phase, session_id, rx)
          values (ws, vid, w_pos, (d ->> 'day')::smallint, wk ->> 'phase', sids[(d ->> 'session')::int], (d ->> 'rx')::smallint);
      end loop;
    end loop;
  end if;
  if publish then
    update public.programme_versions set published_at = now() where id = vid;
  end if;
  return vid;
end $$;
revoke all on function public.save_programme(uuid, uuid, text, jsonb, boolean, jsonb) from public, anon;
grant execute on function public.save_programme(uuid, uuid, text, jsonb, boolean, jsonb) to authenticated;
-- Drafts only: the existing trigger refuses any change to a published version.
grant update (weeks, progression, template_key, template_version, customised) on public.programme_versions to authenticated;

-- A copy keeps the schedule, the weekly prescriptions and where the programme came from.
create or replace function public.duplicate_programme(ws uuid, programme uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare src public.programmes; v public.programme_versions; pid uuid; vid uuid; s record; sid uuid;
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into src from public.programmes p where p.id = programme and p.workspace_id = ws;
  if src.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform app.rate_limit('programme_copy:' || ws, 60, 3600);
  select * into v from public.programme_versions pv where pv.programme_id = src.id order by pv.version desc limit 1;
  insert into public.programmes (workspace_id, name) values (ws, left('Copy of ' || src.name, 80)) returning id into pid;
  insert into public.programme_versions (workspace_id, programme_id, version, weeks, progression, template_key, template_version, customised)
    values (ws, pid, 1, v.weeks, v.progression, v.template_key, v.template_version, v.customised) returning id into vid;
  for s in select * from public.programme_sessions ps where ps.version_id = v.id order by ps.position loop
    insert into public.programme_sessions (workspace_id, version_id, position, name) values (ws, vid, s.position, s.name) returning id into sid;
    insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high, start_kg,
                                          load_unit, effort_kind, effort, rest_seconds, tempo, alternatives, note, unit, per_side, mode, rx)
      select ws, sid, x.position, x.exercise_id, x.sets, x.rep_low, x.rep_high, x.start_kg, x.load_unit, x.effort_kind, x.effort,
             x.rest_seconds, x.tempo, x.alternatives, x.note, x.unit, x.per_side, x.mode, x.rx
      from public.session_exercises x join public.exercises e on e.id = x.exercise_id
      where x.session_id = s.id and e.archived_at is null order by x.position;
    insert into public.programme_days (workspace_id, version_id, week, day, phase, session_id, rx)
      select ws, vid, d.week, d.day, d.phase, sid, d.rx from public.programme_days d where d.version_id = v.id and d.session_id = s.id;
  end loop;
  return pid;
end $$;

-- ---------- assign ----------
-- assign_programme, plus the calendar: a scheduled programme's sessions are planned for the client, with week 1
-- day 1 on the start date and the spacing between days kept. Weeks that repeat become one calendar rule.
create function public.assign_programme_from(client uuid, version uuid, starts date, at_time time)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cp public.client_profiles; v public.programme_versions; aid uuid; mid uuid; tz text; today date;
begin
  select * into cp from public.client_profiles where id = client;
  if cp.id is null or not coalesce(app.is_owner(cp.workspace_id), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if cp.archived_at is not null then raise exception 'client_archived' using errcode = 'P0001'; end if;
  select * into v from public.programme_versions pv where pv.id = assign_programme_from.version and pv.workspace_id = cp.workspace_id;
  if v.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if v.published_at is null then raise exception 'version_not_published' using errcode = '55000'; end if;
  today := app.local_today(cp.workspace_id);
  if v.weeks is not null and (starts is null or starts < today - 7 or starts > today + 180 or at_time is null or at_time <> date_trunc('minute', at_time)) then
    raise exception 'start_invalid' using errcode = 'P0001';
  end if;
  aid := public.assign_programme(client, v.id, starts);
  if v.weeks is null then return aid; end if;
  mid := app.membership_id(cp.workspace_id, array['owner']::public.member_role[]);
  select w.time_zone into tz from public.workspaces w where w.id = cp.workspace_id;
  -- An assignment replaced on its own first day still covers that day; its plan must not.
  delete from public.session_rules r where r.client_id = client and r.assignment_id <> aid and r.valid_from >= starts;
  update public.session_rules r set valid_to = starts - 1
   where r.client_id = client and r.assignment_id <> aid and (r.valid_to is null or r.valid_to >= starts);
  insert into public.session_rules (workspace_id, client_id, assignment_id, session_id, weekday, local_time, time_zone, valid_from, valid_to, created_by)
    select cp.workspace_id, client, aid, g.session_id, extract(isodow from starts + g.day - 1)::smallint, at_time, tz,
           starts + 7 * (min(g.week) - 1) + g.day - 1, starts + 7 * (max(g.week) - 1) + g.day - 1, mid
      from (select d.week::int as week, d.day::int as day, d.session_id,
                   d.week - row_number() over (partition by d.day, d.session_id order by d.week) as run
              from public.programme_days d where d.version_id = v.id) g
     group by g.day, g.session_id, g.run;
  return aid;
end $$;
revoke all on function public.assign_programme_from(uuid, uuid, date, time) from public, anon;
grant execute on function public.assign_programme_from(uuid, uuid, date, time) to authenticated;

-- ---------- logging: timed sets ----------
create or replace function public.log_workout_timed(ws uuid, request_id uuid, session uuid, on_date date, sets jsonb, started timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); wid uuid;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select id into wid from public.workout_logs where client_id = me and client_request_id = request_id;
  if wid is not null then return wid; end if;
  wid := public.log_workout(ws, request_id, session, on_date, sets);
  update public.workout_logs w set started_at = started
   where w.id = wid and started is not null and started <= w.completed_at and started >= w.completed_at - interval '6 hours';
  update public.set_logs s set warmup = true
   from jsonb_array_elements(sets) e
   where s.workout_id = wid and coalesce((e ->> 'warmup')::boolean, false)
     and s.exercise_id = (e ->> 'exercise_id')::uuid and s.set_number = (e ->> 'set_number')::smallint;
  update public.set_logs s set seconds = (e ->> 'seconds')::smallint, reps = 0
   from jsonb_array_elements(sets) e
   where s.workout_id = wid and nullif(e ->> 'seconds', '') is not null
     and s.exercise_id = (e ->> 'exercise_id')::uuid and s.set_number = (e ->> 'set_number')::smallint;
  return wid;
end $$;

-- ---------- weekly training summary ----------
-- As before for programmes without a schedule. With one, planned is the number of sessions scheduled between
-- that Monday and Sunday (null once the schedule has ended) and a session trained on two days counts twice.
create or replace function public.training_weekly(client uuid, from_week date, to_week date)
returns table (week_start date, version_id uuid, planned integer, completed integer, rate_pct integer)
language sql stable security invoker set search_path = '' as $$
  with weeks as (
    select g::date as w from generate_series(from_week, to_week, interval '7 days') g
    where extract(isodow from from_week) = 1 and to_week >= from_week and to_week - from_week <= 25 * 7
  ),
  full_week as (
    select weeks.w, a.version_id, a.scheduled,
           case when a.scheduled then
             (select nullif(count(*), 0)::int from public.programme_days d
               where d.version_id = a.version_id and a.starts_on + 7 * (d.week - 1) + d.day - 1 between weeks.w and weeks.w + 6)
           else (select count(*)::int from public.programme_sessions s where s.version_id = a.version_id) end as planned
    from weeks
    left join lateral (
      select pa.version_id, pa.starts_on, pv.weeks is not null as scheduled
      from public.programme_assignments pa join public.programme_versions pv on pv.id = pa.version_id
      where pa.client_id = client and pa.starts_on <= weeks.w and (pa.ends_on is null or pa.ends_on >= weeks.w + 6)
      order by pa.starts_on desc, pa.created_at desc limit 1
    ) a on true
  ),
  done as (
    select f.w,
           case when f.scheduled then count(distinct (l.session_id, l.local_date)) filter (where l.id is not null)
                else count(distinct l.session_id) end::int as all_sessions,
           case when f.scheduled then count(distinct (l.session_id, l.local_date)) filter (where l.version_id = f.version_id)
                else count(distinct l.session_id) filter (where l.version_id = f.version_id) end::int as of_version
    from full_week f
    left join public.workout_logs l on l.client_id = client and l.local_date between f.w and f.w + 6
    group by f.w, f.scheduled
  )
  select f.w, f.version_id, case when f.version_id is null then null else f.planned end,
         d.all_sessions,
         case when f.version_id is null or f.planned is null or f.planned = 0 then null
              else least(100, round(100.0 * d.of_version / f.planned))::int end
  from full_week f join done d on d.w = f.w
  where exists (select 1 from public.client_profiles cp where cp.id = client)
  order by f.w
$$;

-- ---------- read-only data for the coaching rules ----------
-- The weekly prescriptions, so a planned easier week or a new rep range is not read as a stall.
alter function app.ai_client_bundle(uuid, date, date) rename to ai_client_bundle_v2;
create function app.ai_client_bundle(client uuid, from_d date, to_d date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.ai_client_bundle_v2(client, from_d, to_d) || jsonb_build_object(
    'programme_days', coalesce((select jsonb_agg(jsonb_build_object('version_id', d.version_id, 'week', d.week, 'session', d.session_id, 'rx', d.rx, 'phase', d.phase) order by d.week, d.day)
       from public.programme_days d where d.version_id in (select a.version_id from public.programme_assignments a where a.client_id = client)), '[]'),
    'weekly_rx', coalesce((select jsonb_agg(jsonb_build_object('session', x.session_id, 'exercise', x.exercise_id, 'rx', x.rx))
       from public.session_exercises x join public.programme_sessions ps on ps.id = x.session_id
      where x.rx is not null and ps.version_id in (select a.version_id from public.programme_assignments a where a.client_id = client)), '[]'))
$$;
revoke all on function app.ai_client_bundle_v2(uuid, date, date), app.ai_client_bundle(uuid, date, date) from public, anon, authenticated;

-- ---------- export includes timed sets ----------
alter function app.client_export(uuid) rename to client_export_v16;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v16(client) || jsonb_build_object(
    'timed_sets', coalesce((select jsonb_agg(jsonb_build_object('date', w.local_date, 'exercise', e.name, 'set_number', s.set_number, 'seconds', s.seconds)
                              order by w.local_date, e.name, s.set_number)
                            from public.set_logs s join public.workout_logs w on w.id = s.workout_id join public.exercises e on e.id = s.exercise_id
                            where w.client_id = client and s.seconds is not null), '[]'))
$$;
revoke all on function app.client_export_v16(uuid), app.client_export(uuid) from public, anon, authenticated;
