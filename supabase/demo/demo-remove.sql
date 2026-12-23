-- Takes out everything demo-seed.sql added to the workspace: the demo clients (addresses
-- demo.client.NN@example.com) with all their records, and the programmes and habits the seed made.
-- Your own clients, programmes and habits are not touched. Safe to run more than once.
--
-- Change the workspace id on the next line if you loaded the demo into another workspace.
begin;
select set_config('demo.ws', coalesce(nullif(current_setting('demo.ws', true), ''), '6509c4a7-db94-47a9-946b-b9602de4b95f'), true),
       set_config('demo.mail', coalesce(nullif(current_setting('demo.mail', true), ''), 'demo.client'), true);

do $demo$
declare
  ws uuid := current_setting('demo.ws')::uuid;
  uids uuid[]; mids uuid[]; ids uuid[]; cks uuid[]; t0 timestamptz;
  progs uuid[]; vers uuid[]; habs uuid[];
begin
  select array_agg(u.id), min(u.created_at) into uids, t0 from auth.users u where u.email like current_setting('demo.mail') || '.%@example.com';
  if uids is null then raise notice 'No demo data found.'; return; end if;
  select array_agg(m.id) into mids from public.memberships m where m.workspace_id = ws and m.user_id = any(uids);
  select array_agg(c.id) into ids from public.client_profiles c where c.workspace_id = ws and c.membership_id = any(coalesce(mids, '{}'));
  ids := coalesce(ids, '{}'); mids := coalesce(mids, '{}');
  select array_agg(w.id) into cks from public.weekly_checkins w where w.client_id = any(ids);
  cks := coalesce(cks, '{}');

  delete from public.notifications where client_id = any(ids) or recipient_id = any(mids);
  delete from public.client_actions where client_id = any(ids);
  delete from public.checkin_review_items where checkin_id = any(cks);
  delete from public.checkin_reviews where checkin_id = any(cks);
  delete from public.review_drafts where checkin_id = any(cks);
  delete from public.checkin_answers where checkin_id = any(cks);
  delete from public.weekly_checkins where id = any(cks);
  delete from public.checkin_skip_requests where client_id = any(ids);
  delete from public.intake_answers where submission_id in (select id from public.intake_submissions where client_id = any(ids));
  delete from public.intake_submissions where client_id = any(ids);
  delete from public.habit_entries where client_id = any(ids);
  delete from public.habit_pauses where assignment_id in (select id from public.habit_assignments where client_id = any(ids));
  delete from public.habit_unlocks where client_id = any(ids);
  delete from public.habit_assignments where client_id = any(ids);
  delete from public.set_logs where workout_id in (select id from public.workout_logs where client_id = any(ids));
  delete from public.workout_logs where client_id = any(ids);
  delete from public.session_moves where rule_id in (select id from public.session_rules where client_id = any(ids));
  delete from public.session_rules where client_id = any(ids);
  delete from public.programme_assignments where client_id = any(ids);
  delete from public.metric_observations where client_id = any(ids);
  delete from public.client_targets where client_id = any(ids);
  delete from public.client_metric_settings where client_id = any(ids);
  delete from public.client_phases where client_id = any(ids);
  delete from public.consent_events where client_id = any(ids);
  delete from public.client_profiles where id = any(ids);
  delete from public.email_outbox where user_id = any(uids);
  delete from public.email_preferences where user_id = any(uids);
  -- The demo noticeboard (demo-board.sql), if it was loaded: same titles, made with the demo clients.
  if to_regclass('public.board_items') is not null then
    execute $q$delete from public.board_items where workspace_id = $1 and created_at = $2 and title = any($3)$q$
      using ws, t0, array['Start here: how your coaching works', 'How to log a workout (2 minute video)', 'Saturday park session',
        'Live Q&A: eating well over the holidays', 'Winter 5k', 'Which evening suits a group strength class?',
        'Christmas and New Year check-in times', 'Strength block: test week is next week', 'January step challenge',
        'Studio closed for maintenance on Monday'];
  end if;

  delete from public.email_suppressions where user_id = any(uids);
  delete from public.profiles where user_id = any(uids);
  delete from public.memberships where id = any(mids);
  delete from auth.users where id = any(uids);

  -- The programmes and habits the seed made: same names, made in the same run, and no longer used by anyone.
  select array_agg(p.id) into progs from public.programmes p
    where p.workspace_id = ws and p.created_at = t0
      and p.name in ('Upper lower · 4 days', 'Full body · 3 days', 'Strength block · 12 weeks', 'Home and gym · 2 days', 'Glute focus · 3 days')
      and not exists (select 1 from public.programme_assignments a join public.programme_versions v on v.id = a.version_id where v.programme_id = p.id)
      and not exists (select 1 from public.workout_logs l join public.programme_versions v on v.id = l.version_id where v.programme_id = p.id);
  if progs is not null then
    select array_agg(v.id) into vers from public.programme_versions v where v.programme_id = any(progs);
    -- Published plans are frozen against edits, so this step alone skips triggers; every row it removes is listed here.
    set local session_replication_role = replica;
    delete from public.session_exercises where session_id in (select id from public.programme_sessions where version_id = any(vers));
    delete from public.programme_sessions where version_id = any(vers);
    delete from public.programme_versions where id = any(vers);
    delete from public.programmes where id = any(progs);
    set local session_replication_role = origin;
  end if;
  select array_agg(h.id) into habs from public.habits h
    where h.workspace_id = ws and h.created_at = t0
      and h.name in ('Protein with every meal', 'Walk after dinner', 'Water', 'Daily steps', 'Mobility routine')
      and not exists (select 1 from public.habit_assignments a where a.habit_id = h.id);
  delete from public.habits where id = any(coalesce(habs, '{}'));

  raise notice 'Demo data removed: % clients, % programmes, % habits.', cardinality(ids), coalesce(cardinality(progs), 0), coalesce(cardinality(habs), 0);
end $demo$;

commit;
