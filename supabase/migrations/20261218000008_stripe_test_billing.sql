-- CoachMetric billing, Stripe test mode (P09).
-- Only coaching businesses pay CoachMetric. No client payments, no card details here, no fitness data
-- sent to Stripe. The webhook handler fetches the current subscription from Stripe and hands it to
-- billing_sync, so the database always holds Stripe's latest view, whatever order events arrive in.
-- Access is decided here, never by the browser's return from checkout.
--
-- What each state means (the pilot rules):
--   trialing   pilot access granted at approval; full use, up to the plan's places
--   active     paid; full use
--   incomplete checkout started but the first payment isn't done; nothing changes
--   past_due   a renewal failed; existing clients keep working, adding clients pauses, and the coach
--              sees a deadline (grace_until, 7 days) to fix payment in the billing portal
--   canceled   ended; existing data stays readable and usable, adding clients pauses; the founder
--              decides when to suspend the workspace (runbook)
-- The existing capacity checks already allow new clients only in trialing and active.
-- Additive only.

alter table public.workspace_subscriptions
  add column provider_status text check (char_length(provider_status) <= 40),
  add column price_ref text check (char_length(price_ref) <= 100),
  add column cancel_at_period_end boolean not null default false,
  add column grace_until timestamptz,
  add column synced_at timestamptz;
create unique index workspace_subscriptions_customer on public.workspace_subscriptions (provider_customer_ref)
  where provider_customer_ref is not null;
create unique index workspace_subscriptions_subscription on public.workspace_subscriptions (provider_subscription_ref)
  where provider_subscription_ref is not null;

alter table public.billing_events
  add column workspace_id uuid references public.workspaces (id),
  add column outcome text check (char_length(outcome) <= 40);
create index billing_events_workspace_id_fk on public.billing_events (workspace_id);

-- Records an event before handling it. 'new' = handle it; 'done' = already handled (Stripe retried).
create function public.billing_begin_event(token text, event_id text, event_type text)
returns text language plpgsql security definer set search_path = '' as $$
declare done_at timestamptz;
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  if event_id !~ '^evt_[A-Za-z0-9]{8,64}$' or char_length(event_type) > 80 then
    raise exception 'event_invalid' using errcode = '22023';
  end if;
  insert into public.billing_events (provider_event_id, type) values (event_id, event_type)
    on conflict (provider_event_id) do nothing;
  select processed_at into done_at from public.billing_events where provider_event_id = event_id;
  return case when done_at is null then 'new' else 'done' end;
end $$;

create function public.billing_finish_event(token text, event_id text, outcome text, ws uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.billing_events set processed_at = now(), outcome = left(billing_finish_event.outcome, 40),
    workspace_id = coalesce(ws, workspace_id)
    where provider_event_id = event_id;
end $$;

-- Applies Stripe's current view of one subscription. Returns what happened, for the event log.
create function public.billing_sync(token text, ws uuid, customer text, subscription text, status text,
                                    price text, period_end timestamptz, cancel_at_end boolean, allowed_price text)
returns text language plpgsql security definer set search_path = '' as $$
declare cur public.workspace_subscriptions; mapped public.subscription_status;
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
  if allowed_price is null or price is distinct from allowed_price then return 'price_not_allowed'; end if;

  mapped := case status
    when 'active' then 'active' when 'trialing' then 'active'   -- a Stripe trial is paid-plan access
    when 'past_due' then 'past_due' when 'unpaid' then 'past_due'
    when 'incomplete' then 'incomplete'
    when 'canceled' then 'canceled' when 'incomplete_expired' then 'canceled' when 'paused' then 'canceled'
    else null end::public.subscription_status;
  if mapped is null then return 'status_unknown'; end if;

  -- A different subscription for the same business: only take it over if the one we hold has ended.
  if cur.provider_subscription_ref is not null and cur.provider_subscription_ref <> subscription then
    if mapped in ('canceled', 'incomplete') then return 'other_subscription_ignored'; end if;
    if cur.status in ('active', 'past_due') then return 'duplicate_subscription'; end if;
  end if;
  -- Checkout started but not paid must not take away pilot access.
  if mapped = 'incomplete' and cur.status = 'trialing' and cur.provider_subscription_ref is null then
    update public.workspace_subscriptions set provider_customer_ref = customer, synced_at = now() where workspace_id = ws;
    return 'incomplete_kept_trial';
  end if;

  update public.workspace_subscriptions set
    status = mapped,
    plan = 'professional',
    provider_customer_ref = customer,
    provider_subscription_ref = subscription,
    provider_status = left(billing_sync.status, 40),
    price_ref = price,
    current_period_end = period_end,
    cancel_at_period_end = coalesce(cancel_at_end, false),
    grace_until = case when mapped = 'past_due' then coalesce(cur.grace_until, now() + interval '7 days') end,
    synced_at = now(),
    updated_at = now()
  where workspace_id = ws;
  return 'synced_' || mapped::text;
end $$;

-- Which business a customer belongs to, for events that carry only a customer id.
create function public.billing_workspace_for_customer(token text, customer text)
returns uuid language sql stable security definer set search_path = '' as $$
  select workspace_id from public.workspace_subscriptions
  where app.job_token_ok(token) and provider_customer_ref = customer
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.billing_begin_event(text, text, text)', 'public.billing_finish_event(text, text, text, uuid)',
    'public.billing_sync(text, uuid, text, text, text, text, timestamptz, boolean, text)',
    'public.billing_workspace_for_customer(text, text)'] loop
    execute format('revoke all on function %s from public', f);
    -- Called by the server with the public key; the job token is the proof.
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;

-- Checkout is built now, so its emergency-stop switch starts on. It can still be turned off.
update public.app_controls set checkout = true, updated_at = now();

create function public.checkout_on()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.control_on('checkout')
$$;
revoke all on function public.checkout_on() from public;
grant execute on function public.checkout_on() to authenticated;
