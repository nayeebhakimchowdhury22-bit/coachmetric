-- Self-service coach sign-up ("Join now" on the landing page), 20 Dec 2026.
-- A coach gives a business name and email on /start. That records a short-lived, self-made approval,
-- so the existing gate (hook_before_user_created), the emailed code and /welcome all work as before.
-- Self-made approvals start the workspace on the free Starter plan (5 client places).
-- Founder approvals (approve_coach) keep their plan. Clients still join only by invitation.

-- ---------- where an approval came from ----------
alter table public.coach_approvals add column source text not null default 'founder' check (source in ('founder', 'self'));

-- ---------- price list (founder, 20 Dec): Starter free up to 5 clients ----------
-- Pro and Elite stay as they are until in-app billing moves to the new prices with Stripe.
update public.plans set name = 'Starter', monthly_price_pence = 0, client_places = 5, enabled = true where code = 'starter';

-- ---------- anyone can start: record a self-made approval ----------
-- Callable signed out. Says nothing about whether the address already has an account.
-- Never touches a founder approval or a workspace already claimed. Refuses when sign-ups are
-- paused, and slows down if many self sign-ups arrive in one hour (one per address per minute).
create function public.start_coach_signup(coach_email text, business text)
returns void language plpgsql security definer set search_path = '' as $$
declare e text := lower(trim(coalesce(coach_email, ''))); b text := trim(coalesce(business, ''));
begin
  if not app.control_on('signups') then raise exception 'paused' using errcode = 'P0001'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(e) > 254 then raise exception 'email_invalid' using errcode = '22023'; end if;
  if char_length(b) not between 1 and 80 then raise exception 'business_invalid' using errcode = '22023'; end if;
  if (select count(*) from public.coach_approvals where source = 'self' and approved_at > now() - interval '1 hour') >= 60 then
    raise exception 'busy' using errcode = 'P0001';
  end if;
  insert into public.coach_approvals (email, business_name, source, expires_at)
  values (e, b, 'self', now() + interval '1 day')
  on conflict (email) do update
    set business_name = excluded.business_name, approved_at = now(), expires_at = excluded.expires_at
    where public.coach_approvals.claimed_at is null and public.coach_approvals.source = 'self'
      and public.coach_approvals.approved_at < now() - interval '1 minute';
end $$;
revoke all on function public.start_coach_signup(text, text) from public;
grant execute on function public.start_coach_signup(text, text) to anon, authenticated;

-- ---------- claiming: same as P04, plan by where the approval came from ----------
create or replace function public.claim_coach_workspace(time_zone text default 'Europe/London')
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
  if a.source = 'self' then
    insert into public.workspace_subscriptions (workspace_id, plan, status) values (ws, 'starter', 'active');
  else
    insert into public.workspace_subscriptions (workspace_id, plan, status) values (ws, 'professional', 'trialing');
  end if;
  insert into public.memberships (workspace_id, user_id, role) values (ws, uid, 'owner') returning id into mid;
  insert into public.profiles (user_id, display_name) values (uid, split_part(u.email, '@', 1)) on conflict (user_id) do nothing;
  update public.coach_approvals set claimed_at = now(), workspace_id = ws where email = a.email;
  return ws;
end $$;
revoke all on function public.claim_coach_workspace(text) from public, anon;
grant execute on function public.claim_coach_workspace(text) to authenticated;
