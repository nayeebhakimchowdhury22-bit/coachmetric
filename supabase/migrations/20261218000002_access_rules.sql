-- CoachMetric authorisation (P03).
-- Principles:
--   * Identity is auth.uid() from the verified session. Roles, tenants and emails sent by the browser are never trusted.
--   * Access needs an ACTIVE membership in an ACTIVE workspace, checked on every statement.
--   * Owners and clients have separate rules. Assistants get nothing until assignment-only tests exist.
--   * Multi-row writes go through functions so they are atomic. Every security definer function
--     pins search_path to '' and re-checks the caller.

grant usage on schema app to authenticated;
grant usage on schema public to anon, authenticated;

-- ---------- helpers ----------
create function app.membership_id(ws uuid, roles public.member_role[])
returns uuid language sql stable security definer set search_path = '' as $$
  select m.id
  from public.memberships m
  join public.workspaces w on w.id = m.workspace_id
  where m.workspace_id = ws
    and m.user_id = auth.uid()
    and m.status = 'active'
    and w.status = 'active'
    and m.role = any (roles)
  limit 1
$$;

create function app.is_owner(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.membership_id(ws, array['owner']::public.member_role[]) is not null
$$;

-- The caller's own client profile in this workspace (archived included, for reading history).
create function app.my_client(ws uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select cp.id
  from public.client_profiles cp
  where cp.workspace_id = ws
    and cp.membership_id = app.membership_id(ws, array['client']::public.member_role[])
$$;

-- Same, but only while the client is not archived (for writing).
create function app.my_active_client(ws uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select cp.id
  from public.client_profiles cp
  where cp.workspace_id = ws
    and cp.archived_at is null
    and cp.membership_id = app.membership_id(ws, array['client']::public.member_role[])
$$;

create function app.local_today(ws uuid)
returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone w.time_zone)::date from public.workspaces w where w.id = ws
$$;

create function app.write_audit(ws uuid, action text, entity text, entity_id text)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (workspace_id, actor_user_id, action, entity, entity_id)
  values (ws, auth.uid(), action, entity, entity_id)
$$;
revoke all on function app.write_audit(uuid, text, text, text) from public, authenticated;

create function app.audit_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old));
begin
  perform app.write_audit((r ->> 'workspace_id')::uuid, lower(tg_op), tg_table_name,
    coalesce(r ->> 'id', r ->> 'checkin_id', r ->> 'workspace_id'));
  return coalesce(new, old);
end $$;

grant execute on function app.membership_id(uuid, public.member_role[]), app.is_owner(uuid),
  app.my_client(uuid), app.my_active_client(uuid), app.local_today(uuid) to authenticated;

-- ---------- reference data: readable by signed-in users ----------
grant select on public.plans, public.metric_definitions, public.questionnaires, public.questionnaire_questions,
  public.questionnaire_options, public.feedback_templates, public.exercises to authenticated;
create policy read_all on public.plans for select to authenticated using (true);
create policy read_all on public.metric_definitions for select to authenticated using (true);
create policy read_all on public.questionnaires for select to authenticated using (true);
create policy read_all on public.questionnaire_questions for select to authenticated using (true);
create policy read_all on public.questionnaire_options for select to authenticated using (true);
create policy read_active on public.feedback_templates for select to authenticated using (active);
create policy read_all on public.exercises for select to authenticated using (true);

-- ---------- people ----------
grant select, insert on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
create policy own_profile_read on public.profiles for select to authenticated using (user_id = auth.uid());
create policy own_profile_insert on public.profiles for insert to authenticated with check (user_id = auth.uid());
create policy own_profile_update on public.profiles for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select on public.workspaces to authenticated;
grant update (name, time_zone, units) on public.workspaces to authenticated;
create policy member_read on public.workspaces for select to authenticated
  using (app.membership_id(id, array['owner', 'client']::public.member_role[]) is not null);
create policy owner_update on public.workspaces for update to authenticated
  using (app.is_owner(id)) with check (app.is_owner(id));

grant select on public.workspace_subscriptions to authenticated;
create policy owner_read on public.workspace_subscriptions for select to authenticated using (app.is_owner(workspace_id));

grant select on public.memberships to authenticated;
grant update (status) on public.memberships to authenticated;
create policy self_or_owner_read on public.memberships for select to authenticated
  using ((user_id = auth.uid() and app.membership_id(workspace_id, array['owner', 'client']::public.member_role[]) = id)
         or app.is_owner(workspace_id));
