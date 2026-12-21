-- In-app billing for the four price tiers (founder, 20 Dec 2026).
--   Starter     free, up to 5 clients     plan code 'starter'
--   Pro         £25 a month, up to 40     plan code 'professional' (the code from the first release is kept)
--   Elite       £50 a month, up to 150    plan code 'business'
--   Enterprise  agreed by email; no price here
-- Every plan has every feature; they differ only by client places.
--
-- The app works out the plan from the Stripe price and passes the plan code. Changes from before:
--   * a subscription can be Pro or Elite, and moving between them changes the places straight away
--   * when a paid subscription ends the coach moves to free Starter (before: 'canceled', no new clients).
--     Clients over the 5 places stay and keep working; adding more waits until there is room
--   * a checkout that is abandoned or never paid leaves the coach's current plan alone
-- Safe to run before the matching app version is live: the earlier webhook call still works.

update public.plans set name = 'Pro', monthly_price_pence = 2500, client_places = 40, enabled = true where code = 'professional';
insert into public.plans (code, name, monthly_price_pence, client_places, assistant_seats, enabled)
  values ('business', 'Elite', 5000, 150, 0, true)
  on conflict (code) do update set name = excluded.name, monthly_price_pence = excluded.monthly_price_pence,
    client_places = excluded.client_places, enabled = true;

-- Applies Stripe's current view of one subscription. plan_code is null when the price isn't one of ours.
-- Returns what happened, for the event log.
create function public.billing_sync_plan(token text, ws uuid, customer text, subscription text, status text,
                                         price text, period_end timestamptz, cancel_at_end boolean, plan_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare cur public.workspace_subscriptions; mapped public.subscription_status; held boolean;
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  if customer !~ '^cus_[A-Za-z0-9]{6,64}$' or subscription !~ '^sub_[A-Za-z0-9]{6,64}$' then
    return 'ids_invalid';
  end if;
  select * into cur from public.workspace_subscriptions where workspace_id = ws for update;
  if cur.workspace_id is null then return 'unknown_workspace'; end if;
  -- One Stripe customer per business, and never someone else's.
  if cur.provider_customer_ref is not null and cur.provider_customer_ref <> customer then return 'customer_mismatch'; end if;
  if exists (select 1 from public.workspace_subscriptions
             where provider_customer_ref = customer and workspace_id <> ws) then return 'customer_mismatch'; end if;

  mapped := case status
    when 'active' then 'active' when 'trialing' then 'active'   -- a Stripe trial is paid-plan access
    when 'past_due' then 'past_due' when 'unpaid' then 'past_due'
    when 'incomplete' then 'incomplete'
    when 'canceled' then 'canceled' when 'incomplete_expired' then 'canceled' when 'paused' then 'canceled'
    else null end::public.subscription_status;
  if mapped is null then return 'status_unknown'; end if;
  held := cur.provider_subscription_ref is not distinct from subscription;

  -- Started but not paid: remember the customer, change nothing else.
  if mapped = 'incomplete' then
    update public.workspace_subscriptions set provider_customer_ref = customer, synced_at = now() where workspace_id = ws;
    return 'incomplete_ignored';
  end if;
  -- Ended. Only the subscription we hold matters, whatever its price was.
  if mapped = 'canceled' then
    if not held then return 'other_subscription_ignored'; end if;
    update public.workspace_subscriptions set
      status = 'active', plan = 'starter', provider_customer_ref = customer, provider_subscription_ref = null,
      provider_status = left(billing_sync_plan.status, 40), price_ref = null, current_period_end = null,
      cancel_at_period_end = false, grace_until = null, synced_at = now(), updated_at = now()
    where workspace_id = ws;
    return 'ended_to_starter';
  end if;

  if plan_code is null or plan_code not in ('professional', 'business') then return 'price_not_allowed'; end if;
  -- A second live subscription for the same business is flagged for the founder, not swapped in.
  if cur.provider_subscription_ref is not null and not held and cur.status in ('active', 'past_due') then
    return 'duplicate_subscription';
  end if;

  update public.workspace_subscriptions set
    status = mapped,
    plan = billing_sync_plan.plan_code::public.plan_code,
    provider_customer_ref = customer,
    provider_subscription_ref = subscription,
    provider_status = left(billing_sync_plan.status, 40),
    price_ref = price,
    current_period_end = period_end,
    cancel_at_period_end = coalesce(cancel_at_end, false),
    grace_until = case when mapped = 'past_due' then coalesce(cur.grace_until, now() + interval '7 days') end,
    synced_at = now(),
    updated_at = now()
  where workspace_id = ws;
  return 'synced_' || mapped::text;
end $$;
-- Called by the server with the public key; the job token is the proof.
revoke all on function public.billing_sync_plan(text, uuid, text, text, text, text, timestamptz, boolean, text) from public;
grant execute on function public.billing_sync_plan(text, uuid, text, text, text, text, timestamptz, boolean, text) to anon, authenticated;

-- The first release's call (one allowed price, always Professional) now goes through the same rules.
create or replace function public.billing_sync(token text, ws uuid, customer text, subscription text, status text,
                                               price text, period_end timestamptz, cancel_at_end boolean, allowed_price text)
returns text language sql security definer set search_path = '' as $$
  select public.billing_sync_plan(token, ws, customer, subscription, status, price, period_end, cancel_at_end,
    case when price = allowed_price then 'professional' end)
$$;
