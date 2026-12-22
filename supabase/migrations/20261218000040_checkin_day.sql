-- The day of the week each client's weekly check-in is due (the coach's "allocated client check-in day").
--   * 1 = Monday ... 7 = Sunday; Monday for everyone who joined before this change, so nothing moves for them
--   * chosen on the invitation, copied to the client when they join, changed later on the Account tab
--   * a check-in still covers a full Monday to Sunday week. It is due on the first check-in day on or after the
--     Sunday that ends that week: Sunday clients on the last day of the week itself, Monday clients the day
--     after, Saturday clients six days after.
--   * it still opens on the Monday after the week (clients may send it early); for Sunday clients, on the Sunday
--   * reminder emails follow each client's own day

alter table public.client_profiles
  add column checkin_day smallint not null default 1 constraint client_profiles_checkin_day_check check (checkin_day between 1 and 7);
alter table public.invitations
  add column checkin_day smallint not null default 1 constraint invitations_checkin_day_check check (checkin_day between 1 and 7);
grant select (checkin_day) on public.invitations to authenticated;

-- The date the check-in for the week starting on `week` (a Monday) is due. Same rule as lib/app/checkin-day.ts.
create function app.checkin_due(week date, checkin_day smallint)
returns date language sql immutable set search_path = '' as $$ select week + 6 + checkin_day % 7 $$;

-- The latest week a client can send a check-in for on `today`.
create function app.latest_checkin_week(today date, checkin_day smallint)
returns date language sql immutable set search_path = '' as $$
  select today - (extract(isodow from today)::int - 1) - case when checkin_day = 7 and extract(isodow from today) = 7 then 0 else 7 end
$$;
revoke all on function app.checkin_due(date, smallint), app.latest_checkin_week(date, smallint) from public, anon, authenticated;

-- The day chosen on the invitation, set as the client joins.
create function app.checkin_day_from_invitation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare d smallint;
begin
  select i.checkin_day into d from public.invitations i
    join public.memberships m on m.id = new.membership_id
   where i.workspace_id = new.workspace_id and i.consumed_by = m.user_id
   order by i.consumed_at desc nulls last limit 1;
  if d is not null then new.checkin_day := d; end if;
  return new;
end $$;
revoke all on function app.checkin_day_from_invitation() from public, anon, authenticated;
create trigger checkin_day_from_invitation before insert on public.client_profiles
  for each row execute function app.checkin_day_from_invitation();

