-- Founder view of coaches (20 Dec 2026): every coach workspace with its plan, client places used and
-- whether it is at or near its limit. Platform admins with a second factor only; returns no client details.
create function public.founder_coaches()
returns table (
  workspace_id uuid, business_name text, owner_email text, created_at timestamptz, workspace_status text,
  plan text, plan_name text, subscription_status text, places integer,
  active_clients bigint, open_invites bigint, archived_clients bigint, joined_7d bigint, source text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.platform_admins where user_id = auth.uid()) or not app.has_second_factor() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select w.id, coalesce(nullif(w.business_name, ''), w.name), u.email::text, w.created_at, w.status::text,
         s.plan::text, p.name, s.status::text, p.client_places,
         (select count(*) from public.client_profiles c where c.workspace_id = w.id and c.archived_at is null),
         (select count(*) from public.invitations i where i.workspace_id = w.id and i.consumed_at is null and i.revoked_at is null and i.expires_at > now()),
         (select count(*) from public.client_profiles c where c.workspace_id = w.id and c.archived_at is not null),
         (select count(*) from public.client_profiles c where c.workspace_id = w.id and c.created_at > now() - interval '7 days'),
         coalesce((select a.source from public.coach_approvals a where a.workspace_id = w.id limit 1), 'founder')
  from public.workspaces w
  left join public.workspace_subscriptions s on s.workspace_id = w.id
  left join public.plans p on p.code = s.plan
  left join lateral (select m.user_id from public.memberships m where m.workspace_id = w.id and m.role = 'owner' order by m.created_at limit 1) o on true
  left join auth.users u on u.id = o.user_id
  order by w.created_at desc;
end $$;
revoke all on function public.founder_coaches() from public, anon;
grant execute on function public.founder_coaches() to authenticated;
