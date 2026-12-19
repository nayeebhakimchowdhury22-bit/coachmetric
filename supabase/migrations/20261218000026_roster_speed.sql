-- Faster reads for coaches with large rosters (and for clients with long histories).
-- Who can see what does not change. Until now most read rules asked "is this person the owner here?" or
-- "is this row the caller's own client record?" once for every row, and each question looked up the
-- caller's membership again. Now each rule asks once per query for the caller's workspaces and client
-- records, and checks rows against that short list. supabase/tests/speed.test.mjs proves the answers match
-- the old rules for owners, clients, other coaches, former clients, suspended workspaces and owners without
-- a second factor. Writes, and the checks on them, are untouched.

-- Workspaces the caller owns, with a second factor (the same test as app.is_owner).
create function app.owned_workspaces() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.workspace_id
    from public.memberships m join public.workspaces w on w.id = m.workspace_id
   where m.user_id = auth.uid() and m.status = 'active' and w.status = 'active' and m.role = 'owner'
     and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$$;

-- The caller's own client records, archived included (the same test as app.my_client).
create function app.my_client_rows() returns table (workspace_id uuid, client_id uuid)
language sql stable security definer set search_path = '' as $$
  select cp.workspace_id, cp.id
    from public.client_profiles cp
    join public.memberships m on m.id = cp.membership_id and m.workspace_id = cp.workspace_id
    join public.workspaces w on w.id = cp.workspace_id
   where m.user_id = auth.uid() and m.status = 'active' and w.status = 'active' and m.role = 'client'
$$;

-- The caller's active owner or client places (the same test as app.membership_id with those two roles).
create function app.my_places() returns table (workspace_id uuid, membership_id uuid)
language sql stable security definer set search_path = '' as $$
  select m.workspace_id, m.id
    from public.memberships m join public.workspaces w on w.id = m.workspace_id
   where m.user_id = auth.uid() and m.status = 'active' and w.status = 'active' and m.role in ('owner', 'client')
     and (m.role <> 'owner' or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2')
$$;

revoke all on function app.owned_workspaces(), app.my_client_rows(), app.my_places() from public, anon;
grant execute on function app.owned_workspaces(), app.my_client_rows(), app.my_places() to authenticated;

-- Owner, or the client the row belongs to.
do $$
declare t text;
begin
  foreach t in array array['board_rsvps', 'board_votes', 'checkin_skip_requests', 'client_actions', 'client_metric_settings',
    'client_phases', 'client_targets', 'consent_events', 'habit_assignments', 'habit_entries', 'habit_unlocks',
    'intake_submissions', 'metric_observations', 'session_rules', 'weekly_checkins', 'workout_logs'] loop
    execute format('alter policy owner_or_self_read on public.%I using (
      workspace_id in (select app.owned_workspaces())
      or (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r))', t);
  end loop;
  -- Owner only.
  foreach t in array array['board_recipients', 'import_jobs', 'import_rows', 'invitations', 'planned_clients', 'review_drafts', 'workspace_subscriptions'] loop
    execute format('alter policy owner_read on public.%I using (workspace_id in (select app.owned_workspaces()))', t);
  end loop;
  -- Programme building: the owner reads and writes (the write checks keep their own rule).
  foreach t in array array['programmes', 'programme_versions', 'programme_sessions', 'session_exercises', 'programme_assignments'] loop
    execute format('alter policy owner_all on public.%I using (workspace_id in (select app.owned_workspaces()))', t);
  end loop;
end $$;

alter policy owner_or_self_read on public.client_profiles using (
  workspace_id in (select app.owned_workspaces())
  or (workspace_id, id) in (select r.workspace_id, r.client_id from app.my_client_rows() r));

alter policy self_read on public.programme_assignments using (
  (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r));

alter policy owner_or_audience on public.board_items using (
  workspace_id in (select app.owned_workspaces())
  or (status = 'published' and app.board_open_to_me(workspace_id, id, audience)));

alter policy owner_or_assigned on public.habits using (
  workspace_id in (select app.owned_workspaces())
  or exists (select 1 from public.habit_assignments a
              where a.habit_id = habits.id
                and (a.workspace_id, a.client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r)));

alter policy owner_or_requester_read on public.rights_requests using (
  requested_by = (select auth.uid()) or workspace_id in (select app.owned_workspaces()));

alter policy self_or_owner_read on public.memberships using (
  (workspace_id, id) in (select p.workspace_id, p.membership_id from app.my_places() p)
  or workspace_id in (select app.owned_workspaces()));

alter policy recipient_read on public.notifications using (
  (workspace_id, recipient_id) in (select p.workspace_id, p.membership_id from app.my_places() p));

alter policy member_read on public.workspaces using (
  id in (select p.workspace_id from app.my_places() p));

-- Indexes for the client-by-client lookups the coach's lists make.
create index if not exists metric_observations_client_date on public.metric_observations (client_id, local_date);
create index if not exists workout_logs_client_date on public.workout_logs (client_id, local_date);
