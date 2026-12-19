-- Reminder emails the coach sets per client.
--   * daily: one email in the early evening (the workspace's local time) if the client has logged nothing
--     that day. Off unless the coach turns it on.
--   * weekly: the existing Monday email if last week's check-in is missing. On unless the coach turns it off,
--     so clients who joined before this change keep getting it.
--   * the coach can set both when inviting a client (they apply when the client joins) and change them later
--   * the client's own "reminder emails" switch, bounces and the emergency stop still win over the coach's choice
--   * the emails stay generic: no name, no measurement, a link to sign-in only
-- The job now also runs in the evening (see vercel.json); a daily email is queued only by a run that falls
-- between 4 pm and 11 pm in the workspace's own time zone, and is dropped if it is no longer that day.

create table public.client_reminders (
  client_id uuid primary key references public.client_profiles (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  daily boolean not null default false,
  weekly boolean not null default true,
  changed_at timestamptz not null default now()
);
create index client_reminders_ws on public.client_reminders (workspace_id) where daily;
alter table public.client_reminders enable row level security;
revoke all on public.client_reminders from public, anon, authenticated;
grant select on public.client_reminders to authenticated;
create policy owner_or_self_read on public.client_reminders for select to authenticated using (
  workspace_id in (select app.owned_workspaces())
  or (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r));

-- What the coach chose at invitation time, carried over when the client joins.
alter table public.invitations
  add column remind_daily boolean not null default false,
  add column remind_weekly boolean not null default true;

create function app.reminders_from_invitation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare inv public.invitations;
begin
  select i.* into inv from public.invitations i
    join public.memberships m on m.id = new.membership_id
   where i.workspace_id = new.workspace_id and i.consumed_by = m.user_id
   order by i.consumed_at desc nulls last limit 1;
  if inv.id is not null then
    insert into public.client_reminders (client_id, workspace_id, daily, weekly)
      values (new.id, new.workspace_id, inv.remind_daily, inv.remind_weekly)
      on conflict (client_id) do nothing;
  end if;
  return new;
end $$;
create trigger client_reminders_from_invitation after insert on public.client_profiles
  for each row execute function app.reminders_from_invitation();

-- The coach sets reminders on an open invitation (right after creating it).
create function public.set_invitation_reminders(ws uuid, invitation uuid, p_daily boolean, p_weekly boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_daily is null or p_weekly is null then raise exception 'reminders_invalid' using errcode = 'P0001'; end if;
  update public.invitations set remind_daily = p_daily, remind_weekly = p_weekly
   where id = invitation and workspace_id = ws and consumed_at is null and revoked_at is null;
  if not found then raise exception 'reminders_invalid' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.set_invitation_reminders(uuid, uuid, boolean, boolean) from public, anon;
grant execute on function public.set_invitation_reminders(uuid, uuid, boolean, boolean) to authenticated;

-- The coach changes an existing client's reminders.
create function public.set_client_reminders(ws uuid, client uuid, p_daily boolean, p_weekly boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_daily is null or p_weekly is null
     or not exists (select 1 from public.client_profiles where id = client and workspace_id = ws) then
    raise exception 'reminders_invalid' using errcode = 'P0001';
  end if;
  insert into public.client_reminders (client_id, workspace_id, daily, weekly, changed_at)
    values (client, ws, p_daily, p_weekly, now())
    on conflict (client_id) do update set daily = excluded.daily, weekly = excluded.weekly, changed_at = now();
  -- Anything already queued that the coach just switched off is dropped.
  update public.email_outbox o set status = 'cancelled', updated_at = now()
    from public.client_profiles cp join public.memberships m on m.id = cp.membership_id
   where cp.id = client and o.user_id = m.user_id and o.workspace_id = ws and o.status in ('queued', 'failed')
     and ((o.kind = 'daily_reminder' and not p_daily) or (o.kind = 'checkin_reminder' and not p_weekly));
  perform app.write_audit(ws, 'reminders_set', 'client_profile', client::text);
end $$;
revoke all on function public.set_client_reminders(uuid, uuid, boolean, boolean) from public, anon;
grant execute on function public.set_client_reminders(uuid, uuid, boolean, boolean) to authenticated;

-- For the coach's Account tab: the two settings, and whether the client has switched reminder emails off
-- themselves (or their address bounced), so the coach knows a switch that is on may not send.
create function public.client_reminder_settings(ws uuid, client uuid)
returns table (daily boolean, weekly boolean, client_opted_out boolean)
language sql stable security definer set search_path = '' as $$
  select coalesce(r.daily, false), coalesce(r.weekly, true), not app.wants_email(m.user_id)
  from public.client_profiles cp
  join public.memberships m on m.id = cp.membership_id
  left join public.client_reminders r on r.client_id = cp.id
  where cp.id = client and cp.workspace_id = ws and app.is_owner(ws)
$$;
revoke all on function public.client_reminder_settings(uuid, uuid) from public, anon;
grant execute on function public.client_reminder_settings(uuid, uuid) to authenticated;

-- ---------- the job ----------
alter table public.email_outbox drop constraint email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('checkin_reminder', 'coach_missed_checkins', 'daily_reminder'));

-- The coach's choices, with the defaults for clients who have no row.
create function app.weekly_reminder_on(client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select weekly from public.client_reminders where client_id = client), true)
$$;
revoke all on function app.weekly_reminder_on(uuid) from public, anon, authenticated;

-- Active clients with the daily reminder on who have logged nothing on `day` (joined before that day ended).
create function app.missing_daily(ws uuid, day date)
returns table (user_id uuid, client_id uuid) language sql stable security definer set search_path = '' as $$
  select m.user_id, cp.id
  from public.client_reminders r
  join public.client_profiles cp on cp.id = r.client_id and cp.archived_at is null
  join public.memberships m on m.id = cp.membership_id and m.status = 'active' and m.role = 'client'
  join public.workspaces w on w.id = cp.workspace_id and w.status = 'active'
  where r.workspace_id = ws and r.daily
    and cp.created_at < (day + 1)::timestamp at time zone w.time_zone
    and not exists (select 1 from public.metric_observations o where o.client_id = cp.id and o.local_date = day)
$$;
revoke all on function app.missing_daily(uuid, date) from public, anon, authenticated;

-- As before (weekly reminders Monday/Tuesday, coach alert Wednesday/Thursday), now honouring the coach's
-- weekly switch, plus daily reminders from any run that lands between 16:00 and 23:59 local time.
create or replace function public.job_enqueue_reminders(token text, run_at timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare n int := 0; k int; w record; dow int; week date; loc timestamp;
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not app.control_on('email') then return 0; end if;
  for w in select id, time_zone from public.workspaces where status = 'active' loop
    loc := run_at at time zone w.time_zone;
    dow := extract(isodow from loc)::int;
    week := loc::date - ((dow - 1) + 7);
    if dow in (1, 2) then
      insert into public.email_outbox (user_id, workspace_id, kind, occurrence)
        select x.user_id, w.id, 'checkin_reminder', week from app.missing_checkins(w.id, week) x
        where app.wants_email(x.user_id) and app.weekly_reminder_on(x.client_id)
        on conflict do nothing;
      get diagnostics k = row_count; n := n + k;
    elsif dow in (3, 4) and exists (select 1 from app.missing_checkins(w.id, week)) then
      insert into public.email_outbox (user_id, workspace_id, kind, occurrence)
        select m.user_id, w.id, 'coach_missed_checkins', week from public.memberships m
        where m.workspace_id = w.id and m.role = 'owner' and m.status = 'active' and app.wants_email(m.user_id)
        on conflict do nothing;
      get diagnostics k = row_count; n := n + k;
    end if;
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

-- Checked again just before sending. A daily reminder is only sent on its own day.
create or replace function app.still_due(o public.email_outbox)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.control_on('email') and app.wants_email(o.user_id) and case o.kind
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
    else false end
$$;