-- Owners may suspend or remove clients, never themselves or another owner.
create policy owner_manage_clients on public.memberships for update to authenticated
  using (app.is_owner(workspace_id) and role = 'client')
  with check (app.is_owner(workspace_id) and role = 'client');

-- Owners see invitations but never the token digest.
grant select (id, workspace_id, email, role, invited_by, expires_at, consumed_at, revoked_at, created_at) on public.invitations to authenticated;
grant update (revoked_at) on public.invitations to authenticated;
create policy owner_read on public.invitations for select to authenticated using (app.is_owner(workspace_id));
create policy owner_revoke on public.invitations for update to authenticated
  using (app.is_owner(workspace_id) and consumed_at is null)
  with check (app.is_owner(workspace_id) and revoked_at is not null);

grant select on public.client_profiles to authenticated;
grant update (display_name, goal, archived_at) on public.client_profiles to authenticated;
create policy owner_or_self_read on public.client_profiles for select to authenticated
  using (app.is_owner(workspace_id) or id = app.my_client(workspace_id));
create policy owner_update on public.client_profiles for update to authenticated
  using (app.is_owner(workspace_id)) with check (app.is_owner(workspace_id));

grant select, insert on public.consent_events to authenticated;
create policy owner_or_self_read on public.consent_events for select to authenticated
  using (app.is_owner(workspace_id) or client_id = app.my_client(workspace_id));
create policy self_record on public.consent_events for insert to authenticated
  with check (client_id = app.my_active_client(workspace_id));

grant select, insert on public.client_metric_settings to authenticated;
grant update (enabled) on public.client_metric_settings to authenticated;
create policy owner_or_self_read on public.client_metric_settings for select to authenticated
  using (app.is_owner(workspace_id) or client_id = app.my_client(workspace_id));
create policy self_insert on public.client_metric_settings for insert to authenticated
  with check (client_id = app.my_active_client(workspace_id));
create policy self_update on public.client_metric_settings for update to authenticated
  using (client_id = app.my_active_client(workspace_id)) with check (client_id = app.my_active_client(workspace_id));

-- ---------- daily metrics: direct, single-row writes under RLS ----------
grant select, insert on public.metric_observations to authenticated;
grant update (value) on public.metric_observations to authenticated;
create policy owner_or_self_read on public.metric_observations for select to authenticated
  using (app.is_owner(workspace_id) or client_id = app.my_client(workspace_id));
create policy self_insert on public.metric_observations for insert to authenticated
  with check (client_id = app.my_active_client(workspace_id));
create policy self_update on public.metric_observations for update to authenticated
  using (client_id = app.my_active_client(workspace_id)) with check (client_id = app.my_active_client(workspace_id));

create function app.check_observation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare d public.metric_definitions; today date;
begin
  select * into d from public.metric_definitions where key = new.metric_key;
  if new.value < d.min_value or new.value > d.max_value then
    raise exception 'value_out_of_range' using errcode = '22003';
  end if;
  if exists (select 1 from public.client_metric_settings s
             where s.client_id = new.client_id and s.metric_key = new.metric_key and not s.enabled) then
    raise exception 'metric_disabled' using errcode = '42501';
  end if;
  today := app.local_today(new.workspace_id);
  if new.local_date > today or new.local_date < today - 30 then
    raise exception 'date_out_of_window' using errcode = '22008';
  end if;
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    new.recorded_at := now();
  end if;
  return new;
end $$;
create trigger check_observation before insert or update on public.metric_observations
  for each row execute function app.check_observation();

-- ---------- weekly check-ins: function only ----------
grant select on public.weekly_checkins, public.checkin_answers, public.checkin_reviews, public.checkin_review_items to authenticated;
grant update (acknowledged_at) on public.checkin_reviews to authenticated;
create policy owner_or_self_read on public.weekly_checkins for select to authenticated
  using (app.is_owner(workspace_id) or client_id = app.my_client(workspace_id));
create policy via_checkin on public.checkin_answers for select to authenticated
  using (exists (select 1 from public.weekly_checkins c where c.id = checkin_id));
create policy via_checkin on public.checkin_reviews for select to authenticated
  using (exists (select 1 from public.weekly_checkins c where c.id = checkin_id));
create policy via_checkin on public.checkin_review_items for select to authenticated
  using (exists (select 1 from public.weekly_checkins c where c.id = checkin_id));
create policy client_acknowledge on public.checkin_reviews for update to authenticated
  using (exists (select 1 from public.weekly_checkins c where c.id = checkin_id and c.client_id = app.my_active_client(c.workspace_id)))
  with check (acknowledged_at is not null);

