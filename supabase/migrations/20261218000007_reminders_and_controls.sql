-- CoachMetric pilot essentials (P10 + P11 emergency stop).
--   * Emergency stop: one row of switches the founder flips in the SQL editor. Enforced in the database.
--   * Email preferences per person (clients and coaches can turn reminder emails off).
--   * Durable email outbox for check-in reminders and coach alerts: one row per person, kind and
--     occurrence (so nothing is sent twice), retries with backoff, a dead state, cancellation when the
--     person is no longer eligible, and a suppression list for bounces.
--   * The scheduled job authenticates with a job token. Only its SHA-256 digest is stored here.
-- Additive only: new tables, new functions, new triggers. Rolling the app back needs no schema change.

-- ---------- emergency stop ----------
create table public.app_controls (
  id boolean primary key default true check (id),
  signups boolean not null default true,      -- new accounts (coach approvals and invited clients)
  invitations boolean not null default true,  -- coaches creating invitations
  joins boolean not null default true,        -- clients accepting invitations
  email boolean not null default true,        -- every email the app sends (invites, reminders, alerts)
  imports boolean not null default false,     -- CSV import (P08, not built)
  checkout boolean not null default false,    -- Stripe checkout (P09, not built)
  updated_at timestamptz not null default now()
);
insert into public.app_controls default values;
alter table public.app_controls enable row level security;
revoke all on public.app_controls from anon, authenticated;

create function app.control_on(name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((to_jsonb(c) ->> name)::boolean, false) from public.app_controls c where c.id
$$;
revoke all on function app.control_on(text) from public, anon, authenticated;

-- The app asks this before sending an invite email. Reveals one switch, nothing else.
create function public.email_sending_on()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.control_on('email')
$$;
revoke all on function public.email_sending_on() from public;
grant execute on function public.email_sending_on() to authenticated;

create function app.stop_if_paused()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not app.control_on(tg_argv[0]) then raise exception 'paused' using errcode = 'P0001'; end if;
  return new;
end $$;

create trigger invitations_paused before insert on public.invitations
  for each row execute function app.stop_if_paused('invitations');
create trigger joins_paused before insert on public.memberships
  for each row when (new.role = 'client') execute function app.stop_if_paused('joins');
create trigger coach_claims_paused before insert on public.workspaces
  for each row execute function app.stop_if_paused('signups');

-- Same hook as P04, plus the sign-up switch.
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e text := lower(trim(coalesce(event -> 'user' ->> 'email', '')));
begin
  if app.control_on('signups') and e <> '' and (
       exists (select 1 from public.invitations i
               where i.email = e and i.consumed_at is null and i.revoked_at is null and i.expires_at > now())
    or exists (select 1 from public.coach_approvals a
               where a.email = e and a.claimed_at is null and a.expires_at > now())) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'message', 'CoachMetric is invitation only. Ask your coach for an invitation.', 'http_code', 403));
end $$;
revoke all on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;

-- ---------- email preferences ----------
create table public.email_preferences (
  user_id uuid primary key references auth.users (id),
  reminders boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.email_preferences enable row level security;
revoke all on public.email_preferences from anon, authenticated;
grant select on public.email_preferences to authenticated;
create policy self_read on public.email_preferences for select to authenticated
  using (user_id = (select auth.uid()));

create function public.my_email_reminders()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select reminders from public.email_preferences where user_id = auth.uid()), true)
$$;
revoke all on function public.my_email_reminders() from public;
grant execute on function public.my_email_reminders() to authenticated;

-- Anyone signed in may switch their own reminder emails on or off. Clients also get a consent-history
-- entry in each workspace where they are an active client.
create function public.set_email_reminders(on_off boolean, notice_version text)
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
      where user_id = uid and status in ('queued', 'failed');
  end if;
end $$;

-- ---------- outbox ----------
create table public.email_suppressions (
  user_id uuid primary key references auth.users (id),
  reason text not null check (reason in ('bounce', 'complaint', 'manual')),
  created_at timestamptz not null default now()
);
alter table public.email_suppressions enable row level security;
revoke all on public.email_suppressions from anon, authenticated;

