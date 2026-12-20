-- Two-step sign-in is set up once (Nayeeb, 20 Dec).
-- Until now a coach owner, and a platform admin, had to enter an authenticator code at every sign-in: the database
-- gave owner access only to an aal2 session. Now owner and admin access needs an authenticator app that has been set
-- up and verified once, at registration. A coach who never finished set-up still gets no owner access and is sent to
-- set it up; one who did is not asked for the code again. Signing in still needs the one-time code sent by email.
-- Clients are unchanged (they never needed an authenticator).

-- The caller has a verified authenticator app (or is already in a session that used one).
create function app.has_second_factor() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
$$;
revoke all on function app.has_second_factor() from public, anon;
grant execute on function app.has_second_factor() to authenticated;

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
    and (m.role <> 'owner' or app.has_second_factor())
  limit 1
$$;

create or replace function app.owned_workspaces() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.workspace_id
    from public.memberships m join public.workspaces w on w.id = m.workspace_id
   where m.user_id = auth.uid() and m.status = 'active' and w.status = 'active' and m.role = 'owner'
     and app.has_second_factor()
$$;

create or replace function app.my_places() returns table (workspace_id uuid, membership_id uuid)
language sql stable security definer set search_path = '' as $$
  select m.workspace_id, m.id
    from public.memberships m join public.workspaces w on w.id = m.workspace_id
   where m.user_id = auth.uid() and m.status = 'active' and w.status = 'active' and m.role in ('owner', 'client')
     and (m.role <> 'owner' or app.has_second_factor())
$$;

create or replace function public.my_memberships()
returns table (workspace_id uuid, workspace_name text, role public.member_role, needs_mfa boolean)
language sql stable security definer set search_path = '' as $$
  select m.workspace_id, w.name, m.role,
         (m.role = 'owner' and not app.has_second_factor())
  from public.memberships m
  join public.workspaces w on w.id = m.workspace_id
  where m.user_id = auth.uid() and m.status = 'active' and w.status = 'active'
  order by m.created_at
$$;

create or replace function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins a where a.user_id = auth.uid())
     and app.has_second_factor()
$$;

create or replace function public.platform_overview()
returns table (workspaces_active bigint, workspaces_suspended bigint, owners_active bigint, clients_active bigint, subscriptions_active bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.platform_admins where user_id = auth.uid())
     or not app.has_second_factor() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select
    (select count(*) from public.workspaces where status = 'active'),
    (select count(*) from public.workspaces where status = 'suspended'),
    (select count(*) from public.memberships where role = 'owner' and status = 'active'),
    (select count(*) from public.client_profiles where archived_at is null),
    (select count(*) from public.workspace_subscriptions where status in ('trialing', 'active'));
end $$;
