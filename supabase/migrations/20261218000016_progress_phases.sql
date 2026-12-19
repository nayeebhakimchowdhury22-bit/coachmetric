-- CM09 weight and progress (alignment spec, phase 2).
--   * body weight keeps what the client typed and its unit; pounds become kilograms with 0.45359237
--     before any averaging, and the stored kilograms keep three decimals so means are not rounded twice
--   * a coach sets a phase for a client: goal (lose, gain, maintain), start date, optional planned weekly
--     rate in percent of body weight and optional starting weight. One open phase per client.
-- Flags themselves are worked out on the page from dated records; nothing here stores a flag.

-- ---------- weight as entered ----------
alter table public.metric_observations
  add column raw_value numeric,
  add column raw_unit text check (raw_unit in ('kg', 'lb')),
  add constraint metric_observations_raw_pair check ((raw_value is null) = (raw_unit is null)),
  add constraint metric_observations_raw_weight check (raw_unit is null or metric_key = 'weight');

-- Saves one day's weight from what the client typed. Same outcomes and conflict rules as save_metric.
create function public.save_weight(ws uuid, on_date date, raw_value numeric, raw_unit text, expected_version integer)
returns table (outcome text, version integer) language plpgsql security definer set search_path = '' as $$
declare kg numeric; r record; v integer;
begin
  if raw_value is not null and (raw_unit is null or raw_unit not in ('kg', 'lb')) then
    raise exception 'unit_invalid' using errcode = 'P0001';
  end if;
  if raw_value is not null then
    kg := round(case when raw_unit = 'lb' then raw_value * 0.45359237 else raw_value end, 3);
  end if;
  select * into r from public.save_metric(ws, 'weight', on_date, kg, expected_version) s;
  if raw_value is not null then
    update public.metric_observations o
       set raw_value = save_weight.raw_value, raw_unit = save_weight.raw_unit
     where o.client_id = app.my_active_client(ws) and o.metric_key = 'weight' and o.local_date = on_date
       and (o.raw_value is distinct from save_weight.raw_value or o.raw_unit is distinct from save_weight.raw_unit)
    returning o.version into v; -- the row trigger counts this write too, so report the version it ends on
  end if;
  outcome := r.outcome; version := coalesce(v, r.version); return next;
end $$;
revoke all on function public.save_weight(uuid, date, numeric, text, integer) from public;
grant execute on function public.save_weight(uuid, date, numeric, text, integer) to authenticated;

-- ---------- phases ----------
create table public.client_phases (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  goal text not null check (goal in ('lose', 'gain', 'maintain')),
  starts_on date not null,
  ends_on date,
  planned_rate_pct numeric check (planned_rate_pct > 0 and planned_rate_pct <= 2),
  baseline_kg numeric check (baseline_kg between 30 and 300),
  set_by uuid not null,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  check (goal <> 'maintain' or planned_rate_pct is null),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade,
  foreign key (workspace_id, set_by) references public.memberships (workspace_id, id)
);
create unique index client_phases_one_open on public.client_phases (client_id) where ends_on is null;
create index client_phases_range on public.client_phases (client_id, starts_on);
alter table public.client_phases enable row level security;
revoke all on public.client_phases from anon, authenticated;
grant select on public.client_phases to authenticated;
create policy owner_or_self_read on public.client_phases for select to authenticated
  using ((select app.is_owner(workspace_id)) or client_id = (select app.my_client(workspace_id)));
create trigger audit after insert or update or delete on public.client_phases
  for each row execute function app.audit_trigger();

-- Starts a phase. The open phase ends the day before; one that starts on or after the new date is refused.
create function public.start_client_phase(client uuid, name text, goal text, starts date, planned_rate numeric, baseline numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cp public.client_profiles; mid uuid; cur public.client_phases; pid uuid;
begin
  select * into cp from public.client_profiles where id = client;
  if cp.id is null or not app.is_owner(cp.workspace_id) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if cp.archived_at is not null then raise exception 'client_archived' using errcode = 'P0001'; end if;
  mid := app.membership_id(cp.workspace_id, array['owner']::public.member_role[]);
  if name is null or char_length(btrim(name)) not between 1 and 60 then raise exception 'phase_name_invalid' using errcode = 'P0001'; end if;
  if goal is null or goal not in ('lose', 'gain', 'maintain') then raise exception 'phase_goal_invalid' using errcode = 'P0001'; end if;
  if starts is null or starts > app.local_today(cp.workspace_id) + 60 or starts < app.local_today(cp.workspace_id) - 365 then
    raise exception 'phase_dates_invalid' using errcode = 'P0001';
  end if;
  if planned_rate is not null and (goal = 'maintain' or planned_rate <= 0 or planned_rate > 2) then
    raise exception 'phase_rate_invalid' using errcode = 'P0001';
  end if;
  if baseline is not null and (baseline < 30 or baseline > 300) then raise exception 'phase_baseline_invalid' using errcode = 'P0001'; end if;
  perform app.rate_limit('phase:' || mid, 30, 3600);

  select * into cur from public.client_phases p where p.client_id = client and p.ends_on is null for update;
  if cur.id is not null then
    if cur.starts_on >= starts then raise exception 'phase_dates_invalid' using errcode = 'P0001'; end if;
    update public.client_phases set ends_on = starts - 1 where id = cur.id;
  end if;
  insert into public.client_phases (workspace_id, client_id, name, goal, starts_on, planned_rate_pct, baseline_kg, set_by)
    values (cp.workspace_id, client, btrim(name), goal, starts, planned_rate, round(baseline, 1), mid)
    returning id into pid;
  return pid;
end $$;
revoke all on function public.start_client_phase(uuid, text, text, date, numeric, numeric) from public;
grant execute on function public.start_client_phase(uuid, text, text, date, numeric, numeric) to authenticated;

-- Ends the open phase on a date (not before it started).
create function public.end_client_phase(client uuid, on_date date)
returns void language plpgsql security definer set search_path = '' as $$
declare cp public.client_profiles; cur public.client_phases;
begin
  select * into cp from public.client_profiles where id = client;
  if cp.id is null or not app.is_owner(cp.workspace_id) then raise exception 'not_found' using errcode = 'P0001'; end if;
  select * into cur from public.client_phases p where p.client_id = client and p.ends_on is null for update;
  if cur.id is null then return; end if;
  if on_date is null or on_date < cur.starts_on then raise exception 'phase_dates_invalid' using errcode = 'P0001'; end if;
  update public.client_phases set ends_on = on_date where id = cur.id;
end $$;
revoke all on function public.end_client_phase(uuid, date) from public;
grant execute on function public.end_client_phase(uuid, date) to authenticated;

-- ---------- export includes phases and weight as typed ----------
alter function app.client_export(uuid) rename to client_export_v4;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v4(client) || jsonb_build_object(
    'phases', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'goal', p.goal, 'starts_on', p.starts_on,
                 'ends_on', p.ends_on, 'planned_weekly_rate_pct', p.planned_rate_pct, 'starting_weight_kg', p.baseline_kg)
                 order by p.starts_on) from public.client_phases p where p.client_id = client), '[]'),
    'weight_as_entered', coalesce((select jsonb_agg(jsonb_build_object('date', o.local_date, 'value', o.raw_value, 'unit', o.raw_unit)
                 order by o.local_date) from public.metric_observations o
                 where o.client_id = client and o.metric_key = 'weight' and o.raw_value is not null), '[]'))
$$;
revoke all on function app.client_export(uuid) from public, anon, authenticated;