-- status: queued -> sending -> accepted (the provider took it) | failed (will retry) -> dead (gave up)
--         queued/failed -> cancelled (no longer eligible, switched off, or emergency stop)
create table public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  workspace_id uuid not null references public.workspaces (id),
  kind text not null check (kind in ('checkin_reminder', 'coach_missed_checkins')),
  occurrence date not null, -- the Monday of the check-in week the email is about
  status text not null default 'queued' check (status in ('queued', 'sending', 'accepted', 'failed', 'dead', 'cancelled')),
  attempts smallint not null default 0,
  next_attempt_at timestamptz not null default now(),
  provider_message_id text check (char_length(provider_message_id) <= 100),
  last_error text check (char_length(last_error) <= 40), -- a status code or short reason, never content
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, workspace_id, kind, occurrence)
);
create index email_outbox_due on public.email_outbox (next_attempt_at) where status in ('queued', 'failed', 'sending');
create index email_outbox_workspace_id_fk on public.email_outbox (workspace_id);
alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;

-- ---------- job token ----------
create table public.job_tokens (
  name text primary key,
  digest bytea not null,
  created_at timestamptz not null default now()
);
alter table public.job_tokens enable row level security;
revoke all on public.job_tokens from anon, authenticated;

create function app.job_token_ok(token text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(char_length(token) >= 32, false)
     and exists (select 1 from public.job_tokens where name = 'email_job'
                 and digest = sha256(convert_to(token, 'UTF8')))
$$;
revoke all on function app.job_token_ok(text) from public, anon, authenticated;

-- ---------- eligibility ----------
-- Monday of the last complete week in the workspace's own time zone (the week a check-in is for).
create function app.checkin_week(ws uuid)
returns date language sql stable security definer set search_path = '' as $$
  select app.local_today(ws) - ((extract(isodow from app.local_today(ws))::int - 1) + 7)
$$;

create function app.wants_email(uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select reminders from public.email_preferences where user_id = uid), true)
     and not exists (select 1 from public.email_suppressions where user_id = uid)
$$;

-- Active clients in active workspaces who have not checked in for the given week.
create function app.missing_checkins(ws uuid, week date)
returns table (user_id uuid, client_id uuid) language sql stable security definer set search_path = '' as $$
  select m.user_id, cp.id
  from public.client_profiles cp
  join public.memberships m on m.id = cp.membership_id and m.status = 'active' and m.role = 'client'
  join public.workspaces w on w.id = cp.workspace_id and w.status = 'active'
  where cp.workspace_id = ws and cp.archived_at is null
    and cp.created_at < (week + 7)::timestamp at time zone w.time_zone -- joined before that week ended
    and not exists (select 1 from public.weekly_checkins c where c.client_id = cp.id and c.week_start = week)
$$;

create function app.still_due(o public.email_outbox)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.control_on('email') and app.wants_email(o.user_id) and case o.kind
    when 'checkin_reminder' then
      exists (select 1 from app.missing_checkins(o.workspace_id, o.occurrence) x where x.user_id = o.user_id)
    when 'coach_missed_checkins' then
      exists (select 1 from public.memberships m join public.workspaces w on w.id = m.workspace_id
              where m.workspace_id = o.workspace_id and m.user_id = o.user_id and m.role = 'owner'
                and m.status = 'active' and w.status = 'active')
      and exists (select 1 from app.missing_checkins(o.workspace_id, o.occurrence))
    else false end
$$;

