-- One-click unsubscribe from the optional emails (Nayeeb, 23 Dec): Outlook, Gmail and others show their own
-- "Unsubscribe" button, and the email itself carries a link that works without signing in.
--   * it flips the same personal switch as Settings: 'updates' (messages, check-in replies, noticeboard) or 'reminders'
--   * sign-in codes, invitations and plan emails are not optional and carry no such link
--   * the app signs the link; the database only accepts the request with the email job's token
-- Run it after the matching app version is live. Until then emails go out as before, without the link.

create function public.job_stop_emails(token text, person uuid, what text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  if what is null or what not in ('updates', 'reminders') then raise exception 'invalid' using errcode = '22023'; end if;
  -- The account may have been deleted since the email went out.
  if not exists (select 1 from auth.users u where u.id = person) then return; end if;
  if what = 'updates' then
    insert into public.email_preferences (user_id, updates, updated_at) values (person, false, now())
      on conflict (user_id) do update set updates = false, updated_at = now();
    update public.email_outbox set status = 'cancelled', updated_at = now()
      where user_id = person and status in ('queued', 'failed') and subject_id is not null and kind <> 'plan_changed';
  else
    -- Mail apps may repeat the request: only a real change goes in the consent history.
    if coalesce((select p.reminders from public.email_preferences p where p.user_id = person), true) then
      insert into public.consent_events (workspace_id, client_id, purpose, notice_version, granted)
        select cp.workspace_id, cp.id, 'reminders', 'email-unsubscribe', false
        from public.client_profiles cp
        join public.memberships m on m.id = cp.membership_id
        where m.user_id = person and m.status = 'active' and cp.archived_at is null;
    end if;
    insert into public.email_preferences (user_id, reminders, updated_at) values (person, false, now())
      on conflict (user_id) do update set reminders = false, updated_at = now();
    update public.email_outbox set status = 'cancelled', updated_at = now()
      where user_id = person and status in ('queued', 'failed') and subject_id is null;
  end if;
end $$;
revoke all on function public.job_stop_emails(text, uuid, text) from public;
grant execute on function public.job_stop_emails(text, uuid, text) to anon, authenticated;

-- As before, and also says who the email is for, so the app can sign their unsubscribe link.
drop function public.job_claim_emails(text, integer);
create function public.job_claim_emails(token text, max_rows integer default 50)
returns table (outbox_id uuid, email text, kind text, attempts smallint, workspace_id uuid, to_coach boolean, business text, plan jsonb, person uuid)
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
    outbox_id := o.id; kind := o.kind; attempts := o.attempts + 1; workspace_id := o.workspace_id; person := o.user_id;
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
