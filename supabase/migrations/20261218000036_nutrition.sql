-- Nutrition: a client logs meals (time, name, optional calories and macros, an optional photo, a note) and the
-- coach can set daily targets and leave feedback on a meal. Additive only: two new tables and their functions.
-- An unlogged meal is simply absent; nothing here ever stores or implies a zero for a meal nobody logged.

-- ---------- targets ----------
create table public.nutrition_targets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  kcal integer check (kcal between 500 and 10000),
  protein_g numeric(6, 1) check (protein_g between 0 and 1000),
  carbs_g numeric(6, 1) check (carbs_g between 0 and 1500),
  fat_g numeric(6, 1) check (fat_g between 0 and 600),
  starts_on date not null,
  ends_on date,
  set_by uuid not null,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  check (kcal is not null or protein_g is not null or carbs_g is not null or fat_g is not null),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade,
  foreign key (workspace_id, set_by) references public.memberships (workspace_id, id)
);
create unique index nutrition_targets_one_open on public.nutrition_targets (client_id) where ends_on is null;
create index nutrition_targets_range on public.nutrition_targets (client_id, starts_on);
alter table public.nutrition_targets enable row level security;
revoke all on public.nutrition_targets from public, anon, authenticated;
grant select on public.nutrition_targets to authenticated;
create policy owner_or_self_read on public.nutrition_targets for select to authenticated
  using (app.is_owner(workspace_id) or client_id = app.my_client(workspace_id));

-- The coach sets (or, with every value null, removes) the daily targets from a date onward. History is kept.
create function public.set_nutrition_targets(client uuid, p_kcal integer, p_protein numeric, p_carbs numeric, p_fat numeric, starts date)
returns void language plpgsql security definer set search_path = '' as $$
declare ws uuid; me uuid; open_t public.nutrition_targets;
begin
  select workspace_id into ws from public.client_profiles where id = client and archived_at is null;
  me := case when ws is null then null else app.membership_id(ws, array['owner']::public.member_role[]) end;
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if (p_kcal is not null and p_kcal not between 500 and 10000) or (p_protein is not null and p_protein not between 0 and 1000)
     or (p_carbs is not null and p_carbs not between 0 and 1500) or (p_fat is not null and p_fat not between 0 and 600) then
    raise exception 'value_out_of_range' using errcode = '22003';
  end if;
  if starts is null or starts < app.local_today(ws) - 7 or starts > app.local_today(ws) + 60 then
    raise exception 'date_out_of_window' using errcode = '22008';
  end if;
  select * into open_t from public.nutrition_targets t where t.client_id = client and t.ends_on is null for update;
  if open_t.id is not null then
    if open_t.starts_on >= starts then delete from public.nutrition_targets where id = open_t.id;
    else update public.nutrition_targets set ends_on = starts - 1 where id = open_t.id; end if;
  end if;
  if exists (select 1 from public.nutrition_targets t where t.client_id = client and t.starts_on >= starts) then
    raise exception 'target_overlap' using errcode = '23P01';
  end if;
  if coalesce(p_kcal::numeric, p_protein, p_carbs, p_fat) is not null then
    insert into public.nutrition_targets (workspace_id, client_id, kcal, protein_g, carbs_g, fat_g, starts_on, set_by)
      values (ws, client, p_kcal, p_protein, p_carbs, p_fat, starts, me);
  end if;
  perform app.write_audit(ws, 'set', 'nutrition_targets', client::text);
end $$;
revoke all on function public.set_nutrition_targets(uuid, integer, numeric, numeric, numeric, date) from public, anon;
grant execute on function public.set_nutrition_targets(uuid, integer, numeric, numeric, numeric, date) to authenticated;

-- ---------- meals ----------
create table public.meals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  local_date date not null,
  eaten_at time not null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  kcal integer check (kcal between 0 and 5000),
  protein_g numeric(5, 1) check (protein_g between 0 and 500),
  carbs_g numeric(5, 1) check (carbs_g between 0 and 800),
  fat_g numeric(5, 1) check (fat_g between 0 and 400),
  note text check (char_length(note) <= 500),
  photo bytea check (octet_length(photo) between 30 and 700000),
  photo_thumb bytea check (octet_length(photo_thumb) between 30 and 90000),
  has_photo boolean generated always as (photo is not null) stored,
  -- Feedback the coach leaves on this meal. The client sees it.
  coach_note text check (char_length(coach_note) <= 1000),
  coach_noted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((photo is null) = (photo_thumb is null)),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create index meals_client_date on public.meals (client_id, local_date desc, eaten_at);
alter table public.meals enable row level security;
revoke all on public.meals from public, anon, authenticated;
-- Everything but the photo bytes, which only meal_photo() returns.
grant select (id, workspace_id, client_id, local_date, eaten_at, name, kcal, protein_g, carbs_g, fat_g, note, has_photo, coach_note, coach_noted_at, created_at, updated_at)
  on public.meals to authenticated;
create policy owner_or_self_read on public.meals for select to authenticated
  using (app.is_owner(workspace_id) or client_id = app.my_client(workspace_id));

