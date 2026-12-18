-- P04: invitation-only sign-up, manual coach approval and MFA for owners.

-- ---------- coach approvals (manual pilot onboarding) ----------
-- Rows are added by the founder from the Supabase SQL editor with approve_coach().
-- No signed-in user can read or write this table.
create table public.coach_approvals (
  email text primary key check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  business_name text not null check (char_length(business_name) between 1 and 80),
  approved_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  claimed_at timestamptz,
  workspace_id uuid references public.workspaces (id)
);
alter table public.coach_approvals enable row level security;
revoke all on public.coach_approvals from anon, authenticated;

-- Founder-only helper. Not granted to any API role, so it only runs from the SQL editor.
create function public.approve_coach(coach_email text, business text)
returns void language sql security definer set search_path = '' as $$
  insert into public.coach_approvals (email, business_name)
  values (lower(trim(coach_email)), trim(business))
  on conflict (email) do update
    set business_name = excluded.business_name, approved_at = now(),
        expires_at = now() + interval '14 days'
    where public.coach_approvals.claimed_at is null
$$;
revoke all on function public.approve_coach(text, text) from public, anon, authenticated;

-- ---------- block open registration ----------
-- Supabase calls this before creating any user. Only an invited client or an approved
-- coach may get an account. The message is the same either way, so it reveals nothing.
create function public.hook_before_user_created(event jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e text := lower(trim(coalesce(event -> 'user' ->> 'email', '')));
begin
  if e <> '' and (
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

-- ---------- approved coach claims a workspace ----------
-- Runs after the coach has signed in with a verified email. Creates the workspace and
-- the owner membership in one transaction. The pilot subscription starts as 'trialing'
-- until Stripe test billing replaces it (P09).
create function public.claim_coach_workspace(time_zone text default 'Europe/London')
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); u record; a public.coach_approvals; ws uuid; mid uuid;
begin
  if uid is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = time_zone) then
    raise exception 'time_zone_invalid' using errcode = '22023';
  end if;
  select email, email_confirmed_at into u from auth.users where id = uid;
  select * into a from public.coach_approvals where email = lower(u.email) for update;
  if u.email_confirmed_at is null or a.email is null or a.claimed_at is not null or a.expires_at <= now() then
    raise exception 'approval_invalid' using errcode = '42501';
  end if;
  insert into public.workspaces (name, time_zone) values (a.business_name, time_zone) returning id into ws;
  insert into public.workspace_subscriptions (workspace_id, plan, status) values (ws, 'professional', 'trialing');
  insert into public.memberships (workspace_id, user_id, role) values (ws, uid, 'owner') returning id into mid;
  insert into public.profiles (user_id, display_name) values (uid, split_part(u.email, '@', 1)) on conflict (user_id) do nothing;
  update public.coach_approvals set claimed_at = now(), workspace_id = ws where email = a.email;
  return ws;
end $$;
revoke all on function public.claim_coach_workspace(text) from public, anon;
grant execute on function public.claim_coach_workspace(text) to authenticated;

-- ---------- MFA: owners need an aal2 session for any owner access ----------
-- A stolen password-less code alone is not enough to read a coach's client records.
create or replace function app.membership_id(ws uuid, roles public.member_role[])
returns uuid language sql stable security definer set search_path = '' as $$
  select m.id
  from public.memberships m
  join public.workspaces w on w.id = m.workspace_id
  where m.workspace_id = ws
    and m.user_id = auth.uid()
    and m.status = 'active'
    and w.status = 'active'
    and m.role = any (roles)
    and (m.role <> 'owner' or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2')
  limit 1
$$;

create or replace function public.platform_overview()
returns table (workspaces_active bigint, workspaces_suspended bigint, owners_active bigint, clients_active bigint, subscriptions_active bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.platform_admins where user_id = auth.uid())
     or coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select
    (select count(*) from public.workspaces where status = 'active'),
    (select count(*) from public.workspaces where status = 'suspended'),
    (select count(*) from public.memberships where role = 'owner' and status = 'active'),
    (select count(*) from public.client_profiles where archived_at is null),
    (select count(*) from public.workspace_subscriptions where status in ('trialing', 'active'));
end $$;

-- ---------- what the signed-in person is, for routing only ----------
-- The app uses this to choose a screen. It grants nothing: every query is still
-- checked by row-level security.
create function public.my_memberships()
returns table (workspace_id uuid, workspace_name text, role public.member_role, needs_mfa boolean)
language sql stable security definer set search_path = '' as $$
  select m.workspace_id, w.name, m.role,
         (m.role = 'owner' and coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2')
  from public.memberships m
  join public.workspaces w on w.id = m.workspace_id
  where m.user_id = auth.uid() and m.status = 'active' and w.status = 'active'
  order by m.created_at
$$;
revoke all on function public.my_memberships() from public, anon;
grant execute on function public.my_memberships() to authenticated;

create function public.has_coach_approval()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.coach_approvals a join auth.users u on lower(u.email) = a.email
                 where u.id = auth.uid() and u.email_confirmed_at is not null
                   and a.claimed_at is null and a.expires_at > now())
$$;
revoke all on function public.has_coach_approval() from public, anon;
grant execute on function public.has_coach_approval() to authenticated;