-- answers: {"question_key": "option_key", ...}. JSON is only the transport; rows are typed.
create function public.submit_weekly_checkin(ws uuid, week date, answers jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); q uuid; cid uuid; owner_mid uuid; n int;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if extract(isodow from week) <> 1 then raise exception 'week_must_start_monday' using errcode = '22023'; end if;
  if week > app.local_today(ws) - ((extract(isodow from app.local_today(ws))::int - 1) + 7)
     or week < app.local_today(ws) - 35 then
    raise exception 'week_out_of_window' using errcode = '22008';
  end if;
  if jsonb_typeof(answers) <> 'object' then raise exception 'answers_invalid' using errcode = '22023'; end if;
  select id into q from public.questionnaires order by version desc limit 1;
  select count(*) into n from public.questionnaire_questions where questionnaire_id = q;
  if (select count(*) from jsonb_object_keys(answers)) <> n
     or exists (select 1 from public.questionnaire_questions qq where qq.questionnaire_id = q and not answers ? qq.key) then
    raise exception 'answers_incomplete' using errcode = '22023';
  end if;
  insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start)
  values (ws, me, q, week) returning id into cid;
  insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_key)
  select ws, cid, q, k, v from jsonb_each_text(answers) as a (k, v);
  select id into owner_mid from public.memberships where workspace_id = ws and role = 'owner' and status = 'active';
  if owner_mid is not null then
    insert into public.notifications (workspace_id, recipient_id, kind) values (ws, owner_mid, 'checkin_submitted');
  end if;
  return cid;
exception when unique_violation then
  raise exception 'already_submitted' using errcode = '23505';
end $$;

create function public.submit_review(checkin uuid, templates uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare c public.weekly_checkins; reviewer uuid; client_mid uuid;
begin
  select * into c from public.weekly_checkins where id = checkin;
  reviewer := case when c.id is null then null else app.membership_id(c.workspace_id, array['owner']::public.member_role[]) end;
  if reviewer is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if coalesce(array_length(templates, 1), 0) not between 1 and 3
     or (select count(distinct t) from unnest(templates) t) <> array_length(templates, 1)
     or (select count(*) from public.feedback_templates f where f.id = any (templates) and f.active) <> array_length(templates, 1) then
    raise exception 'templates_invalid' using errcode = '22023';
  end if;
  insert into public.checkin_reviews (checkin_id, workspace_id, reviewer_id) values (c.id, c.workspace_id, reviewer);
  insert into public.checkin_review_items (workspace_id, checkin_id, position, template_id, body_snapshot)
  select c.workspace_id, c.id, t.ord, f.id, f.body
  from unnest(templates) with ordinality as t (id, ord)
  join public.feedback_templates f on f.id = t.id;
  select cp.membership_id into client_mid from public.client_profiles cp where cp.id = c.client_id;
  insert into public.notifications (workspace_id, recipient_id, kind) values (c.workspace_id, client_mid, 'feedback_sent');
exception when unique_violation then
  raise exception 'already_reviewed' using errcode = '23505';
end $$;

-- ---------- programmes ----------
grant select, insert on public.programmes, public.programme_versions, public.programme_sessions, public.session_exercises, public.programme_assignments to authenticated;
grant update (name, archived_at) on public.programmes to authenticated;
grant update (published_at) on public.programme_versions to authenticated;
grant update (name, position) on public.programme_sessions to authenticated;
grant update (position, exercise_id, sets, rep_low, rep_high, start_kg) on public.session_exercises to authenticated;
grant delete on public.programme_sessions, public.session_exercises to authenticated;
grant update (ends_on) on public.programme_assignments to authenticated;

create function app.assigned_version(ws uuid, version uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.programme_assignments a
                 where a.workspace_id = ws and a.version_id = version and a.client_id = app.my_client(ws))
$$;
grant execute on function app.assigned_version(uuid, uuid) to authenticated;

create policy owner_all on public.programmes for all to authenticated
  using (app.is_owner(workspace_id)) with check (app.is_owner(workspace_id));
create policy client_assigned on public.programmes for select to authenticated
  using (exists (select 1 from public.programme_versions v where v.programme_id = programmes.id and app.assigned_version(v.workspace_id, v.id)));
create policy owner_all on public.programme_versions for all to authenticated
  using (app.is_owner(workspace_id)) with check (app.is_owner(workspace_id));
create policy client_assigned on public.programme_versions for select to authenticated
  using (app.assigned_version(workspace_id, id));
create policy owner_all on public.programme_sessions for all to authenticated
  using (app.is_owner(workspace_id)) with check (app.is_owner(workspace_id));
create policy client_assigned on public.programme_sessions for select to authenticated
  using (app.assigned_version(workspace_id, version_id));
create policy owner_all on public.session_exercises for all to authenticated
  using (app.is_owner(workspace_id)) with check (app.is_owner(workspace_id));
create policy client_assigned on public.session_exercises for select to authenticated
  using (exists (select 1 from public.programme_sessions s where s.id = session_id and app.assigned_version(s.workspace_id, s.version_id)));
create policy owner_all on public.programme_assignments for all to authenticated
  using (app.is_owner(workspace_id)) with check (app.is_owner(workspace_id));
create policy self_read on public.programme_assignments for select to authenticated
  using (client_id = app.my_client(workspace_id));

-- Published versions are frozen, so history never changes underneath logged workouts.
create function app.freeze_published()
returns trigger language plpgsql security definer set search_path = '' as $$
declare vid uuid; pub timestamptz;
begin
  if tg_table_name = 'programme_versions' then
    if old.published_at is not null then raise exception 'version_published' using errcode = '55000'; end if;
    return new;
  elsif tg_table_name = 'programme_sessions' then
    vid := coalesce(new.version_id, old.version_id);
  else
    select s.version_id into vid from public.programme_sessions s where s.id = coalesce(new.session_id, old.session_id);
  end if;
  select published_at into pub from public.programme_versions where id = vid;
  if pub is not null then raise exception 'version_published' using errcode = '55000'; end if;
  return coalesce(new, old);
end $$;
create trigger frozen_when_published before update on public.programme_versions for each row execute function app.freeze_published();
create trigger frozen_when_published before insert or update or delete on public.programme_sessions for each row execute function app.freeze_published();
create trigger frozen_when_published before insert or update or delete on public.session_exercises for each row execute function app.freeze_published();

create function app.assignment_needs_published()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.programme_versions v where v.id = new.version_id and v.published_at is not null) then
    raise exception 'version_not_published' using errcode = '55000';
  end if;
  return new;
