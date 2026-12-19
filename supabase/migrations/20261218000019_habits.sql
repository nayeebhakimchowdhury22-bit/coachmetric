-- CM15 habits (alignment spec, phase 2).
--   * a coach builds reusable habits: yes/no, number, 1-10 scale or time of day; a success rule; daily or
--     N times a week; a tier (Foundation, Growth, Mastery); an optional short cue; optionally linked to steps
--     or sleep so the client does not enter the same number twice
--   * assignments to a client have start and end dates and may override the rule or weekly count; they can
--     be paused
--   * one value per assignment and local date, so a date gives at most one success however often it is sent
--   * unlock rule: Foundation is always open. Growth and Mastery open when every active Foundation assignment
--     reached at least 75% over the last 30 closed local days, each judged on its own unrounded ratio (no
--     pooling). Later tiers are gated on Foundation only. The first unlock is stored and never taken back
--     automatically. It is checked whenever progress is read and after every log, including corrections.
--     The client cannot log a locked habit (checked here, not only on the page).
-- Habit names and cues are written by the coach; client entries are numbers only (no free text).

create table public.habits (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  kind text not null check (kind in ('yesno', 'number', 'scale', 'time')),
  unit text check (char_length(unit) <= 12),
  rule_min numeric,
  rule_max numeric,
  per_week smallint check (per_week between 1 and 7),          -- null = every day
  tier text not null default 'foundation' check (tier in ('foundation', 'growth', 'mastery')),
  cue text check (char_length(cue) <= 140),
  metric_key text references public.metric_definitions (key) check (metric_key in ('steps', 'sleep_hours')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  check (metric_key is null or kind = 'number')
);
create unique index habits_name on public.habits (workspace_id, lower(name)) where archived_at is null;

create table public.habit_assignments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  habit_id uuid not null,
  starts_on date not null,
  ends_on date,
  rule_min numeric,            -- overrides; null = the habit's own
  rule_max numeric,
  per_week smallint check (per_week between 1 and 7),
  set_by uuid not null,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade,
  foreign key (workspace_id, habit_id) references public.habits (workspace_id, id),
  foreign key (workspace_id, set_by) references public.memberships (workspace_id, id)
);
create index habit_assignments_client on public.habit_assignments (client_id, starts_on);

create table public.habit_pauses (
  assignment_id uuid not null references public.habit_assignments (id) on delete cascade,
  starts_on date not null,
  ends_on date,
  primary key (assignment_id, starts_on),
  check (ends_on is null or ends_on >= starts_on)
);
create unique index habit_pauses_one_open on public.habit_pauses (assignment_id) where ends_on is null;

