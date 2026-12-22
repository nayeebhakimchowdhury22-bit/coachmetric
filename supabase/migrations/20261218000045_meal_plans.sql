-- Nutrition Planning: the coach sets a client's meals for training days and for non-training days (Meal 1, Meal 2, …,
-- each with protein, carbs, fat and calories). In the daily check-in the client answers whether they stuck to them,
-- Yes or No, with an optional comment, and the coach reads the answers in the weekly check-in review.
-- Additive only: two new tables and their functions.

-- ---------- the plan ----------
-- One row is one whole day of meals. Meals are numbered by their place in the list, and are always read and written
-- together, so they live in one column: [{"foods": text|null, "protein_g": n, "carbs_g": n, "fat_g": n, "kcal": n}].
create function app.meals_valid(meals jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare m jsonb; k text; top numeric;
begin
  if meals is null or jsonb_typeof(meals) <> 'array' or jsonb_array_length(meals) not between 1 and 12 then return false; end if;
  for m in select value from jsonb_array_elements(meals) loop
    if jsonb_typeof(m) <> 'object' or (m - array['foods', 'protein_g', 'carbs_g', 'fat_g', 'kcal']) <> '{}'::jsonb then return false; end if;
    if jsonb_typeof(coalesce(m->'foods', 'null')) not in ('string', 'null') or char_length(coalesce(m->>'foods', '')) > 500 then return false; end if;
    foreach k in array array['protein_g', 'carbs_g', 'fat_g', 'kcal'] loop
      top := case k when 'protein_g' then 500 when 'carbs_g' then 800 when 'fat_g' then 400 else 5000 end;
      if jsonb_typeof(m->k) is distinct from 'number' then return false; end if;
      if (m->>k)::numeric not between 0 and top then return false; end if;
    end loop;
  end loop;
  return true;
end $$;

create table public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  day_type text not null check (day_type in ('training', 'rest')),
  meals jsonb not null check (app.meals_valid(meals)),
  starts_on date not null,
  ends_on date,
  set_by uuid not null,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade,
  foreign key (workspace_id, set_by) references public.memberships (workspace_id, id)
);
create unique index meal_plans_one_open on public.meal_plans (client_id, day_type) where ends_on is null;
create index meal_plans_range on public.meal_plans (client_id, starts_on);
create index meal_plans_workspace_open on public.meal_plans (workspace_id) where ends_on is null;
alter table public.meal_plans enable row level security;
revoke all on public.meal_plans from public, anon, authenticated;
grant select on public.meal_plans to authenticated;
create policy owner_or_self_read on public.meal_plans for select to authenticated
  using (app.is_owner(workspace_id) or client_id = app.my_client(workspace_id));