end $$;
create trigger needs_published before insert on public.programme_assignments for each row execute function app.assignment_needs_published();

-- Atomic reassignment: ends the open assignment and starts the new one. Runs as the caller, so RLS applies.
create function public.assign_programme(client uuid, version uuid, starts date)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare ws uuid; aid uuid;
begin
  select workspace_id into ws from public.client_profiles where id = client;
  if ws is null or not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.programme_assignments set ends_on = greatest(starts_on, starts - 1)
    where client_id = client and ends_on is null;
  insert into public.programme_assignments (workspace_id, client_id, version_id, starts_on)
    values (ws, client, version, starts) returning id into aid;
  return aid;
end $$;

-- ---------- workouts: function only, idempotent ----------
grant select on public.workout_logs, public.set_logs to authenticated;
create policy owner_or_self_read on public.workout_logs for select to authenticated
  using (app.is_owner(workspace_id) or client_id = app.my_client(workspace_id));
create policy via_workout on public.set_logs for select to authenticated
  using (exists (select 1 from public.workout_logs w where w.id = workout_id));

-- sets: [{"exercise_id": uuid, "set_number": int, "kg": number, "reps": int}, ...]
create function public.log_workout(ws uuid, request_id uuid, session uuid, on_date date, sets jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); vid uuid; wid uuid; today date := app.local_today(ws);
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select id into wid from public.workout_logs where client_id = me and client_request_id = request_id;
  if wid is not null then return wid; end if;
  if on_date > today or on_date < today - 7 then raise exception 'date_out_of_window' using errcode = '22008'; end if;
  select s.version_id into vid from public.programme_sessions s where s.id = session and s.workspace_id = ws;
  if vid is null or not exists (
       select 1 from public.programme_assignments a
       where a.client_id = me and a.version_id = vid and a.starts_on <= on_date and (a.ends_on is null or a.ends_on >= on_date)) then
    raise exception 'session_not_assigned' using errcode = '42501';
  end if;
  if jsonb_typeof(sets) <> 'array' or jsonb_array_length(sets) not between 1 and 100 then
    raise exception 'sets_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(sets) e
             where not exists (select 1 from public.session_exercises x
                               where x.session_id = session and x.exercise_id = (e ->> 'exercise_id')::uuid)) then
    raise exception 'exercise_not_in_session' using errcode = '22023';
  end if;
  insert into public.workout_logs (workspace_id, client_id, version_id, session_id, local_date, client_request_id)
  values (ws, me, vid, session, on_date, request_id)
  on conflict (client_id, client_request_id) do nothing returning id into wid;
  if wid is null then
    select id into wid from public.workout_logs where client_id = me and client_request_id = request_id;
    return wid;
  end if;
  insert into public.set_logs (workspace_id, workout_id, exercise_id, set_number, kg, reps)
  select ws, wid, (e ->> 'exercise_id')::uuid, (e ->> 'set_number')::smallint, (e ->> 'kg')::numeric, (e ->> 'reps')::smallint
  from jsonb_array_elements(sets) e;
  return wid;
