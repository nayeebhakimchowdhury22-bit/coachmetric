-- Emails when something happens (Nayeeb, 22 Dec): a new message, either way, and a finished check-in review.
--   * both use the existing outbox, so they keep its retries, stop switch, suppression list and re-check before sending
--   * a message waits 25 seconds first. If the other person has the conversation open they read it in that time
--     (the page asks for new messages every 15 seconds) and no email goes. Several messages in a row make one email;
--     while they stay unread, another email follows only for a message sent 15 minutes or more after the last one
--   * the email never carries the message, the reply, a client's name or a measurement. A client's email does name
--     their coach's business, as the invitation already does
--   * each person has one switch for these, separate from the reminder emails
-- Run it after the matching app version is live: the older app cannot word these emails.

-- ---------- preference ----------
alter table public.email_preferences add column updates boolean not null default true;

create function app.wants_updates(uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select updates from public.email_preferences where user_id = uid), true)
     and not exists (select 1 from public.email_suppressions where user_id = uid)
$$;
revoke all on function app.wants_updates(uuid) from public, anon, authenticated;

create function public.my_email_updates()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select updates from public.email_preferences where user_id = auth.uid()), true)
$$;
revoke all on function public.my_email_updates() from public, anon;
grant execute on function public.my_email_updates() to authenticated;