-- The coach sets (or, with null or an empty list, removes) the meals for one kind of day, from today. Earlier days
-- keep the meals they had.
create function public.set_meal_plan(client uuid, p_day_type text, p_meals jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare ws uuid; me uuid; today date; open_p public.meal_plans; clearing boolean;
begin
  select workspace_id into ws from public.client_profiles where id = client and archived_at is null for update;
  me := case when ws is null then null else app.membership_id(ws, array['owner']::public.member_role[]) end;
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  clearing := p_meals is null or p_meals in ('[]'::jsonb, 'null'::jsonb);
  if p_day_type is null or p_day_type not in ('training', 'rest') or (not clearing and not app.meals_valid(p_meals)) then
    raise exception 'meal_plan_invalid' using errcode = 'P0001';
  end if;
  today := app.local_today(ws);
  select * into open_p from public.meal_plans p where p.client_id = client and p.day_type = p_day_type and p.ends_on is null;
  if open_p.id is not null then
    if not clearing and open_p.meals = p_meals then return; end if;
    if open_p.starts_on >= today then delete from public.meal_plans where id = open_p.id;
    else update public.meal_plans set ends_on = today - 1 where id = open_p.id; end if;
  end if;
  if not clearing then
    insert into public.meal_plans (workspace_id, client_id, day_type, meals, starts_on, set_by) values (ws, client, p_day_type, p_meals, today, me);
  end if;
  perform app.write_audit(ws, 'set', 'meal_plans', client::text);
end $$;
revoke all on function public.set_meal_plan(uuid, text, jsonb) from public, anon;
grant execute on function public.set_meal_plan(uuid, text, jsonb) to authenticated;

-- ---------- the client's daily answer ----------
create table public.meal_adherence (
  workspace_id uuid not null,
  client_id uuid not null,
  local_date date not null,
  day_type text not null check (day_type in ('training', 'rest')),
  adhered boolean not null,
  comment text check (char_length(comment) <= 1000),
  -- The meals this answer is about, kept as they were, so changing the plan later never rewrites what was answered.
  meals jsonb not null check (app.meals_valid(meals)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (client_id, local_date),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create index meal_adherence_workspace on public.meal_adherence (workspace_id, local_date);
alter table public.meal_adherence enable row level security;
revoke all on public.meal_adherence from public, anon, authenticated;
grant select on public.meal_adherence to authenticated;
create policy owner_or_self_read on public.meal_adherence for select to authenticated
  using (app.is_owner(workspace_id) or client_id = app.my_client(workspace_id));

-- One answer a day: saving again changes it. Same window as other daily entries, and only for a day that had meals.
create function public.save_meal_adherence(ws uuid, p_date date, p_day_type text, p_adhered boolean, p_comment text)
returns void language plpgsql security definer set search_path = '' as $$
declare client uuid := app.my_active_client(ws); today date; plan jsonb;
begin
  if client is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('adherence:' || client, 200, 3600);
  today := app.local_today(ws);
  if p_date is null or p_date > today or p_date < today - 30 then raise exception 'date_out_of_window' using errcode = '22008'; end if;
  if p_adhered is null or p_day_type is null or p_day_type not in ('training', 'rest') or char_length(coalesce(p_comment, '')) > 1000 then
    raise exception 'adherence_invalid' using errcode = 'P0001';
  end if;
  select p.meals into plan from public.meal_plans p
   where p.client_id = client and p.day_type = p_day_type and p.starts_on <= p_date and (p.ends_on is null or p.ends_on >= p_date);
  if plan is null then
    -- The coach may have removed the meals since; an answer already given for that kind of day can still be corrected.
    select a.meals into plan from public.meal_adherence a where a.client_id = client and a.local_date = p_date and a.day_type = p_day_type;
  end if;
  if plan is null then raise exception 'no_meal_plan' using errcode = 'P0001'; end if;
  insert into public.meal_adherence as a (workspace_id, client_id, local_date, day_type, adhered, comment, meals)
    values (ws, client, p_date, p_day_type, p_adhered, nullif(btrim(p_comment), ''), plan)
  on conflict (client_id, local_date) do update set adhered = excluded.adhered, comment = excluded.comment, updated_at = now(),
    meals = case when a.day_type = excluded.day_type then a.meals else excluded.meals end, day_type = excluded.day_type;
end $$;
revoke all on function public.save_meal_adherence(uuid, date, text, boolean, text) from public, anon;
grant execute on function public.save_meal_adherence(uuid, date, text, boolean, text) to authenticated;

-- ---------- export ----------
alter function app.client_export(uuid) rename to client_export_v17;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v17(client) || jsonb_build_object(
    'meal_plans', coalesce((select jsonb_agg(jsonb_build_object('day_type', p.day_type, 'from', p.starts_on, 'to', p.ends_on, 'meals', p.meals)
               order by p.starts_on, p.day_type) from public.meal_plans p where p.client_id = client), '[]'),
    'meal_adherence', coalesce((select jsonb_agg(jsonb_build_object('date', a.local_date, 'day_type', a.day_type, 'adhered', a.adhered,
               'comment', a.comment, 'meals', a.meals) order by a.local_date) from public.meal_adherence a where a.client_id = client), '[]'))
$$;
revoke all on function app.client_export_v17(uuid), app.client_export(uuid), app.meals_valid(jsonb) from public, anon, authenticated;