-- The client adds or edits a meal. Same window as daily entries: today and the 30 days before.
create function public.save_meal(ws uuid, meal uuid, p_date date, p_time time, p_name text, p_kcal integer, p_protein numeric, p_carbs numeric, p_fat numeric, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare client uuid := app.my_active_client(ws); today date; mid uuid;
begin
  if client is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('meal:' || client, 200, 3600);
  today := app.local_today(ws);
  if p_date is null or p_date > today or p_date < today - 30 then raise exception 'date_out_of_window' using errcode = '22008'; end if;
  if p_time is null or char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 or char_length(coalesce(p_note, '')) > 500
     or (p_kcal is not null and p_kcal not between 0 and 5000) or (p_protein is not null and p_protein not between 0 and 500)
     or (p_carbs is not null and p_carbs not between 0 and 800) or (p_fat is not null and p_fat not between 0 and 400) then
    raise exception 'meal_invalid' using errcode = 'P0001';
  end if;
  if meal is null then
    insert into public.meals (workspace_id, client_id, local_date, eaten_at, name, kcal, protein_g, carbs_g, fat_g, note)
      values (ws, client, p_date, p_time, btrim(p_name), p_kcal, p_protein, p_carbs, p_fat, nullif(btrim(p_note), ''))
      returning id into mid;
  else
    update public.meals set local_date = p_date, eaten_at = p_time, name = btrim(p_name), kcal = p_kcal, protein_g = p_protein,
        carbs_g = p_carbs, fat_g = p_fat, note = nullif(btrim(p_note), ''), updated_at = now()
     where id = meal and workspace_id = ws and client_id = client and local_date >= today - 30
     returning id into mid;
    if mid is null then raise exception 'meal_not_found' using errcode = 'P0001'; end if;
  end if;
  return mid;
end $$;
revoke all on function public.save_meal(uuid, uuid, date, time, text, integer, numeric, numeric, numeric, text) from public, anon;
grant execute on function public.save_meal(uuid, uuid, date, time, text, integer, numeric, numeric, numeric, text) to authenticated;

-- The client attaches, replaces or (with nulls) removes the meal's photo. WebP only, like progress photos.
create function public.set_meal_photo(ws uuid, meal uuid, p_image bytea, p_thumb bytea)
returns void language plpgsql security definer set search_path = '' as $$
declare client uuid := app.my_active_client(ws);
begin
  if client is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('photo:' || client, 60, 3600);
  if (p_image is null) <> (p_thumb is null) or (p_image is not null and (not (app.is_webp(p_image) and app.is_webp(p_thumb))
     or octet_length(p_image) > 700000 or octet_length(p_thumb) > 90000)) then
    raise exception 'photo_invalid' using errcode = 'P0001';
  end if;
  update public.meals set photo = p_image, photo_thumb = p_thumb, updated_at = now()
   where id = meal and workspace_id = ws and client_id = client;
  if not found then raise exception 'meal_not_found' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.set_meal_photo(uuid, uuid, bytea, bytea) from public, anon;
grant execute on function public.set_meal_photo(uuid, uuid, bytea, bytea) to authenticated;

-- Only the client removes their own meals (an archived client too: it is their data).
create function public.delete_meal(ws uuid, meal uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare client uuid := app.my_client(ws);
begin
  if client is null then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.meals where id = meal and workspace_id = ws and client_id = client;
  return found;
end $$;
revoke all on function public.delete_meal(uuid, uuid) from public, anon;
grant execute on function public.delete_meal(uuid, uuid) to authenticated;

-- One meal photo, as base64, for the client it belongs to or the workspace owner. Anyone else gets nothing.
create function public.meal_photo(ws uuid, meal uuid, p_size text)
returns text language sql stable security definer set search_path = '' as $$
  select encode(case when p_size = 'thumb' then m.photo_thumb else m.photo end, 'base64')
    from public.meals m
   where m.id = meal and m.workspace_id = ws and m.photo is not null
     and (app.is_owner(ws) or m.client_id = app.my_client(ws))
$$;
revoke all on function public.meal_photo(uuid, uuid, text) from public, anon;
grant execute on function public.meal_photo(uuid, uuid, text) to authenticated;

-- The coach leaves (or, with an empty note, clears) feedback on one meal. The client sees it under the meal.
create function public.comment_meal(ws uuid, meal uuid, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(coalesce(p_note, '')) > 1000 then raise exception 'note_too_long' using errcode = 'P0001'; end if;
  update public.meals set coach_note = nullif(btrim(p_note), ''), coach_noted_at = case when nullif(btrim(p_note), '') is null then null else now() end
   where id = meal and workspace_id = ws;
  if not found then raise exception 'meal_not_found' using errcode = 'P0001'; end if;
  perform app.write_audit(ws, 'comment', 'meals', meal::text);
end $$;
revoke all on function public.comment_meal(uuid, uuid, text) from public, anon;
grant execute on function public.comment_meal(uuid, uuid, text) to authenticated;

-- ---------- export ----------
alter function app.client_export(uuid) rename to client_export_v12;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v12(client) || jsonb_build_object(
    'meals', coalesce((select jsonb_agg(jsonb_build_object('date', m.local_date, 'time', m.eaten_at, 'name', m.name, 'kcal', m.kcal,
               'protein_g', m.protein_g, 'carbs_g', m.carbs_g, 'fat_g', m.fat_g, 'note', m.note, 'coach_feedback', m.coach_note,
               'photo_webp_base64', case when m.photo is null then null else encode(m.photo, 'base64') end) order by m.local_date, m.eaten_at)
               from public.meals m where m.client_id = client), '[]'),
    'nutrition_targets', coalesce((select jsonb_agg(jsonb_build_object('from', t.starts_on, 'to', t.ends_on, 'kcal', t.kcal,
               'protein_g', t.protein_g, 'carbs_g', t.carbs_g, 'fat_g', t.fat_g) order by t.starts_on)
               from public.nutrition_targets t where t.client_id = client), '[]'))
$$;
revoke all on function app.client_export(uuid) from public, anon, authenticated;
