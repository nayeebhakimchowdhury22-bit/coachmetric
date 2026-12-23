-- CoachMetric demo noticeboard, for the demo workspace. Synthetic text and answers only.
-- Run AFTER demo-seed.sql and after paste file 18 (the noticeboard). It adds nine board items:
-- a pinned welcome guide, a guide with a video link, three events (one finished, one online),
-- a poll, two updates (one for the Strength block clients only), a draft and an archived update,
-- with answers and votes from the demo clients. Links point at example.com, which goes nowhere.
-- Run once; running it again stops with a message. demo-remove.sql takes these out with the rest.
--
-- Change the workspace id on the next line if you load it into another workspace.
begin;
select set_config('demo.ws', coalesce(nullif(current_setting('demo.ws', true), ''), '6509c4a7-db94-47a9-946b-b9602de4b95f'), true),
       set_config('demo.mail', coalesce(nullif(current_setting('demo.mail', true), ''), 'demo.client'), true);

do $demo$
declare
  ws uuid := current_setting('demo.ws')::uuid;
  tz text; today date; t0 timestamptz; owner uuid;
  people uuid[]; strength uuid[];
  sat date; thu date; past date;
  g1 uuid; g2 uuid; e1 uuid; e2 uuid; e3 uuid; p1 uuid; u1 uuid; u2 uuid;
  opts uuid[]; c uuid; i integer := 0;
  ans_at timestamptz;
