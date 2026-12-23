-- LOCAL ONLY (run by scripts/marketing/seed.sh). Turns the demo roster into the one story the marketing
-- screenshots tell: coach Jordan Hale of Hale Performance, and client Uma Patel. Everyone is invented.
\set ON_ERROR_STOP on
begin;
set local session_replication_role = replica;
select set_config('story.ws', :'ws', true);
update public.workspaces set name = 'Hale Performance', business_name = 'Hale Performance', message_hours = 'Mon to Fri, 8am to 6pm', reply_hours = 24 where id = :'ws';
update public.profiles set display_name = 'Jordan Hale'
 where user_id = (select user_id from public.memberships where workspace_id = :'ws' and role = 'owner');
insert into public.ai_settings (workspace_id, enabled) values (:'ws', true) on conflict (workspace_id) do update set enabled = true;
-- The two people the browser tests use step out of the picture.
update public.client_profiles set archived_at = now() - interval '60 days' where workspace_id = :'ws' and display_name in ('Avery Example', 'Blake Example');

delete from public.notifications where client_id in (select id from public.client_profiles where workspace_id = :'ws' and display_name in ('Avery Example', 'Blake Example'));

do $$
declare
  ws uuid := current_setting('story.ws')::uuid; today date := app.local_today(ws); uma uuid; ck uuid; r record; d int := extract(isodow from today);
begin
  select id into strict uma from public.client_profiles where workspace_id = ws and display_name = 'Uma Patel';
  -- Today is always a training day for Uma: her weekly plan is re-dated from today, her history stays as it was.
  for r in select sr.*, s.name from public.session_rules sr join public.programme_sessions s on s.id = sr.session_id where sr.client_id = uma and sr.valid_to is null loop
    update public.session_rules set valid_to = greatest(today - 1, valid_from) where id = r.id;
    insert into public.session_rules (workspace_id, client_id, assignment_id, session_id, weekday, local_time, time_zone, valid_from, created_by)
      values (ws, uma, r.assignment_id, r.session_id, (d - 1 + case r.name when 'Upper B' then 0 when 'Lower B' then 2 when 'Upper A' then 4 else 5 end) % 7 + 1,
              r.local_time, r.time_zone, today, r.created_by);
  end loop;
  -- This morning's entries: sleep and weight are in, steps are part-way, energy is still to come.
  delete from public.metric_observations where client_id = uma and local_date = today;
  insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value)
    values (ws, uma, 'weight', today, 62.3), (ws, uma, 'sleep_hours', today, 7.5), (ws, uma, 'steps', today, 3480);
  -- Her latest check-in is taken back, so the capture can fill the form in and send it through the app itself.
  select id into ck from public.weekly_checkins where client_id = uma order by week_start desc limit 1;
  delete from public.notifications where subject_id = ck;
  delete from public.checkin_answers where checkin_id = ck;
  delete from public.review_drafts where checkin_id = ck;
  delete from public.weekly_checkins where id = ck;
  update public.messages set body = 'Leg press was taken all evening. OK to do split squats instead?'
   where client_id = uma and body like 'Shoulder feels%';
end $$;
commit;