end $$;

-- ---------- invitations ----------
-- Returns the raw token once. Only its SHA-256 digest is stored.
create function public.create_invitation(ws uuid, invitee_email text)
returns table (invitation_id uuid, token text) language plpgsql security definer set search_path = '' as $$
declare inviter uuid := app.membership_id(ws, array['owner']::public.member_role[]);
        raw text; places int; used int; e text := lower(trim(invitee_email));
begin
  if inviter is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform 1 from public.workspaces where id = ws for update;
  select p.client_places into places from public.workspace_subscriptions s join public.plans p on p.code = s.plan
    where s.workspace_id = ws and s.status in ('trialing', 'active');
  select (select count(*) from public.client_profiles where workspace_id = ws and archived_at is null)
       + (select count(*) from public.invitations where workspace_id = ws and consumed_at is null and revoked_at is null
            and expires_at > now() and email <> e)
    into used;
  if places is null or used >= places then raise exception 'plan_capacity' using errcode = '53400'; end if;
  -- Resending replaces any open invitation for the same address.
  update public.invitations set revoked_at = now()
    where workspace_id = ws and email = e and consumed_at is null and revoked_at is null;
  raw := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.invitations (workspace_id, email, token_digest, invited_by, expires_at)
    values (ws, e, sha256(convert_to(raw, 'UTF8')), inviter, now() + interval '7 days')
    returning id into invitation_id;
  token := raw;
  return next;
end $$;

-- Atomic redemption. Every failure gives the same answer so nothing leaks.
create function public.redeem_invitation(token text, display_name text, adult boolean, notice_version text)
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
    select inv.workspace_id, cid, key, true from public.metric_definitions;
  return cid;
end $$;

-- ---------- notifications ----------
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy recipient_read on public.notifications for select to authenticated
  using (recipient_id = app.membership_id(workspace_id, array['owner', 'client']::public.member_role[]));
create policy recipient_mark_read on public.notifications for update to authenticated
  using (recipient_id = app.membership_id(workspace_id, array['owner', 'client']::public.member_role[]))
  with check (read_at is not null);

-- ---------- platform admin: aggregate counts only ----------
create function public.platform_overview()
returns table (workspaces_active bigint, workspaces_suspended bigint, owners_active bigint, clients_active bigint, subscriptions_active bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.platform_admins where user_id = auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select
    (select count(*) from public.workspaces where status = 'active'),
    (select count(*) from public.workspaces where status = 'suspended'),
    (select count(*) from public.memberships where role = 'owner' and status = 'active'),
    (select count(*) from public.client_profiles where archived_at is null),
    (select count(*) from public.workspace_subscriptions where status in ('trialing', 'active'));
end $$;

-- ---------- function grants ----------
revoke all on function public.submit_weekly_checkin(uuid, date, jsonb), public.submit_review(uuid, uuid[]),
  public.assign_programme(uuid, uuid, date), public.log_workout(uuid, uuid, uuid, date, jsonb),
  public.create_invitation(uuid, text), public.redeem_invitation(text, text, boolean, text),
  public.platform_overview() from public, anon;
grant execute on function public.submit_weekly_checkin(uuid, date, jsonb), public.submit_review(uuid, uuid[]),
  public.assign_programme(uuid, uuid, date), public.log_workout(uuid, uuid, uuid, date, jsonb),
  public.create_invitation(uuid, text), public.redeem_invitation(text, text, boolean, text),
  public.platform_overview() to authenticated;
revoke all on function app.audit_trigger(), app.check_observation(), app.freeze_published(),
  app.assignment_needs_published() from public, authenticated;

-- ---------- audit ----------
create trigger audit after insert or update or delete on public.memberships for each row execute function app.audit_trigger();
create trigger audit after insert or update on public.invitations for each row execute function app.audit_trigger();
create trigger audit after insert or update on public.client_profiles for each row execute function app.audit_trigger();
create trigger audit after insert or update on public.programme_assignments for each row execute function app.audit_trigger();
create trigger audit after insert on public.checkin_reviews for each row execute function app.audit_trigger();
create trigger audit after insert or update on public.workspace_subscriptions for each row execute function app.audit_trigger();
