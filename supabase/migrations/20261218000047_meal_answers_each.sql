-- The meal check-in asks about each meal (Nayeeb, 23 Dec): Yes or No for Meal 1, Meal 2, …, instead of one for the day.
-- Answers already given for a whole day stay exactly as they are: meals_kept is empty for those.
-- Run it together with the matching app version: until both are in, saving a meal answer shows an error.

-- One true or false per meal, in the order of `meals`. `adhered` then means "every meal". The comment stays one a day.
alter table public.meal_adherence add column meals_kept boolean[];
alter table public.meal_adherence add constraint meal_adherence_kept_check check (
  meals_kept is null
  or (cardinality(meals_kept) = jsonb_array_length(meals) and array_position(meals_kept, null) is null and adhered = (true = all (meals_kept))));

drop function public.save_meal_adherence(uuid, date, text, boolean, text);

-- One answer a day, with a Yes or No for every meal: saving again changes it. Same window as other daily entries, and
-- only for a day that had meals.
create function public.save_meal_adherence(ws uuid, p_date date, p_day_type text, p_kept boolean[], p_comment text)
returns void language plpgsql security definer set search_path = '' as $$
declare client uuid := app.my_active_client(ws); today date; about jsonb;
begin
  if client is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('adherence:' || client, 200, 3600);
  today := app.local_today(ws);
  if p_date is null or p_date > today or p_date < today - 30 then raise exception 'date_out_of_window' using errcode = '22008'; end if;
  if p_kept is null or cardinality(p_kept) = 0 or array_position(p_kept, null) is not null
     or p_day_type is null or p_day_type not in ('training', 'rest') or char_length(coalesce(p_comment, '')) > 1000 then
    raise exception 'adherence_invalid' using errcode = 'P0001';
  end if;
  -- An answer already given for that kind of day stays about the meals it was given for, even if the coach has changed
  -- or removed them since.
  select a.meals into about from public.meal_adherence a where a.client_id = client and a.local_date = p_date and a.day_type = p_day_type;
  if about is null then
    select p.meals into about from public.meal_plans p
     where p.client_id = client and p.day_type = p_day_type and p.starts_on <= p_date and (p.ends_on is null or p.ends_on >= p_date);
  end if;
  if about is null then raise exception 'no_meal_plan' using errcode = 'P0001'; end if;
  -- The coach changed how many meals there are while the client had the page open.
  if cardinality(p_kept) <> jsonb_array_length(about) then raise exception 'meals_changed' using errcode = 'P0001'; end if;
  insert into public.meal_adherence (workspace_id, client_id, local_date, day_type, adhered, meals_kept, comment, meals)
    values (ws, client, p_date, p_day_type, true = all (p_kept), p_kept, nullif(btrim(p_comment), ''), about)
  on conflict (client_id, local_date) do update set day_type = excluded.day_type, adhered = excluded.adhered, meals_kept = excluded.meals_kept,
    comment = excluded.comment, meals = excluded.meals, updated_at = now();
end $$;
revoke all on function public.save_meal_adherence(uuid, date, text, boolean[], text) from public, anon;
grant execute on function public.save_meal_adherence(uuid, date, text, boolean[], text) to authenticated;

-- The client's data download gains the answer for each meal.
create or replace function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v17(client) || jsonb_build_object(
    'meal_plans', coalesce((select jsonb_agg(jsonb_build_object('day_type', p.day_type, 'from', p.starts_on, 'to', p.ends_on, 'meals', p.meals)
               order by p.starts_on, p.day_type) from public.meal_plans p where p.client_id = client), '[]'),
    'meal_adherence', coalesce((select jsonb_agg(jsonb_build_object('date', a.local_date, 'day_type', a.day_type, 'adhered', a.adhered, 'meals_kept', a.meals_kept,
               'comment', a.comment, 'meals', a.meals) order by a.local_date) from public.meal_adherence a where a.client_id = client), '[]'))
$$;
revoke all on function app.client_export(uuid) from public, anon, authenticated;
