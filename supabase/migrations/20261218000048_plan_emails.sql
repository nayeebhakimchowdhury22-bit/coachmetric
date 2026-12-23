-- An email to the coach when their plan changes (Nayeeb, 23 Dec): Starter, Pro or Elite, up or down, including the move
-- back to free Starter when a paid plan ends.
--   * one email per change. Stripe sends several events for one purchase; only the one that changes the plan counts
--   * a new coach's first plan, a renewal, a failed payment or a cancellation booked for later sends nothing
--   * if the plan has changed again before the email goes, only the latest change is sent
--   * it is about the coach's account, so the personal email switches don't stop it. The stop switch and a bounce do
-- Run it after the matching app version is live: the older app cannot word this email.

alter table public.email_outbox add column plan_from public.plan_code, add column plan_to public.plan_code;
alter table public.email_outbox drop constraint email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('checkin_reminder', 'coach_missed_checkins', 'daily_reminder', 'message_received', 'checkin_reviewed',
                  'board_post', 'board_guide', 'board_event', 'board_poll', 'plan_changed'));
alter table public.email_outbox add constraint email_outbox_plan_check
  check (case when kind = 'plan_changed' then plan_from is not null and plan_to is not null else plan_from is null and plan_to is null end);

create function app.email_plan_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  select m.user_id into uid from public.memberships m where m.id = app.owner_membership(new.workspace_id);
  if uid is null or not app.control_on('email') then return null; end if;
  -- Each change is its own event, so it gets its own subject.
  insert into public.email_outbox (user_id, workspace_id, kind, occurrence, subject_id, plan_from, plan_to)
    values (uid, new.workspace_id, 'plan_changed', app.local_today(new.workspace_id), gen_random_uuid(), old.plan, new.plan);
  return null;
end $$;
create trigger email_plan_change after update on public.workspace_subscriptions
  for each row when (old.plan is distinct from new.plan) execute function app.email_plan_change();
revoke all on function app.email_plan_change() from public, anon, authenticated;

-- As before, except that switching updates off leaves a plan email that is waiting.
create or replace function public.set_email_updates(on_off boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or on_off is null then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.email_preferences (user_id, updates, updated_at) values (uid, on_off, now())
    on conflict (user_id) do update set updates = excluded.updates, updated_at = now();
  if not on_off then
    update public.email_outbox set status = 'cancelled', updated_at = now()
      where user_id = uid and status in ('queued', 'failed') and subject_id is not null and kind <> 'plan_changed';
  end if;
end $$;

-- As before, plus plan changes: the plan is still the one the email names, and the reader still owns the business.
create or replace function app.still_due(o public.email_outbox)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.control_on('email')
     and case when o.kind = 'plan_changed' then not exists (select 1 from public.email_suppressions s where s.user_id = o.user_id)
              when o.subject_id is not null then app.wants_updates(o.user_id) else app.wants_email(o.user_id) end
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
    when o.kind = 'plan_changed' then
      exists (select 1 from public.workspace_subscriptions s
              join public.memberships m on m.workspace_id = s.workspace_id and m.user_id = o.user_id and m.role = 'owner' and m.status = 'active'
              where s.workspace_id = o.workspace_id and s.plan = o.plan_to)
      and not exists (select 1 from public.email_outbox n where n.workspace_id = o.workspace_id and n.kind = 'plan_changed' and n.created_at > o.created_at)
    else false end
$$;

-- As before, and also hands out the plan details for a plan email.
drop function public.job_claim_emails(text, integer);
create function public.job_claim_emails(token text, max_rows integer default 50)
returns table (outbox_id uuid, email text, kind text, attempts smallint, workspace_id uuid, to_coach boolean, business text, plan jsonb)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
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
    outbox_id := o.id; kind := o.kind; attempts := o.attempts + 1; workspace_id := o.workspace_id;
    email := (select u.email from auth.users u where u.id = o.user_id);
    to_coach := exists (select 1 from public.memberships m where m.workspace_id = o.workspace_id and m.user_id = o.user_id
                          and m.role = 'owner' and m.status = 'active');
    business := case when o.subject_id is not null and not to_coach then
      (select coalesce(nullif(btrim(w.business_name), ''), w.name) from public.workspaces w where w.id = o.workspace_id) end;
    plan := case when o.kind = 'plan_changed' then
      (select jsonb_build_object('from', f.name, 'to', t.name, 'pence', t.monthly_price_pence, 'places', t.client_places,
                                 'up', t.client_places > f.client_places,
                                 'clients', (select count(*) from public.client_profiles c where c.workspace_id = o.workspace_id and c.archived_at is null))
         from public.plans f, public.plans t where f.code = o.plan_from and t.code = o.plan_to) end;
    return next;
  end loop;
end $$;
revoke all on function public.job_claim_emails(text, integer) from public;
grant execute on function public.job_claim_emails(text, integer) to anon, authenticated;
