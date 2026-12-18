-- CoachMetric privacy controls (P07), built for the state where the privacy review (P06) is not signed off:
--   * Data export: a client can download everything held about them in a workspace; the owner can
--     export one client's record. JSON, assembled in the database so both get exactly the same content.
--   * Rights requests: a client asks from inside the app (so the requester is the signed-in person);
--     the owner works the queue. A request is not the action: an erasure request is only "completed" by
--     the erase function itself, and an access request only after an export was produced.
--   * Erasure: owner-only, client must be archived first and the owner retypes the client's name.
--     Every erased client is written to a deletion ledger (ids only, no personal data) so a restore
--     from backup can be reconciled and erased people stay erased.
--   * Retention: a daily job that reports what is due (dry run). It deletes nothing unless the founder
--     switches app_controls.retention_delete on, after the retention periods are approved.
--   * Optional purposes that are not built (photos, free text, analytics) have no tables or routes, so
--     they are off by construction. Proposed periods below are placeholders for counsel to confirm.
-- Additive only.

-- ---------- switches ----------
alter table public.app_controls add column retention_delete boolean not null default false;

-- Proposed retention periods (pilot placeholders, see docs/privacy-controls.md).
create function app.retention_days(rule text)
returns integer language sql immutable as $$
  select case rule
    when 'archived_client' then 365   -- client record kept 12 months after the coach archives them
    when 'closed_invitation' then 90  -- expired, revoked or used invitations (they hold an email address)
    when 'finished_email' then 90     -- sent, dead or cancelled reminder rows
  end
$$;
revoke all on function app.retention_days(text) from public, anon, authenticated;

-- ---------- deletion ledger ----------
create table public.deletion_ledger (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  client_id uuid not null,
  membership_id uuid,
  reason text not null check (reason in ('rights_request', 'owner_erasure', 'retention')),
  erased_at timestamptz not null default now(),
  unique (client_id)
);
alter table public.deletion_ledger enable row level security;
revoke all on public.deletion_ledger from anon, authenticated;

-- ---------- rights requests ----------
create table public.rights_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id),
  client_id uuid,            -- set to null when the client is erased; the row stays as evidence
  requested_by uuid,         -- auth user; null after erasure
  kind text not null check (kind in ('access', 'erasure', 'rectification', 'restriction', 'objection')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'completed', 'refused', 'withdrawn')),
  outcome text check (outcome in ('exported', 'erased', 'corrected', 'restricted', 'not_applicable')),
  received_at timestamptz not null default now(),
  due_at timestamptz not null default (now() + interval '1 month'),
  closed_at timestamptz,
  check ((status in ('completed', 'refused', 'withdrawn')) = (closed_at is not null))
);
create unique index rights_requests_one_open on public.rights_requests (client_id, kind) where status in ('open', 'in_progress');
create index rights_requests_queue on public.rights_requests (workspace_id, status, due_at);
alter table public.rights_requests enable row level security;
revoke all on public.rights_requests from anon, authenticated;
grant select on public.rights_requests to authenticated;
create policy owner_or_requester_read on public.rights_requests for select to authenticated
  using (requested_by = (select auth.uid()) or (select app.is_owner(workspace_id)));