create function public.set_email_updates(on_off boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or on_off is null then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.email_preferences (user_id, updates, updated_at) values (uid, on_off, now())
    on conflict (user_id) do update set updates = excluded.updates, updated_at = now();
  if not on_off then
    update public.email_outbox set status = 'cancelled', updated_at = now()
      where user_id = uid and status in ('queued', 'failed') and kind in ('message_received', 'checkin_reviewed');
  end if;
end $$;
revoke all on function public.set_email_updates(boolean) from public, anon;
grant execute on function public.set_email_updates(boolean) to authenticated;

-- As before, except that switching reminders off no longer drops a message or review email that is waiting.
create or replace function public.set_email_reminders(on_off boolean, notice_version text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or on_off is null then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.email_preferences (user_id, reminders, updated_at) values (uid, on_off, now())
    on conflict (user_id) do update set reminders = excluded.reminders, updated_at = now();
  insert into public.consent_events (workspace_id, client_id, purpose, notice_version, granted)
    select cp.workspace_id, cp.id, 'reminders', left(coalesce(notice_version, 'unknown'), 20), on_off
    from public.client_profiles cp
    join public.memberships m on m.id = cp.membership_id
    where m.user_id = uid and m.status = 'active' and cp.archived_at is null;
  if not on_off then
    update public.email_outbox set status = 'cancelled', updated_at = now()
      where user_id = uid and status in ('queued', 'failed') and kind not in ('message_received', 'checkin_reviewed');
  end if;
end $$;

-- ---------- outbox ----------
-- subject_id: the message or check-in the email is about. Reminders have none and stay one per person, kind and week/day.
alter table public.email_outbox add column subject_id uuid;
alter table public.email_outbox drop constraint email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('checkin_reminder', 'coach_missed_checkins', 'daily_reminder', 'message_received', 'checkin_reviewed'));
alter table public.email_outbox add constraint email_outbox_subject_check
  check ((subject_id is not null) = (kind in ('message_received', 'checkin_reviewed')));
alter table public.email_outbox drop constraint email_outbox_user_id_workspace_id_kind_occurrence_key;
create unique index email_outbox_once_per_occurrence on public.email_outbox (user_id, workspace_id, kind, occurrence) where subject_id is null;
create unique index email_outbox_once_per_subject on public.email_outbox (user_id, kind, subject_id) where subject_id is not null;

create function app.email_new_message() returns trigger language plpgsql security definer set search_path = '' as $$
declare uid uuid; read_to timestamptz;
begin
  if new.from_coach then
    select m.user_id into uid from public.client_profiles cp join public.memberships m on m.id = cp.membership_id where cp.id = new.client_id;
  else
    select m.user_id into uid from public.memberships m where m.id = app.owner_membership(new.workspace_id);
  end if;
  if uid is null or not app.control_on('email') or not app.wants_updates(uid) then return null; end if;
  select case when new.from_coach then t.client_read_at else t.coach_read_at end into read_to
    from public.message_threads t where t.client_id = new.client_id;
  -- An email from the last 15 minutes about this conversation that they still haven't opened covers this message too.
  if exists (select 1 from public.email_outbox o join public.messages x on x.id = o.subject_id
              where o.user_id = uid and o.kind = 'message_received' and x.client_id = new.client_id
                and o.status in ('queued', 'sending', 'failed', 'accepted')
                and o.created_at > now() - interval '15 minutes'
                and x.created_at > coalesce(read_to, '-infinity')) then return null; end if;
  insert into public.email_outbox (user_id, workspace_id, kind, occurrence, subject_id, next_attempt_at)
    values (uid, new.workspace_id, 'message_received', app.local_today(new.workspace_id), new.id, now() + interval '25 seconds')
    on conflict do nothing;
  return null;
end $$;
create trigger email_new_message after insert on public.messages for each row execute function app.email_new_message();

create function app.email_review() returns trigger language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  select m.user_id into uid from public.weekly_checkins w
    join public.client_profiles cp on cp.id = w.client_id join public.memberships m on m.id = cp.membership_id
   where w.id = new.checkin_id;
  if uid is null or not app.control_on('email') or not app.wants_updates(uid) then return null; end if;
  insert into public.email_outbox (user_id, workspace_id, kind, occurrence, subject_id)
    values (uid, new.workspace_id, 'checkin_reviewed', app.local_today(new.workspace_id), new.checkin_id)
    on conflict do nothing;
  return null;
end $$;
create trigger email_review after insert on public.checkin_reviews for each row execute function app.email_review();
revoke all on function app.email_new_message(), app.email_review() from public, anon, authenticated;

-- ---------- the job ----------
-- Checked again just before sending. A message or reply that has been read meanwhile needs no email.
create or replace function app.still_due(o public.email_outbox)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.control_on('email')
     and case when o.kind in ('message_received', 'checkin_reviewed') then app.wants_updates(o.user_id) else app.wants_email(o.user_id) end
     and case o.kind
    when 'checkin_reminder' then
      exists (select 1 from app.missing_checkins(o.workspace_id, o.occurrence) x
              where x.user_id = o.user_id and app.weekly_reminder_on(x.client_id))
    when 'daily_reminder' then
      o.occurrence = app.local_today(o.workspace_id)
      and exists (select 1 from app.missing_daily(o.workspace_id, o.occurrence) x where x.user_id = o.user_id)
    when 'coach_missed_checkins' then
      exists (select 1 from public.memberships m join public.workspaces w on w.id = m.workspace_id
              where m.workspace_id = o.workspace_id and m.user_id = o.user_id and m.role = 'owner'
                and m.status = 'active' and w.status = 'active')
      and exists (select 1 from app.missing_checkins(o.workspace_id, o.occurrence))
    when 'message_received' then
      exists (select 1 from public.messages x
              join public.message_threads t on t.client_id = x.client_id
              join public.client_profiles cp on cp.id = x.client_id and cp.archived_at is null
              join public.workspaces w on w.id = x.workspace_id and w.status = 'active'
              join public.memberships m on m.workspace_id = x.workspace_id and m.user_id = o.user_id and m.status = 'active'
              where x.id = o.subject_id
                and case when x.from_coach then m.id = cp.membership_id and x.created_at > coalesce(t.client_read_at, '-infinity')
                         else m.role = 'owner' and x.created_at > coalesce(t.coach_read_at, '-infinity') end)
    when 'checkin_reviewed' then
      exists (select 1 from public.checkin_reviews r
              join public.weekly_checkins c on c.id = r.checkin_id
              join public.client_profiles cp on cp.id = c.client_id and cp.archived_at is null
              join public.workspaces w on w.id = c.workspace_id and w.status = 'active'
              join public.memberships m on m.id = cp.membership_id and m.user_id = o.user_id and m.status = 'active'
              where r.checkin_id = o.subject_id and r.acknowledged_at is null)
    else false end
$$;

-- As before, and also hands out what the new emails need: which workspace, whether the reader is its coach, and,
-- for a client's message or review email only, the business name.
drop function public.job_claim_emails(text, integer);
create function public.job_claim_emails(token text, max_rows integer default 50)
returns table (outbox_id uuid, email text, kind text, attempts smallint, workspace_id uuid, to_coach boolean, business text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare o public.email_outbox;
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  for o in
    select * from public.email_outbox e
    where (e.status in ('queued', 'failed') and e.next_attempt_at <= now())
       or (e.status = 'sending' and e.updated_at < now() - interval '15 minutes')
    order by e.next_attempt_at
    limit least(greatest(coalesce(max_rows, 50), 1), 200)
    for update skip locked
  loop
    if not app.still_due(o) then
      update public.email_outbox set status = 'cancelled', updated_at = now() where id = o.id;
      continue;
    end if;
    update public.email_outbox set status = 'sending', attempts = o.attempts + 1, updated_at = now()
      where id = o.id;
    outbox_id := o.id; kind := o.kind; attempts := o.attempts + 1; workspace_id := o.workspace_id;
    email := (select u.email from auth.users u where u.id = o.user_id);
    to_coach := exists (select 1 from public.memberships m where m.workspace_id = o.workspace_id and m.user_id = o.user_id
                          and m.role = 'owner' and m.status = 'active');
    business := case when o.subject_id is not null and not to_coach then
      (select coalesce(nullif(btrim(w.business_name), ''), w.name) from public.workspaces w where w.id = o.workspace_id) end;
    return next;
  end loop;
end $$;
revoke all on function public.job_claim_emails(text, integer) from public;
grant execute on function public.job_claim_emails(text, integer) to anon, authenticated;
