-- Emails about the noticeboard (Nayeeb, 22 Dec): when a coach publishes an update, guide, event or poll, every client
-- who can see it gets one email. Everyone, or only the chosen clients, exactly as the coach set the audience.
--   * once per item and client: editing or publishing again sends nothing new, but a client added later gets theirs
--   * drafts send nothing; an item archived, or a client taken off the list, before the email goes cancels it
--   * the email says what kind of item it is and names the business, never the title or the text
--   * the same personal switch as message and check-in reply emails (set_email_updates), and the same stop switch
-- Run it after the matching app version is live: the older app cannot word these emails.

alter table public.email_outbox drop constraint email_outbox_subject_check;
alter table public.email_outbox drop constraint email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('checkin_reminder', 'coach_missed_checkins', 'daily_reminder', 'message_received', 'checkin_reviewed',
                  'board_post', 'board_guide', 'board_event', 'board_poll'));
-- An email about something that happened always says which thing; a reminder never does.
alter table public.email_outbox add constraint email_outbox_subject_check
  check ((subject_id is null) = (kind in ('checkin_reminder', 'coach_missed_checkins', 'daily_reminder')));

-- Alerts, and now emails, every client who can see a published item and has not been told about it yet.
create or replace function app.board_alert(item uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.board_items; c record; told boolean; muted boolean; mail boolean := app.control_on('email');
begin
  select * into i from public.board_items where id = item;
  if i.id is null or i.status <> 'published' then return; end if;
  for c in select cp.id, cp.membership_id, m.user_id from public.client_profiles cp
             join public.memberships m on m.id = cp.membership_id
            where cp.workspace_id = i.workspace_id and cp.archived_at is null
              and (i.audience = 'everyone' or exists (select 1 from public.board_recipients r where r.item_id = i.id and r.client_id = cp.id)) loop
    told := exists (select 1 from public.notifications n where n.recipient_id = c.membership_id and n.event_key = 'board:' || i.id);
    muted := exists (select 1 from public.notification_mutes n where n.membership_id = c.membership_id and n.kind = 'board_posted');
    perform app.notify(i.workspace_id, c.membership_id, 'board_posted', 'board:' || i.id, c.id, i.id);
    -- Someone who muted the in-app alert has no record of being told, so an old item being edited doesn't email them.
    if mail and not told and (not muted or i.published_at > now() - interval '1 day') and app.wants_updates(c.user_id) then
      insert into public.email_outbox (user_id, workspace_id, kind, occurrence, subject_id)
        values (c.user_id, i.workspace_id, 'board_' || i.kind, app.local_today(i.workspace_id), i.id)
        on conflict do nothing;
    end if;
  end loop;
end $$;

-- The two personal switches, now told apart by whether the email is about something that happened.
create or replace function public.set_email_updates(on_off boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or on_off is null then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.email_preferences (user_id, updates, updated_at) values (uid, on_off, now())
    on conflict (user_id) do update set updates = excluded.updates, updated_at = now();
  if not on_off then
    update public.email_outbox set status = 'cancelled', updated_at = now()
      where user_id = uid and status in ('queued', 'failed') and subject_id is not null;
  end if;
end $$;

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
      where user_id = uid and status in ('queued', 'failed') and subject_id is null;
  end if;
end $$;

-- As before, plus the noticeboard: still published, the client still in the audience, and not opened in the app yet.
create or replace function app.still_due(o public.email_outbox)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.control_on('email')
     and case when o.subject_id is not null then app.wants_updates(o.user_id) else app.wants_email(o.user_id) end
     and case
    when o.kind = 'checkin_reminder' then
      exists (select 1 from app.missing_checkins(o.workspace_id, o.occurrence) x
              where x.user_id = o.user_id and app.weekly_reminder_on(x.client_id))
    when o.kind = 'daily_reminder' then
      o.occurrence = app.local_today(o.workspace_id)
      and exists (select 1 from app.missing_daily(o.workspace_id, o.occurrence) x where x.user_id = o.user_id)
    when o.kind = 'coach_missed_checkins' then
      exists (select 1 from public.memberships m join public.workspaces w on w.id = m.workspace_id
              where m.workspace_id = o.workspace_id and m.user_id = o.user_id and m.role = 'owner'
                and m.status = 'active' and w.status = 'active')
      and exists (select 1 from app.missing_checkins(o.workspace_id, o.occurrence))
    when o.kind = 'message_received' then
      exists (select 1 from public.messages x
              join public.message_threads t on t.client_id = x.client_id
              join public.client_profiles cp on cp.id = x.client_id and cp.archived_at is null
              join public.workspaces w on w.id = x.workspace_id and w.status = 'active'
              join public.memberships m on m.workspace_id = x.workspace_id and m.user_id = o.user_id and m.status = 'active'
              where x.id = o.subject_id
                and case when x.from_coach then m.id = cp.membership_id and x.created_at > coalesce(t.client_read_at, '-infinity')
                         else m.role = 'owner' and x.created_at > coalesce(t.coach_read_at, '-infinity') end)
    when o.kind = 'checkin_reviewed' then
      exists (select 1 from public.checkin_reviews r
              join public.weekly_checkins c on c.id = r.checkin_id
              join public.client_profiles cp on cp.id = c.client_id and cp.archived_at is null
              join public.workspaces w on w.id = c.workspace_id and w.status = 'active'
              join public.memberships m on m.id = cp.membership_id and m.user_id = o.user_id and m.status = 'active'
              where r.checkin_id = o.subject_id and r.acknowledged_at is null)
    when o.kind like 'board\_%' then
      exists (select 1 from public.board_items b
              join public.workspaces w on w.id = b.workspace_id and w.status = 'active'
              join public.memberships m on m.workspace_id = b.workspace_id and m.user_id = o.user_id and m.status = 'active'
              join public.client_profiles cp on cp.membership_id = m.id and cp.archived_at is null
              where b.id = o.subject_id and b.status = 'published'
                and (b.audience = 'everyone' or exists (select 1 from public.board_recipients r where r.item_id = b.id and r.client_id = cp.id))
                and not exists (select 1 from public.notifications n where n.recipient_id = m.id and n.event_key = 'board:' || b.id and n.read_at is not null))
    else false end
$$;