-- ---------- export ----------
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'format', 'coachmetric-export-1',
    'generated_at', now(),
    'workspace', (select jsonb_build_object('name', w.name, 'time_zone', w.time_zone, 'units', w.units)
                  from public.workspaces w where w.id = cp.workspace_id),
    'profile', jsonb_build_object('display_name', cp.display_name, 'goal', cp.goal,
                 'adult_declared_at', cp.adult_declared_at, 'joined_at', cp.created_at, 'archived_at', cp.archived_at),
    'choices', coalesce((select jsonb_agg(jsonb_build_object('purpose', c.purpose, 'granted', c.granted,
                 'notice_version', c.notice_version, 'recorded_at', c.recorded_at) order by c.recorded_at)
                 from public.consent_events c where c.client_id = cp.id), '[]'),
    'tracked_metrics', coalesce((select jsonb_agg(jsonb_build_object('metric', s.metric_key, 'enabled', s.enabled) order by s.metric_key)
                 from public.client_metric_settings s where s.client_id = cp.id), '[]'),
    'measurements', coalesce((select jsonb_agg(jsonb_build_object('metric', o.metric_key, 'date', o.local_date, 'value', o.value)
                 order by o.local_date, o.metric_key) from public.metric_observations o where o.client_id = cp.id), '[]'),
    'targets', coalesce((select jsonb_agg(jsonb_build_object('metric', t.metric_key, 'target', t.target,
                 'starts_on', t.starts_on, 'ends_on', t.ends_on) order by t.starts_on)
                 from public.client_targets t where t.client_id = cp.id), '[]'),
    'checkins', coalesce((select jsonb_agg(jsonb_build_object(
                   'week_start', k.week_start, 'submitted_at', k.submitted_at,
                   'answers', (select coalesce(jsonb_object_agg(a.question_key, a.option_key), '{}')
                               from public.checkin_answers a where a.checkin_id = k.id),
                   'feedback', (select coalesce(jsonb_agg(i.body_snapshot order by i.position), '[]')
                                from public.checkin_review_items i where i.checkin_id = k.id),
                   'feedback_acknowledged_at', (select r.acknowledged_at from public.checkin_reviews r where r.checkin_id = k.id))
                 order by k.week_start) from public.weekly_checkins k where k.client_id = cp.id), '[]'),
    'programmes', coalesce((select jsonb_agg(jsonb_build_object('programme', p.name, 'version', v.version,
                 'starts_on', pa.starts_on, 'ends_on', pa.ends_on) order by pa.starts_on)
                 from public.programme_assignments pa
                 join public.programme_versions v on v.id = pa.version_id
                 join public.programmes p on p.id = v.programme_id
                 where pa.client_id = cp.id), '[]'),
    'workouts', coalesce((select jsonb_agg(jsonb_build_object('date', wl.local_date, 'session', ps.name,
                   'completed_at', wl.completed_at,
                   'sets', (select coalesce(jsonb_agg(jsonb_build_object('exercise', e.name, 'set', sl.set_number,
                              'kg', sl.kg, 'reps', sl.reps) order by e.name, sl.set_number), '[]')
                            from public.set_logs sl join public.exercises e on e.id = sl.exercise_id
                            where sl.workout_id = wl.id))
                 order by wl.local_date) from public.workout_logs wl
                 join public.programme_sessions ps on ps.id = wl.session_id
                 where wl.client_id = cp.id), '[]'),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('kind', rr.kind, 'status', rr.status,
                 'received_at', rr.received_at, 'closed_at', rr.closed_at) order by rr.received_at)
                 from public.rights_requests rr where rr.client_id = cp.id), '[]')
  )
  from public.client_profiles cp where cp.id = client
$$;
revoke all on function app.client_export(uuid) from public, anon, authenticated;