create table public.habit_entries (
  assignment_id uuid not null references public.habit_assignments (id) on delete cascade,
  workspace_id uuid not null,
  client_id uuid not null,
  local_date date not null,
  value numeric not null,
  updated_at timestamptz not null default now(),
  primary key (assignment_id, local_date),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create index habit_entries_client on public.habit_entries (client_id, local_date);

-- The first time a client's Growth and Mastery tiers opened. Kept so a later dip never locks them again.
create table public.habit_unlocks (
  workspace_id uuid not null,
  client_id uuid not null,
  tier text not null check (tier in ('growth', 'mastery')),
  unlocked_at timestamptz not null default now(),
  constraint habit_unlocks_pkey primary key (client_id, tier),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);

alter table public.habits enable row level security;
alter table public.habit_assignments enable row level security;
alter table public.habit_pauses enable row level security;
alter table public.habit_entries enable row level security;
alter table public.habit_unlocks enable row level security;
revoke all on public.habits, public.habit_assignments, public.habit_pauses, public.habit_entries, public.habit_unlocks from anon, authenticated;
grant select on public.habits, public.habit_assignments, public.habit_pauses, public.habit_entries, public.habit_unlocks to authenticated;
create policy owner_or_self_read on public.habit_unlocks for select to authenticated
  using ((select app.is_owner(workspace_id)) or client_id = (select app.my_client(workspace_id)));
create policy owner_or_assigned on public.habits for select to authenticated
  using ((select app.is_owner(workspace_id)) or exists (select 1 from public.habit_assignments a
         where a.habit_id = habits.id and a.client_id = (select app.my_client(a.workspace_id))));
create policy owner_or_self_read on public.habit_assignments for select to authenticated
  using ((select app.is_owner(workspace_id)) or client_id = (select app.my_client(workspace_id)));
create policy via_assignment on public.habit_pauses for select to authenticated
  using (exists (select 1 from public.habit_assignments a where a.id = assignment_id));
create policy owner_or_self_read on public.habit_entries for select to authenticated
  using ((select app.is_owner(workspace_id)) or client_id = (select app.my_client(workspace_id)));
create trigger audit after insert or update or delete on public.habits for each row execute function app.audit_trigger();
create trigger audit after insert or update or delete on public.habit_assignments for each row execute function app.audit_trigger();
create trigger audit after insert or update or delete on public.habit_unlocks for each row execute function app.audit_trigger();

-- ---------- rules ----------
-- A rule is valid for its kind: yes/no has none; number and scale need a minimum, a maximum or both;
-- time needs a window in minutes after midnight (0 to 1439) that may cross midnight.
create function app.habit_rule_ok(kind text, lo numeric, hi numeric) returns boolean language sql immutable set search_path = '' as $$
  select case kind
    when 'yesno' then lo is null and hi is null
    when 'number' then (lo is not null or hi is not null) and coalesce(lo, 0) >= 0 and coalesce(hi, 0) <= 100000 and (lo is null or hi is null or lo <= hi)
    when 'scale' then (lo is not null or hi is not null) and coalesce(lo, 1) between 1 and 10 and coalesce(hi, 10) between 1 and 10 and (lo is null or hi is null or lo <= hi)
    when 'time' then lo is not null and hi is not null and lo between 0 and 1439 and hi between 0 and 1439 and lo <> hi
    else false end
$$;

create function app.habit_success(kind text, lo numeric, hi numeric, v numeric) returns boolean language sql immutable set search_path = '' as $$
  select case
    when v is null then false
    when kind = 'yesno' then v = 1
    when kind = 'time' and lo > hi then v >= lo or v <= hi     -- window crosses midnight
    else (lo is null or v >= lo) and (hi is null or v <= hi) end
$$;

-- ---------- progress ----------
-- Successes and opportunities for one assignment over [from_d, to_d] (inclusive), using the effective rule.
-- Daily: each eligible date is one opportunity. N a week: only full ISO weeks that are wholly eligible count,
-- N opportunities each, successes capped at N. Eligible = inside the assignment and not paused.
create function app.habit_tally(a uuid, from_d date, to_d date)
returns table (successes integer, opportunities integer) language sql stable security definer set search_path = '' as $$
  with x as (
    select ha.*, h.kind, h.metric_key, coalesce(ha.rule_min, h.rule_min) lo, coalesce(ha.rule_max, h.rule_max) hi,
           coalesce(ha.per_week, h.per_week) n
    from public.habit_assignments ha join public.habits h on h.id = ha.habit_id where ha.id = a
  ),
  days as (
    select d::date d from x, generate_series(greatest(from_d, x.starts_on), least(to_d, coalesce(x.ends_on, to_d)), interval '1 day') d
    where not exists (select 1 from public.habit_pauses p where p.assignment_id = a and d::date >= p.starts_on and (p.ends_on is null or d::date <= p.ends_on))
  ),
  hits as (
    select days.d, app.habit_success(x.kind, x.lo, x.hi,
             case when x.metric_key is null then (select e.value from public.habit_entries e where e.assignment_id = a and e.local_date = days.d)
                  else (select o.value from public.metric_observations o where o.client_id = x.client_id and o.metric_key = x.metric_key and o.local_date = days.d) end) ok
    from days, x
  ),
  weeks as (
    select date_trunc('week', d)::date w, count(*) eligible, count(*) filter (where ok) s from hits group by 1
  )
  select case when (select n from x) is null then (select count(*) filter (where ok) from hits)::int
              else coalesce((select sum(least(s, (select n from x))) from weeks where eligible = 7 and w >= from_d and w + 6 <= to_d), 0)::int end,
         case when (select n from x) is null then (select count(*) from hits)::int
              else coalesce((select count(*) * (select n from x) from weeks where eligible = 7 and w >= from_d and w + 6 <= to_d), 0)::int end
$$;
revoke all on function app.habit_tally(uuid, date, date) from public, anon, authenticated;

-- Each assignment that is active today, with its 30-day evidence and whether its tier is open.
-- Volatile because it stores the first unlock: Growth and Mastery open together once every active
-- Foundation assignment is met, and stay open after that.
create function public.habit_progress(client uuid)
returns table (assignment_id uuid, tier text, successes integer, opportunities integer, met boolean, unlocked boolean)
language plpgsql volatile security definer set search_path = '' as $$
declare cp public.client_profiles; today date;
begin
  select * into cp from public.client_profiles where id = client;
  if cp.id is null or not coalesce(app.is_owner(cp.workspace_id) or app.my_client(cp.workspace_id) = cp.id, false) then return; end if;
  today := app.local_today(cp.workspace_id);
  return query
  with a as (
    select ha.id, h.tier, t.successes, t.opportunities
    from public.habit_assignments ha join public.habits h on h.id = ha.habit_id,
         lateral app.habit_tally(ha.id, today - 30, today - 1) t
    where ha.client_id = client and ha.starts_on <= today and (ha.ends_on is null or ha.ends_on >= today)
  ), r as (
    select a.*, (a.opportunities > 0 and a.successes::numeric / a.opportunities >= 0.75) as is_met from a
  ), f as (
    select exists (select 1 from r where r.tier = 'foundation')
           and not exists (select 1 from r where r.tier = 'foundation' and not r.is_met) as open
  ), ins as (
    insert into public.habit_unlocks (workspace_id, client_id, tier)
    select cp.workspace_id, cp.id, x.t from f, unnest(array['growth', 'mastery']) x(t) where f.open
    on conflict on constraint habit_unlocks_pkey do nothing
    returning habit_unlocks.tier as t
  ), u as (
    select hu.tier as t from public.habit_unlocks hu where hu.client_id = client
    union select ins.t from ins
  )
  select r.id, r.tier, r.successes, r.opportunities, r.is_met,
         r.tier = 'foundation' or (select f.open from f) or exists (select 1 from u where u.t = r.tier)
  from r;
end $$;
revoke all on function public.habit_progress(uuid) from public;
grant execute on function public.habit_progress(uuid) to authenticated;

-- ---------- coach functions ----------
create function public.save_habit(ws uuid, habit uuid, name text, kind text, unit text, rule_min numeric, rule_max numeric,
  per_week smallint, tier text, cue text, metric_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare mid uuid := app.membership_id(ws, array['owner']::public.member_role[]); hid uuid;
begin
  if mid is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('habit:' || mid, 120, 3600);
  if name is null or char_length(btrim(name)) not between 1 and 60 then raise exception 'habit_name_invalid' using errcode = 'P0001'; end if;
  if kind is null or kind not in ('yesno', 'number', 'scale', 'time') or tier is null or tier not in ('foundation', 'growth', 'mastery')
     or char_length(unit) > 12 or char_length(cue) > 140 or (per_week is not null and per_week not between 1 and 7)
     or (metric_key is not null and (metric_key not in ('steps', 'sleep_hours') or kind <> 'number')) then
    raise exception 'habit_fields_invalid' using errcode = 'P0001';
  end if;
  if not app.habit_rule_ok(kind, rule_min, rule_max) then raise exception 'habit_rule_invalid' using errcode = 'P0001'; end if;
  begin
    if habit is null then
      insert into public.habits (workspace_id, name, kind, unit, rule_min, rule_max, per_week, tier, cue, metric_key)
        values (ws, btrim(name), kind, nullif(btrim(unit), ''), rule_min, rule_max, per_week, tier, nullif(btrim(cue), ''), metric_key)
        returning id into hid;
    else
      -- Changing the kind would make earlier entries mean something else, so it is refused once there are entries.
      if exists (select 1 from public.habits h where h.id = habit and h.workspace_id = ws and h.kind <> save_habit.kind)
         and exists (select 1 from public.habit_entries e join public.habit_assignments a on a.id = e.assignment_id where a.habit_id = habit) then
        raise exception 'habit_kind_locked' using errcode = 'P0001';
      end if;
      update public.habits h set name = btrim(save_habit.name), kind = save_habit.kind, unit = nullif(btrim(save_habit.unit), ''),
        rule_min = save_habit.rule_min, rule_max = save_habit.rule_max, per_week = save_habit.per_week, tier = save_habit.tier,
        cue = nullif(btrim(save_habit.cue), ''), metric_key = save_habit.metric_key
       where h.id = habit and h.workspace_id = ws
       returning h.id into hid;
      if hid is null then raise exception 'habit_not_found' using errcode = 'P0001'; end if;
    end if;
  exception when unique_violation then
    raise exception 'habit_name_taken' using errcode = 'P0001';
  end;
  return hid;
end $$;
revoke all on function public.save_habit(uuid, uuid, text, text, text, numeric, numeric, smallint, text, text, text) from public;
grant execute on function public.save_habit(uuid, uuid, text, text, text, numeric, numeric, smallint, text, text, text) to authenticated;

create function public.archive_habit(ws uuid, habit uuid, archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.habits h set archived_at = case when archived then coalesce(h.archived_at, now()) else null end where h.id = habit and h.workspace_id = ws;
  if not found then raise exception 'habit_not_found' using errcode = 'P0001'; end if;
exception when unique_violation then
  raise exception 'habit_name_taken' using errcode = 'P0001';
end $$;
revoke all on function public.archive_habit(uuid, uuid, boolean) from public;
grant execute on function public.archive_habit(uuid, uuid, boolean) to authenticated;

create function public.assign_habit(client uuid, habit uuid, starts date, ends date, rule_min numeric, rule_max numeric, per_week smallint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cp public.client_profiles; h public.habits; mid uuid; aid uuid; today date;
begin
  select * into cp from public.client_profiles where id = client;
  if cp.id is null or not app.is_owner(cp.workspace_id) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if cp.archived_at is not null then raise exception 'client_archived' using errcode = 'P0001'; end if;
  mid := app.membership_id(cp.workspace_id, array['owner']::public.member_role[]);
  select * into h from public.habits where id = habit and workspace_id = cp.workspace_id and archived_at is null;
  if h.id is null then raise exception 'habit_not_found' using errcode = 'P0001'; end if;
  today := app.local_today(cp.workspace_id);
  if starts is null or starts < today - 7 or starts > today + 60 or (ends is not null and ends < starts) then
    raise exception 'habit_dates_invalid' using errcode = 'P0001';
  end if;
  if (rule_min is not null or rule_max is not null) and not app.habit_rule_ok(h.kind, coalesce(rule_min, h.rule_min), coalesce(rule_max, h.rule_max)) then
    raise exception 'habit_rule_invalid' using errcode = 'P0001';
  end if;
  if per_week is not null and per_week not between 1 and 7 then raise exception 'habit_rule_invalid' using errcode = 'P0001'; end if;
  if exists (select 1 from public.habit_assignments a where a.client_id = client and a.habit_id = habit
             and a.starts_on <= coalesce(ends, 'infinity'::date) and coalesce(a.ends_on, 'infinity'::date) >= starts) then
    raise exception 'habit_already_assigned' using errcode = 'P0001';
  end if;
  perform app.rate_limit('habit:' || mid, 120, 3600);
  insert into public.habit_assignments (workspace_id, client_id, habit_id, starts_on, ends_on, rule_min, rule_max, per_week, set_by)
    values (cp.workspace_id, client, habit, starts, ends, rule_min, rule_max, per_week, mid) returning id into aid;
  return aid;
end $$;
revoke all on function public.assign_habit(uuid, uuid, date, date, numeric, numeric, smallint) from public;
grant execute on function public.assign_habit(uuid, uuid, date, date, numeric, numeric, smallint) to authenticated;

-- pause: true pauses from today, false resumes today; end: ends the assignment yesterday (or removes a future one).
create function public.change_habit_assignment(assignment uuid, action text)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.habit_assignments; today date;
begin
  select * into a from public.habit_assignments where id = assignment for update;
  if a.id is null or not app.is_owner(a.workspace_id) then raise exception 'not_found' using errcode = 'P0001'; end if;
  today := app.local_today(a.workspace_id);
  if action = 'pause' then
    if not exists (select 1 from public.habit_pauses p where p.assignment_id = a.id and p.ends_on is null) then
      insert into public.habit_pauses (assignment_id, starts_on) values (a.id, today)
        on conflict (assignment_id, starts_on) do update set ends_on = null;
    end if;
  elsif action = 'resume' then
    -- A pause that began today is simply removed; an older one ends yesterday.
    delete from public.habit_pauses p where p.assignment_id = a.id and p.ends_on is null and p.starts_on >= today;
    update public.habit_pauses p set ends_on = today - 1 where p.assignment_id = a.id and p.ends_on is null;
  elsif action = 'end' then
    if a.starts_on >= today then delete from public.habit_assignments where id = a.id;
    else update public.habit_assignments set ends_on = least(coalesce(ends_on, today - 1), today - 1) where id = a.id; end if;
  else
    raise exception 'habit_fields_invalid' using errcode = 'P0001';
  end if;
end $$;
revoke all on function public.change_habit_assignment(uuid, text) from public;
grant execute on function public.change_habit_assignment(uuid, text) to authenticated;

-- ---------- client ----------
-- Records today's value (or corrects it). Yesterday is allowed too, for a late entry. Returns whether it counts as a success.
create function public.log_habit(ws uuid, assignment uuid, on_date date, value numeric)
returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); a public.habit_assignments; h public.habits; today date; open boolean;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into a from public.habit_assignments where id = assignment and client_id = me;
  if a.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  select * into h from public.habits where id = a.habit_id;
  today := app.local_today(ws);
  if on_date is null or on_date > today or on_date < today - 1 or on_date < a.starts_on or (a.ends_on is not null and on_date > a.ends_on) then
    raise exception 'date_out_of_window' using errcode = 'P0001';
  end if;
  if h.metric_key is not null then raise exception 'habit_linked' using errcode = 'P0001'; end if;
  if exists (select 1 from public.habit_pauses p where p.assignment_id = a.id and on_date >= p.starts_on and (p.ends_on is null or on_date <= p.ends_on)) then
    raise exception 'habit_paused' using errcode = 'P0001';
  end if;
  select p.unlocked into open from public.habit_progress(me) p where p.assignment_id = a.id;
  if not coalesce(open, false) then raise exception 'habit_locked' using errcode = 'P0001'; end if;
  if value is null
     or (h.kind = 'yesno' and value not in (0, 1))
     or (h.kind = 'scale' and (value <> trunc(value) or value not between 1 and 10))
     or (h.kind = 'number' and value not between 0 and 100000)
     or (h.kind = 'time' and (value <> trunc(value) or value not between 0 and 1439)) then
    raise exception 'habit_value_invalid' using errcode = 'P0001';
  end if;
  perform app.rate_limit('habitlog:' || me, 300, 3600);
  insert into public.habit_entries (assignment_id, workspace_id, client_id, local_date, value)
    values (a.id, ws, me, on_date, value)
    on conflict (assignment_id, local_date) do update set value = excluded.value, updated_at = now();
  perform 1 from public.habit_progress(me); -- a corrected day can open the next tier
  return app.habit_success(h.kind, coalesce(a.rule_min, h.rule_min), coalesce(a.rule_max, h.rule_max), value);
end $$;
revoke all on function public.log_habit(uuid, uuid, date, numeric) from public;
grant execute on function public.log_habit(uuid, uuid, date, numeric) to authenticated;

-- ---------- export ----------
alter function app.client_export(uuid) rename to client_export_v6;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v6(client) || jsonb_build_object(
    'habits', coalesce((select jsonb_agg(jsonb_build_object('habit', h.name, 'starts_on', a.starts_on, 'ends_on', a.ends_on,
                 'entries', (select coalesce(jsonb_agg(jsonb_build_object('date', e.local_date, 'value', e.value) order by e.local_date), '[]')
                             from public.habit_entries e where e.assignment_id = a.id))
                 order by a.starts_on) from public.habit_assignments a join public.habits h on h.id = a.habit_id where a.client_id = client), '[]'),
    'habit_tiers_opened', coalesce((select jsonb_agg(jsonb_build_object('tier', u.tier, 'opened_at', u.unlocked_at) order by u.unlocked_at)
                 from public.habit_unlocks u where u.client_id = client), '[]'))
$$;
revoke all on function app.client_export(uuid) from public, anon, authenticated;
