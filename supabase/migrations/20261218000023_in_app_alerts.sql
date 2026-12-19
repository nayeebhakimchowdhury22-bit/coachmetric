-- CM18 in-app alerts (alignment spec, phase 3). Browser push is not built: it waits for the privacy review.
--   * an alert is written by a trigger on the record it describes, so every way of creating that record alerts once
--   * each alert has an event key; one per event, recipient and channel (only 'in_app' today)
--   * coach alerts: check-in sent, skip request, data request, invitation accepted, starting questions done
--   * client alerts: feedback sent, new programme
--   * alerts carry the record and client they point at; the app builds the link from those, and the page it opens
--     checks access again, so an alert kept after access is removed opens nothing
--   * reading an alert changes only read_at: a check-in stays in the queue until feedback is sent
--   * people can mute a kind of alert for themselves; muting stops new alerts only
-- Older functions (submit_weekly_checkin, send_review, submit_review) still insert a bare row with no event key.
-- Those rows are skipped by a trigger, so the record's own trigger is the single source and nothing is doubled.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications
  add column event_key text,
  add column channel text not null default 'in_app' check (channel in ('in_app')),
  add column client_id uuid references public.client_profiles (id) on delete cascade,
  add column subject_id uuid,
  add constraint notifications_kind_check check (kind in (
    'checkin_submitted', 'skip_requested', 'rights_requested', 'client_joined', 'intake_completed',
    'feedback_sent', 'programme_assigned', 'reminder'));
update public.notifications set event_key = 'legacy:' || id where event_key is null;
alter table public.notifications alter column event_key set not null,
  add constraint notifications_event_key_len check (char_length(event_key) <= 100);
create unique index notifications_one_per_event on public.notifications (recipient_id, channel, event_key);
create index notifications_unread on public.notifications (recipient_id, created_at) where read_at is null;
create index notifications_client on public.notifications (client_id) where client_id is not null;

create function app.skip_bare_notification() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.event_key is null then return null; end if;
  return new;
end $$;
create trigger a_skip_bare before insert on public.notifications for each row execute function app.skip_bare_notification();

-- Personal mutes.
create table public.notification_mutes (
  membership_id uuid not null references public.memberships (id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default now(),
  primary key (membership_id, kind)
);
alter table public.notification_mutes enable row level security;
revoke all on public.notification_mutes from anon, authenticated;
grant select on public.notification_mutes to authenticated;
create policy own_read on public.notification_mutes for select to authenticated
  using (membership_id in (select m.id from public.memberships m where m.user_id = (select auth.uid())));

create function app.owner_membership(ws uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select m.id from public.memberships m where m.workspace_id = ws and m.role = 'owner' and m.status = 'active' limit 1
$$;

create function app.notify(ws uuid, recipient uuid, p_kind text, p_event text, client uuid, subject uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if recipient is null then return; end if;
  if exists (select 1 from public.notification_mutes m where m.membership_id = recipient and m.kind = p_kind) then return; end if;
  insert into public.notifications (workspace_id, recipient_id, kind, event_key, client_id, subject_id)
    values (ws, recipient, p_kind, p_event, client, subject)
    on conflict (recipient_id, channel, event_key) do nothing;
end $$;
revoke all on function app.notify(uuid, uuid, text, text, uuid, uuid) from public, anon, authenticated;

-- ---------- sources ----------
create function app.alert_checkin() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify(new.workspace_id, app.owner_membership(new.workspace_id), 'checkin_submitted', 'checkin:' || new.id, new.client_id, new.id);
  return null;
end $$;
create trigger alert_checkin after insert on public.weekly_checkins for each row execute function app.alert_checkin();

create function app.alert_skip() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify(new.workspace_id, app.owner_membership(new.workspace_id), 'skip_requested', 'skip:' || new.id, new.client_id, new.id);
  return null;
end $$;
create trigger alert_skip after insert on public.checkin_skip_requests for each row execute function app.alert_skip();

create function app.alert_rights() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify(new.workspace_id, app.owner_membership(new.workspace_id), 'rights_requested', 'rights:' || new.id, new.client_id, new.id);
  return null;
end $$;
create trigger alert_rights after insert on public.rights_requests for each row execute function app.alert_rights();

create function app.alert_joined() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify(new.workspace_id, app.owner_membership(new.workspace_id), 'client_joined', 'joined:' || new.id, new.id, new.id);
  return null;
end $$;
create trigger alert_joined after insert on public.client_profiles for each row execute function app.alert_joined();

create function app.alert_intake() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify(new.workspace_id, app.owner_membership(new.workspace_id), 'intake_completed', 'intake:' || new.id, new.client_id, new.id);
  return null;
end $$;
create trigger alert_intake after insert on public.intake_submissions for each row execute function app.alert_intake();

create function app.alert_feedback() returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.client_profiles;
begin
  select cp.* into c from public.weekly_checkins w join public.client_profiles cp on cp.id = w.client_id where w.id = new.checkin_id;
  perform app.notify(new.workspace_id, c.membership_id, 'feedback_sent', 'feedback:' || new.checkin_id, c.id, new.checkin_id);
  return null;
end $$;
create trigger alert_feedback after insert on public.checkin_reviews for each row execute function app.alert_feedback();

create function app.alert_programme() returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.client_profiles;
begin
  select * into c from public.client_profiles where id = new.client_id;
  perform app.notify(new.workspace_id, c.membership_id, 'programme_assigned', 'assign:' || new.id, c.id, new.id);
  return null;
end $$;
create trigger alert_programme after insert on public.programme_assignments for each row execute function app.alert_programme();

-- ---------- reading ----------
-- Marks some (ids) or all (ids null) of the caller's own alerts in this workspace as read. Returns how many changed.
create function public.mark_alerts_read(ws uuid, ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare mid uuid := app.membership_id(ws, array['owner', 'client']::public.member_role[]); n integer;
begin
  if mid is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if ids is not null and cardinality(ids) > 200 then raise exception 'selection_invalid' using errcode = 'P0001'; end if;
  update public.notifications set read_at = now()
   where recipient_id = mid and read_at is null and (ids is null or id = any (ids));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.mark_alerts_read(uuid, uuid[]) from public;
grant execute on function public.mark_alerts_read(uuid, uuid[]) to authenticated;

create function public.set_alert_mute(ws uuid, p_kind text, muted boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  select * into m from public.memberships where id = app.membership_id(ws, array['owner', 'client']::public.member_role[]);
  if m.id is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if muted is null or not (
       (m.role = 'owner' and p_kind in ('checkin_submitted', 'skip_requested', 'rights_requested', 'client_joined', 'intake_completed'))
    or (m.role = 'client' and p_kind in ('feedback_sent', 'programme_assigned'))) then
    raise exception 'alert_kind_invalid' using errcode = 'P0001';
  end if;
  if muted then
    insert into public.notification_mutes (membership_id, kind) values (m.id, p_kind) on conflict do nothing;
  else
    delete from public.notification_mutes where membership_id = m.id and kind = p_kind;
  end if;
end $$;
revoke all on function public.set_alert_mute(uuid, text, boolean) from public;
grant execute on function public.set_alert_mute(uuid, text, boolean) to authenticated;

-- Direct updates are no longer needed; reading goes through mark_alerts_read.
drop policy recipient_mark_read on public.notifications;
revoke update on public.notifications from authenticated;