-- The signed-in client's own data in one workspace (archived clients included).
create function public.export_my_data(ws uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c uuid := app.my_client(ws);
begin
  if c is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.write_audit(ws, 'export_self', 'client_profiles', c::text);
  return app.client_export(c);
end $$;
revoke all on function public.export_my_data(uuid) from public;
grant execute on function public.export_my_data(uuid) to authenticated;

-- The owner exports one client's record. The audit entry is the evidence an access request needs.
create function public.export_client_data(client uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  select workspace_id into ws from public.client_profiles where id = client;
  if ws is null or not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.write_audit(ws, 'export_owner', 'client_profiles', client::text);
  return app.client_export(client);
end $$;
revoke all on function public.export_client_data(uuid) from public;
grant execute on function public.export_client_data(uuid) to authenticated;

-- ---------- requests ----------
create function public.submit_rights_request(ws uuid, kind text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c uuid := app.my_client(ws); rid uuid;
begin
  if c is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if kind is null or kind not in ('access', 'erasure', 'rectification', 'restriction', 'objection') then
    raise exception 'request_kind_invalid' using errcode = 'P0001';
  end if;
  select id into rid from public.rights_requests r
    where r.client_id = c and r.kind = submit_rights_request.kind and r.status in ('open', 'in_progress');
  if rid is not null then return rid; end if; -- asking twice is not an error
  insert into public.rights_requests (workspace_id, client_id, requested_by, kind)
    values (ws, c, auth.uid(), submit_rights_request.kind) returning id into rid;
  perform app.write_audit(ws, 'rights_request', 'rights_requests', rid::text);
  return rid;
end $$;
revoke all on function public.submit_rights_request(uuid, text) from public;
grant execute on function public.submit_rights_request(uuid, text) to authenticated;

create function public.withdraw_rights_request(request uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.rights_requests set status = 'withdrawn', closed_at = now()
    where id = request and requested_by = auth.uid() and status in ('open', 'in_progress');
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
end $$;
revoke all on function public.withdraw_rights_request(uuid) from public;
grant execute on function public.withdraw_rights_request(uuid) to authenticated;

-- Owner moves a request along. 'completed' needs evidence for the kinds the app can check:
-- an access request needs an owner export after it was received; an erasure is completed only by erase_client.
create function public.update_rights_request(request uuid, new_status text, new_outcome text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.rights_requests;
begin
  select * into r from public.rights_requests where id = request for update;
  if r.id is null or not app.is_owner(r.workspace_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status not in ('open', 'in_progress') then raise exception 'request_closed' using errcode = 'P0001'; end if;
  if new_status not in ('in_progress', 'completed', 'refused') then raise exception 'request_status_invalid' using errcode = 'P0001'; end if;
  if new_status = 'completed' then
    if r.kind = 'erasure' then raise exception 'erase_needed' using errcode = 'P0001'; end if;
    if r.kind = 'access' and not exists (select 1 from public.audit_log a
        where a.workspace_id = r.workspace_id and a.action = 'export_owner' and a.entity_id = r.client_id::text and a.at >= r.received_at) then
      raise exception 'export_needed' using errcode = 'P0001';
    end if;
    if new_outcome is null or new_outcome not in ('exported', 'corrected', 'restricted', 'not_applicable') then
      raise exception 'request_status_invalid' using errcode = 'P0001';
    end if;
  end if;
  update public.rights_requests
    set status = new_status,
        outcome = case when new_status = 'completed' then new_outcome when new_status = 'refused' then 'not_applicable' end,
        closed_at = case when new_status in ('completed', 'refused') then now() end
    where id = request;
  perform app.write_audit(r.workspace_id, 'rights_' || new_status, 'rights_requests', request::text);
end $$;
revoke all on function public.update_rights_request(uuid, text, text) from public;
grant execute on function public.update_rights_request(uuid, text, text) to authenticated;

-- ---------- erasure ----------
-- Removes everything tied to one client profile. Internal: callers check permission first.
create function app.erase_client(client uuid, why text)
returns void language plpgsql security definer set search_path = '' as $$
declare cp public.client_profiles; uid uuid;
begin
  select * into cp from public.client_profiles where id = client for update;
  if cp.id is null then return; end if;
  select user_id into uid from public.memberships where id = cp.membership_id;

  delete from public.set_logs where workout_id in (select id from public.workout_logs where client_id = client);
  delete from public.workout_logs where client_id = client;
  delete from public.programme_assignments where client_id = client;
  delete from public.checkin_review_items where checkin_id in (select id from public.weekly_checkins where client_id = client);
  delete from public.checkin_reviews where checkin_id in (select id from public.weekly_checkins where client_id = client);
  delete from public.checkin_answers where checkin_id in (select id from public.weekly_checkins where client_id = client);
  delete from public.weekly_checkins where client_id = client;
  delete from public.metric_observations where client_id = client;
  delete from public.client_targets where client_id = client;
  delete from public.client_metric_settings where client_id = client;
  delete from public.consent_events where client_id = client;
  delete from public.notifications where recipient_id = cp.membership_id;
  update public.rights_requests set client_id = null, requested_by = null where client_id = client;
  delete from public.client_profiles where id = client;
  if uid is not null then
    delete from public.invitations where workspace_id = cp.workspace_id and consumed_by = uid;
    delete from public.email_outbox where user_id = uid and workspace_id = cp.workspace_id;
  end if;
  update public.memberships set status = 'removed', removed_at = coalesce(removed_at, now()), version = version + 1
    where id = cp.membership_id;
  insert into public.deletion_ledger (workspace_id, client_id, membership_id, reason)
    values (cp.workspace_id, client, cp.membership_id, why)
    on conflict (client_id) do nothing;
end $$;
revoke all on function app.erase_client(uuid, text) from public, anon, authenticated;

-- Owner-only. The client must already be archived and the owner must retype their name exactly.
create function public.erase_client(client uuid, confirm_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare cp public.client_profiles; req uuid;
begin
  select * into cp from public.client_profiles where id = client;
  if cp.id is null or not app.is_owner(cp.workspace_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if cp.archived_at is null then raise exception 'archive_first' using errcode = 'P0001'; end if;
  if confirm_name is distinct from cp.display_name then raise exception 'confirm_mismatch' using errcode = 'P0001'; end if;
  select id into req from public.rights_requests
    where client_id = client and kind = 'erasure' and status in ('open', 'in_progress');
  update public.rights_requests set status = 'completed', outcome = 'erased', closed_at = now() where id = req;
  perform app.erase_client(client, case when req is null then 'owner_erasure' else 'rights_request' end);
  perform app.write_audit(cp.workspace_id, 'erase', 'client_profiles', client::text);
end $$;
revoke all on function public.erase_client(uuid, text) from public;
grant execute on function public.erase_client(uuid, text) to authenticated;

-- ---------- retention job ----------
-- Reports (dry run) or applies the retention rules. Applying needs app_controls.retention_delete.
create function public.job_retention(token text, apply boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare due_clients uuid[]; inv int; mail int; allowed boolean; c uuid;
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(array_agg(id), '{}') into due_clients from public.client_profiles
    where archived_at < now() - make_interval(days => app.retention_days('archived_client'));
  select count(*) into inv from public.invitations
    where (consumed_at is not null or revoked_at is not null or expires_at < now())
      and created_at < now() - make_interval(days => app.retention_days('closed_invitation'))
      and (consumed_by is null or not exists (select 1 from public.memberships m
             where m.user_id = invitations.consumed_by and m.workspace_id = invitations.workspace_id and m.status <> 'removed'));
  select count(*) into mail from public.email_outbox
    where status in ('accepted', 'dead', 'cancelled')
      and updated_at < now() - make_interval(days => app.retention_days('finished_email'));
  allowed := app.control_on('retention_delete');
  if not apply or not allowed then
    return jsonb_build_object('mode', case when apply then 'paused' else 'dry_run' end,
      'archived_clients', cardinality(due_clients), 'closed_invitations', inv, 'finished_emails', mail);
  end if;
  foreach c in array due_clients loop perform app.erase_client(c, 'retention'); end loop;
  delete from public.invitations
    where (consumed_at is not null or revoked_at is not null or expires_at < now())
      and created_at < now() - make_interval(days => app.retention_days('closed_invitation'))
      and (consumed_by is null or not exists (select 1 from public.memberships m
             where m.user_id = invitations.consumed_by and m.workspace_id = invitations.workspace_id and m.status <> 'removed'));
  delete from public.email_outbox
    where status in ('accepted', 'dead', 'cancelled')
      and updated_at < now() - make_interval(days => app.retention_days('finished_email'));
  return jsonb_build_object('mode', 'applied',
    'archived_clients', cardinality(due_clients), 'closed_invitations', inv, 'finished_emails', mail);
end $$;
revoke all on function public.job_retention(text, boolean) from public;
grant execute on function public.job_retention(text, boolean) to anon, authenticated;

-- After restoring a backup: erase again every client in the ledger that came back. Returns how many.
-- The ledger itself must be taken from the newest copy (it is tiny; see the runbook).
create function public.job_reapply_erasures(token text)
returns integer language plpgsql security definer set search_path = '' as $$
declare n int := 0; l record;
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  for l in select d.client_id, d.reason from public.deletion_ledger d
           where exists (select 1 from public.client_profiles cp where cp.id = d.client_id) loop
    perform app.erase_client(l.client_id, l.reason);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.job_reapply_erasures(text) from public;
grant execute on function public.job_reapply_erasures(text) to anon, authenticated;