-- The coach sets the day on an open invitation (right after creating it).
create function public.set_invitation_checkin_day(ws uuid, invitation uuid, p_day integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_day is null or p_day not between 1 and 7 then raise exception 'checkin_day_invalid' using errcode = 'P0001'; end if;
  update public.invitations set checkin_day = p_day
   where id = invitation and workspace_id = ws and consumed_at is null and revoked_at is null;
  if not found then raise exception 'checkin_day_invalid' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.set_invitation_checkin_day(uuid, uuid, integer) from public, anon;
grant execute on function public.set_invitation_checkin_day(uuid, uuid, integer) to authenticated;

-- The coach changes an existing client's day. (The table's audit trigger records the change.)
create function public.set_client_checkin_day(ws uuid, client uuid, p_day integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_day is null or p_day not between 1 and 7 then raise exception 'checkin_day_invalid' using errcode = 'P0001'; end if;
  update public.client_profiles set checkin_day = p_day where id = client and workspace_id = ws;
  if not found then raise exception 'checkin_day_invalid' using errcode = 'P0001'; end if;
  -- A reminder already queued for a check-in that is now due later is dropped.
  update public.email_outbox o set status = 'cancelled', updated_at = now()
    from public.client_profiles cp join public.memberships m on m.id = cp.membership_id
   where cp.id = client and o.user_id = m.user_id and o.workspace_id = ws and o.status in ('queued', 'failed')
     and o.kind = 'checkin_reminder' and app.checkin_due(o.occurrence, p_day::smallint) > app.local_today(ws);
end $$;
revoke all on function public.set_client_checkin_day(uuid, uuid, integer) from public, anon;
grant execute on function public.set_client_checkin_day(uuid, uuid, integer) to authenticated;

-- ---------- submitting: unchanged except for the opening rule ----------
create or replace function public.submit_weekly_checkin(ws uuid, week date, answers jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); q uuid; cid uuid; owner_mid uuid; qq record; v jsonb; n numeric;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if extract(isodow from week) <> 1 then raise exception 'week_must_start_monday' using errcode = '22023'; end if;
  -- Opens on the Monday after the week, or a day earlier for clients whose check-in day is Sunday.
  if week > app.latest_checkin_week(app.local_today(ws), (select checkin_day from public.client_profiles where id = me))
     or week < app.local_today(ws) - 35 then
    raise exception 'week_out_of_window' using errcode = '22008';
  end if;
  if jsonb_typeof(answers) <> 'object' then raise exception 'answers_invalid' using errcode = '22023'; end if;
  q := app.active_form(ws);
  if exists (select 1 from jsonb_object_keys(answers) a (k)
             where not exists (select 1 from public.questionnaire_questions x where x.questionnaire_id = q and x.key = a.k)) then
    raise exception 'answers_invalid' using errcode = '22023';
  end if;
  insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start)
  values (ws, me, q, week) returning id into cid;

  for qq in select * from public.questionnaire_questions where questionnaire_id = q order by position loop
    v := answers -> qq.key;
    if v is null or v = 'null'::jsonb then
      if qq.required then raise exception 'answers_incomplete' using errcode = '22023'; end if;
      continue;
    end if;
    if qq.kind in ('choice', 'yesno') then
      if jsonb_typeof(v) <> 'string' or not exists (select 1 from public.questionnaire_options o
           where o.questionnaire_id = q and o.question_key = qq.key and o.key = v #>> '{}') then
        raise exception 'answers_invalid' using errcode = '22023';
      end if;
      insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_key)
        values (ws, cid, q, qq.key, v #>> '{}');
    elsif qq.kind = 'multi' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) = 0
         or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'string' or not exists (
              select 1 from public.questionnaire_options o where o.questionnaire_id = q and o.question_key = qq.key and o.key = e #>> '{}'))
         or (select count(distinct e) from jsonb_array_elements(v) e) <> jsonb_array_length(v) then
        raise exception 'answers_invalid' using errcode = '22023';
      end if;
      insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_keys)
        values (ws, cid, q, qq.key, array(select e #>> '{}' from jsonb_array_elements(v) e));
    else
      if jsonb_typeof(v) <> 'number' then raise exception 'answers_invalid' using errcode = '22023'; end if;
      n := (v #>> '{}')::numeric;
      if (qq.kind = 'scale5' and (n not between 1 and 5 or n <> trunc(n)))
         or (qq.kind = 'scale10' and (n not between 1 and 10 or n <> trunc(n)))
         or (qq.kind = 'number' and n not between qq.min_value and qq.max_value) then
        raise exception 'value_out_of_range' using errcode = '22003';
      end if;
      insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, num_value)
        values (ws, cid, q, qq.key, n);
    end if;
  end loop;

  select id into owner_mid from public.memberships where workspace_id = ws and role = 'owner' and status = 'active';
  if owner_mid is not null then
    insert into public.notifications (workspace_id, recipient_id, kind) values (ws, owner_mid, 'checkin_submitted');
  end if;
  return cid;
exception when unique_violation then
  raise exception 'already_submitted' using errcode = '23505';
end $$;

-- ---------- reminder emails ----------
-- Clients still missing the check-in that was due on `due`, for those whose check-in day that is.
create function app.missing_checkins_due(ws uuid, due date)
returns table (user_id uuid, client_id uuid, week date) language sql stable security definer set search_path = '' as $$
  with w as (select due - 6 - extract(isodow from due)::int % 7 as week)
  select x.user_id, x.client_id, w.week
  from w cross join lateral app.missing_checkins(ws, w.week) x
  join public.client_profiles cp on cp.id = x.client_id
  where cp.checkin_day = extract(isodow from due)
$$;
revoke all on function app.missing_checkins_due(uuid, date) from public, anon, authenticated;

-- Clients: on their check-in day or the day after. Coaches: one alert a week, two or three days after a
-- check-in day that was missed. Daily reminders are unchanged.
create or replace function public.job_enqueue_reminders(token text, run_at timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare n int := 0; k int; w record; loc timestamp;
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not app.control_on('email') then return 0; end if;
  for w in select id, time_zone from public.workspaces where status = 'active' loop
    loc := run_at at time zone w.time_zone;
    insert into public.email_outbox (user_id, workspace_id, kind, occurrence)
      select x.user_id, w.id, 'checkin_reminder', x.week
      from generate_series(0, 1) b cross join lateral app.missing_checkins_due(w.id, loc::date - b) x
      where app.wants_email(x.user_id) and app.weekly_reminder_on(x.client_id)
      on conflict do nothing;
    get diagnostics k = row_count; n := n + k;
    insert into public.email_outbox (user_id, workspace_id, kind, occurrence)
      select distinct m.user_id, w.id, 'coach_missed_checkins', x.week
      from generate_series(2, 3) b cross join lateral app.missing_checkins_due(w.id, loc::date - b) x
      join public.memberships m on m.workspace_id = w.id and m.role = 'owner' and m.status = 'active'
      where app.wants_email(m.user_id)
      on conflict do nothing;
    get diagnostics k = row_count; n := n + k;
    if extract(hour from loc) between 16 and 23 then
      insert into public.email_outbox (user_id, workspace_id, kind, occurrence)
        select x.user_id, w.id, 'daily_reminder', loc::date from app.missing_daily(w.id, loc::date) x
        where app.wants_email(x.user_id)
        on conflict do nothing;
      get diagnostics k = row_count; n := n + k;
    end if;
  end loop;
  return n;
end $$;

-- ---------- AI assistance: "on time" and "overdue" follow the client's day ----------
alter function app.ai_client_bundle(uuid, date, date) rename to ai_client_bundle_v1;
create function app.ai_client_bundle(client uuid, from_d date, to_d date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_set(app.ai_client_bundle_v1(client, from_d, to_d), '{client,checkin_day}',
                   (select to_jsonb(cp.checkin_day) from public.client_profiles cp where cp.id = client))
$$;
revoke all on function app.ai_client_bundle_v1(uuid, date, date), app.ai_client_bundle(uuid, date, date) from public, anon, authenticated;

-- ---------- export ----------
alter function app.client_export(uuid) rename to client_export_v15;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v15(client) || jsonb_build_object('checkin_day',
    (select (array['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'])[cp.checkin_day]
       from public.client_profiles cp where cp.id = client))
$$;
revoke all on function app.client_export_v15(uuid), app.client_export(uuid) from public, anon, authenticated;