begin
  if to_regclass('public.board_items') is null then raise exception 'Run paste file 18 (the noticeboard) first.'; end if;
  select min(u.created_at) into t0 from auth.users u where u.email like current_setting('demo.mail') || '.%@example.com';
  if t0 is null then raise exception 'Load demo-seed.sql first.'; end if;
  if exists (select 1 from public.board_items b where b.workspace_id = ws and b.title = 'Start here: how your coaching works' and b.created_at = t0) then
    raise exception 'The demo noticeboard is already loaded. Run demo-remove.sql first to load it again.';
  end if;
  select w.time_zone into tz from public.workspaces w where w.id = ws;
  today := (now() at time zone tz)::date;
  select m.id into owner from public.memberships m where m.workspace_id = ws and m.role = 'owner' and m.status = 'active' limit 1;
  select array_agg(cp.id order by u.email) into people
    from public.client_profiles cp join public.memberships m on m.id = cp.membership_id join auth.users u on u.id = m.user_id
   where cp.workspace_id = ws and cp.archived_at is null and u.email like current_setting('demo.mail') || '.%@example.com';
  select array_agg(distinct a.client_id) into strength
    from public.programme_assignments a join public.programme_versions v on v.id = a.version_id join public.programmes p on p.id = v.programme_id
   where a.client_id = any(people) and p.name = 'Strength block · 12 weeks' and (a.ends_on is null or a.ends_on >= today);
  if strength is null then strength := people[1:3]; end if;

  sat := today + ((6 - extract(isodow from today)::integer + 7) % 7); if sat - today < 3 then sat := sat + 7; end if;
  thu := today + ((4 - extract(isodow from today)::integer + 7) % 7); if thu - today < 2 then thu := thu + 7; end if;
  past := today - 7 - (extract(isodow from today)::integer + 1) % 7; -- a Saturday

  -- created_at = the demo users' own creation time, so demo-remove.sql can find exactly these rows.
  insert into public.board_items (workspace_id, kind, title, body, link_url, audience, status, pinned, published_at, created_by, created_at, updated_at)
  values (ws, 'guide', 'Start here: how your coaching works',
    E'Welcome! Here is how the week works.\n\n1. Train: your sessions are under Train. Log each set as you go, or straight after.\n2. Log the basics: weight, steps and sleep take ten seconds on Today.\n3. Check in on your check-in day: answer the weekly questions so I can see how the week felt.\n4. Read your feedback: I reply within two days with what to keep, what to change and one or two actions.\n\nStuck on anything? Ask in your next check-in.',
    null, 'everyone', 'published', true, now() - interval '40 days', owner, t0, now() - interval '40 days')
  returning id into g1;

  insert into public.board_items (workspace_id, kind, title, body, link_url, audience, status, published_at, created_by, created_at, updated_at)
  values (ws, 'guide', 'How to log a workout (2 minute video)',
    E'Open Train and tap today''s session.\nEnter the weight and reps for each set. Warm-up sets can be marked as warm-ups.\nIf an exercise is busy, swap it for one of the listed alternatives.\nTap Finish when you are done.',
    'https://www.example.com/videos/logging-a-workout', 'everyone', 'published', now() - interval '33 days', owner, t0, now() - interval '33 days')
  returning id into g2;

  insert into public.board_items (workspace_id, kind, title, body, starts_at, ends_at, time_zone, place, audience, status, published_at, created_by, created_at, updated_at)
  values (ws, 'event', 'Saturday park session', E'A relaxed group session for all levels: circuits, carries and a few sprints.\nBring water and a mat.',
    (sat + time '09:00') at time zone tz, (sat + time '10:00') at time zone tz, tz, 'Victoria Park, main gate', 'everyone', 'published',
    now() - interval '3 days', owner, t0, now() - interval '3 days')
  returning id into e1;

  insert into public.board_items (workspace_id, kind, title, body, link_url, starts_at, ends_at, time_zone, audience, status, published_at, created_by, created_at, updated_at)
  values (ws, 'event', 'Live Q&A: eating well over the holidays', E'Thirty minutes on enjoying the holidays without losing the routine. Bring your questions.',
    'https://meet.example.com/coachmetric-qa', (thu + time '19:30') at time zone tz, (thu + time '20:00') at time zone tz, tz, 'everyone', 'published',
    now() - interval '2 days', owner, t0, now() - interval '2 days')
  returning id into e2;

  insert into public.board_items (workspace_id, kind, title, body, starts_at, ends_at, time_zone, place, audience, status, published_at, created_by, created_at, updated_at)
  values (ws, 'event', 'Winter 5k', E'Run, jog or walk it. Hot drinks after.', (past + time '10:00') at time zone tz, (past + time '11:30') at time zone tz, tz,
    'Riverside path, by the boathouse', 'everyone', 'published', now() - interval '20 days', owner, t0, now() - interval '20 days')
  returning id into e3;

  insert into public.board_items (workspace_id, kind, title, body, audience, status, published_at, created_by, created_at, updated_at)
  values (ws, 'poll', 'Which evening suits a group strength class?', E'I am planning a small-group class in the new year. Pick the evening you could make most weeks.',
    'everyone', 'published', now() - interval '5 days', owner, t0, now() - interval '5 days')
  returning id into p1;
  insert into public.board_poll_options (item_id, position, label) values (p1, 1, 'Tuesday 18:30'), (p1, 2, 'Wednesday 18:30'), (p1, 3, 'Thursday 18:30'), (p1, 4, 'None of these');
  select array_agg(o.id order by o.position) into opts from public.board_poll_options o where o.item_id = p1;

  insert into public.board_items (workspace_id, kind, title, body, audience, status, published_at, created_by, created_at, updated_at)
  values (ws, 'post', 'Christmas and New Year check-in times',
    E'Check-ins stay on your usual day over the holidays.\nFeedback for the weeks of Christmas and New Year may take a day longer than usual.\nIf you are away, ask to skip the week from the Check-in page and I will approve it.',
    'everyone', 'published', now() - interval '1 day', owner, t0, now() - interval '1 day')
  returning id into u1;

  insert into public.board_items (workspace_id, kind, title, body, audience, status, published_at, created_by, created_at, updated_at)
  values (ws, 'post', 'Strength block: test week is next week',
    E'Next week we test your top sets. Sleep well, eat enough, and keep the warm-ups as written.\nLog every set, even the misses: they tell me as much as the makes.',
    'selected', 'published', now() - interval '4 days', owner, t0, now() - interval '4 days')
  returning id into u2;
  insert into public.board_recipients (item_id, workspace_id, client_id) select u2, ws, s from unnest(strength) s;

  insert into public.board_items (workspace_id, kind, title, body, audience, status, created_by, created_at, updated_at)
  values (ws, 'post', 'January step challenge', E'Four weeks, a step goal that suits you, and a small prize for the most consistent week.', 'everyone', 'draft', owner, t0, now() - interval '6 hours');

  insert into public.board_items (workspace_id, kind, title, body, audience, status, published_at, created_by, created_at, updated_at)
  values (ws, 'post', 'Studio closed for maintenance on Monday', E'The studio is shut all day Monday. Home sessions are in your programme as usual.',
    'everyone', 'archived', now() - interval '45 days', owner, t0, now() - interval '38 days');

  -- Answers and votes from the demo clients.
  foreach c in array people loop
    i := i + 1;
    ans_at := now() - make_interval(hours => 2 + (i * 7) % 60);
    if i % 5 <> 0 then
      insert into public.board_votes (item_id, workspace_id, client_id, option_id, updated_at)
      values (p1, ws, c, opts[case when i % 7 in (1, 4) then 1 when i % 7 in (2, 5, 6) then 3 when i % 11 = 0 then 4 else 2 end], ans_at);
    end if;
    if i % 3 <> 0 then
      insert into public.board_rsvps (item_id, workspace_id, client_id, response, updated_at) values (e1, ws, c, case when i % 4 = 0 then 'not_going' else 'going' end, ans_at);
    end if;
    if i % 4 = 1 then
      insert into public.board_rsvps (item_id, workspace_id, client_id, response, updated_at) values (e2, ws, c, 'going', ans_at);
    end if;
    if i % 2 = 0 then
      insert into public.board_rsvps (item_id, workspace_id, client_id, response, updated_at)
      values (e3, ws, c, case when i % 6 = 0 then 'not_going' else 'going' end, now() - interval '14 days');
    end if;
  end loop;

  -- Clients who are real accounts count as already told, so editing a demo item later doesn't email them.
  insert into public.notifications (workspace_id, recipient_id, kind, event_key, client_id, subject_id, created_at, read_at)
    select ws, cp.membership_id, 'board_posted', 'board:' || b.id, cp.id, b.id, b.published_at, b.published_at + interval '1 minute'
      from public.board_items b join public.client_profiles cp on cp.workspace_id = ws and cp.archived_at is null and not cp.id = any(people)
     where b.workspace_id = ws and b.created_at = t0 and b.status = 'published' and b.audience = 'everyone'
    on conflict do nothing;

  raise notice 'Demo noticeboard loaded: 9 items, % clients answering.', cardinality(people);
end $demo$;

commit;