-- ---------- job functions (called by the scheduled job with the job token) ----------
-- Clients: reminded on Monday or Tuesday (local) for last week. Coaches: one alert on Wednesday or
-- Thursday if any client is still missing. Two-day windows so one missed run doesn't lose a week;
-- the unique key means a second run never sends twice.
create function public.job_enqueue_reminders(token text, run_at timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare n int := 0; k int; w record; dow int; week date;
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not app.control_on('email') then return 0; end if;
  for w in select id, time_zone from public.workspaces where status = 'active' loop
    dow := extract(isodow from (run_at at time zone w.time_zone))::int;
    week := (run_at at time zone w.time_zone)::date - ((dow - 1) + 7);
    if dow in (1, 2) then
      insert into public.email_outbox (user_id, workspace_id, kind, occurrence)
        select x.user_id, w.id, 'checkin_reminder', week from app.missing_checkins(w.id, week) x
        where app.wants_email(x.user_id)
        on conflict do nothing;
      get diagnostics k = row_count; n := n + k;
    elsif dow in (3, 4) and exists (select 1 from app.missing_checkins(w.id, week)) then
      insert into public.email_outbox (user_id, workspace_id, kind, occurrence)
        select m.user_id, w.id, 'coach_missed_checkins', week from public.memberships m
        where m.workspace_id = w.id and m.role = 'owner' and m.status = 'active' and app.wants_email(m.user_id)
        on conflict do nothing;
      get diagnostics k = row_count; n := n + k;
    end if;
  end loop;
  return n;
end $$;

-- Hands out up to max_rows emails that are due, after re-checking each one. Rows that are no longer
-- due are cancelled. A row stuck in 'sending' for 15 minutes (a crashed run) becomes due again; the
-- provider idempotency key stops a duplicate if the first attempt did get through.
create function public.job_claim_emails(token text, max_rows integer default 50)
returns table (outbox_id uuid, email text, kind text, attempts smallint)
language plpgsql security definer set search_path = '' as $$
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
    outbox_id := o.id; kind := o.kind; attempts := o.attempts + 1;
    select u.email into email from auth.users u where u.id = o.user_id;
    return next;
  end loop;
end $$;

-- Records what the provider said. Failures back off 15 min, 30, 60, 120; the fifth failure is final.
create function public.job_report_email(token text, outbox_id uuid, accepted boolean,
                                        provider_id text default null, error_code text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare a smallint;
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  select e.attempts into a from public.email_outbox e where e.id = outbox_id and e.status = 'sending' for update;
  if a is null then return; end if;
  if accepted then
    update public.email_outbox set status = 'accepted', provider_message_id = left(provider_id, 100),
      last_error = null, updated_at = now() where id = outbox_id;
  else
    update public.email_outbox set
      status = case when a >= 5 then 'dead' else 'failed' end,
      next_attempt_at = now() + interval '15 minutes' * power(2, a - 1),
      last_error = left(coalesce(error_code, 'error'), 40), updated_at = now()
    where id = outbox_id;
  end if;
end $$;

-- Counters for the job's log line and for the founder's checks. Counts only, no people.
create function public.job_email_stats(token text)
returns table (queued bigint, sending bigint, accepted_24h bigint, failed bigint, dead bigint, oldest_due_minutes integer)
language sql stable security definer set search_path = '' as $$
  select count(*) filter (where status = 'queued'),
         count(*) filter (where status = 'sending'),
         count(*) filter (where status = 'accepted' and updated_at > now() - interval '24 hours'),
         count(*) filter (where status = 'failed'),
         count(*) filter (where status = 'dead'),
         coalesce(extract(epoch from now() - min(next_attempt_at) filter (where status in ('queued', 'failed')))::int / 60, 0)
  from public.email_outbox
  where app.job_token_ok(token)
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.job_enqueue_reminders(text, timestamptz)', 'public.job_claim_emails(text, integer)',
    'public.job_report_email(text, uuid, boolean, text, text)', 'public.job_email_stats(text)'] loop
    execute format('revoke all on function %s from public', f);
    -- The job calls these with the public key and proves itself with the job token.
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;

-- Internal helpers: not callable from the API.
revoke all on function app.stop_if_paused(), app.checkin_week(uuid), app.wants_email(uuid),
  app.missing_checkins(uuid, date), app.still_due(public.email_outbox) from public, anon, authenticated;
revoke all on function public.set_email_reminders(boolean, text) from public;
grant execute on function public.set_email_reminders(boolean, text) to authenticated;

-- Workspaces created before this migration keep working; nothing else to backfill.
