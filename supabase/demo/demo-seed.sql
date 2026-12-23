-- CoachMetric demo data for one coach workspace. Synthetic people and values only, for walking
-- prospective coaches through the portal. Nothing here is a real person.
--
-- * 26 invented clients (2 archived; 24 active leaves places free on a 30-place plan) with up to four
--   months of history: weigh-ins, steps, sleep, energy and hunger, programmes with logged workouts
--   and sets, weekly check-ins with answers, sent feedback and actions, two reply drafts, habits,
--   starting answers and a training calendar.
-- * Last week's check-ins are left in a realistic state: six waiting (three overdue), two drafts,
--   two not in yet and one request to skip.
-- * Every demo client has an address at example.com, a domain reserved for examples that can't
--   receive mail, and is opted out of every email, so the daily reminder job never writes to them.
--   None of them can sign in.
-- * To load it as of an earlier moment (then run demo-refresh.sql to bring it up to date), set demo.asof first.
--   It reads best as of a Saturday afternoon: demo-build.sh does that.
-- * Run once, as a whole. Running it again stops with a message. demo-remove.sql takes it all out.
--
-- Change the workspace id on the next line if you load it into another workspace.
begin;
select set_config('demo.ws', coalesce(nullif(current_setting('demo.ws', true), ''), '6509c4a7-db94-47a9-946b-b9602de4b95f'), true),
       set_config('demo.mail', coalesce(nullif(current_setting('demo.mail', true), ''), 'demo.client'), true);

-- One answer per question of a form, drifting a step at a time from the client's last answers.
create function pg_temp.answer(ws uuid, form uuid, sub uuid, kind text, prev jsonb, sessions integer, upbeat numeric)
returns jsonb language plpgsql as $$
declare q record; opts text[]; at integer; was integer; n numeric; nxt jsonb := coalesce(prev, '{}');
begin
  for q in select * from public.questionnaire_questions where questionnaire_id = form order by position loop
    select array_agg(o.key order by o.position) into opts from public.questionnaire_options o
      where o.questionnaire_id = form and o.question_key = q.key;
    was := (nxt ->> q.key)::integer;
    if q.kind = 'choice' and opts is not null then
      if q.key = 'sessions' and sessions is not null then at := sessions;
      elsif was is null then at := floor(random() * cardinality(opts) * (0.4 + upbeat * 0.6));
      elsif random() < 0.6 then at := was;
      else at := was + case when random() < 0.5 then -1 else 1 end;
      end if;
      at := greatest(0, least(cardinality(opts) - 1, at));
      nxt := nxt || jsonb_build_object(q.key, at);
      if kind = 'checkin' then
        insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_key) values (ws, sub, form, q.key, opts[at + 1]);
      else
        insert into public.intake_answers (workspace_id, submission_id, questionnaire_id, question_key, option_key) values (ws, sub, form, q.key, opts[at + 1]);
      end if;
    elsif q.kind = 'yesno' and opts is not null then
      if kind = 'checkin' then
        insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_key) values (ws, sub, form, q.key, opts[case when random() < 0.75 then 1 else 2 end]);
      else
        insert into public.intake_answers (workspace_id, submission_id, questionnaire_id, question_key, option_key) values (ws, sub, form, q.key, opts[case when random() < 0.75 then 1 else 2 end]);
      end if;
    elsif q.kind = 'multi' and opts is not null then
      if kind = 'checkin' then
        insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_keys)
          values (ws, sub, form, q.key, (select array_agg(k) from (select k from unnest(opts) k order by random() limit 1 + floor(random() * 2)::int) s));
      else
        insert into public.intake_answers (workspace_id, submission_id, questionnaire_id, question_key, option_keys)
          values (ws, sub, form, q.key, (select array_agg(k) from (select k from unnest(opts) k order by random() limit 1 + floor(random() * 3)::int) s));
      end if;
    elsif q.kind in ('scale5', 'scale10', 'number') then
      if q.kind = 'scale5' then n := coalesce(was, 2 + floor(random() * 3)) + case when random() < 0.6 then 0 when random() < 0.5 then -1 else 1 end; n := greatest(1, least(5, n));
      elsif q.kind = 'scale10' then n := coalesce(was, 5 + floor(random() * 4)) + case when random() < 0.6 then 0 when random() < 0.5 then -1 else 1 end; n := greatest(1, least(10, n));
      else n := round(q.min_value + (q.max_value - q.min_value) * (0.3 + random() * 0.35));
      end if;
      nxt := nxt || jsonb_build_object(q.key, n);
      if kind = 'checkin' then
        insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, num_value) values (ws, sub, form, q.key, n);
      else
        insert into public.intake_answers (workspace_id, submission_id, questionnaire_id, question_key, num_value) values (ws, sub, form, q.key, n);
      end if;
    end if;
  end loop;
  return nxt;
end $$;

do $demo$
declare
  ws uuid := current_setting('demo.ws')::uuid;
  owner uuid; tz text; today date; this_mon date; last_wk date; form uuid; intake uuid; notice text;
  t0 timestamptz := coalesce(nullif(current_setting('demo.asof', true), '')::timestamptz, now()); -- the moment the demo is loaded as of
  names text[] := array['Amelia Hart', 'Ben Okafor', 'Chloe Brennan', 'Daniel Ashworth', 'Ella Whitmore', 'Farah Malik', 'George Lindqvist',
    'Hannah Doyle', 'Isaac Mensah', 'Jade Collier', 'Kieran Walsh', 'Laura Novak', 'Marcus Reid', 'Nadia Rahman', 'Oliver Pryce', 'Priya Shah',
    'Ryan Fletcher', 'Sasha Kowalski', 'Tom Ellery', 'Uma Patel', 'Victor Alvarez', 'Willow Brooks', 'Yusuf Demir', 'Zara Quinn',
    'Noah Fielding', 'Olivia Sands'];
  archived int[] := array[25, 26];
  -- last week's check-in: hours since it was sent for those still waiting; drafts; not in yet; asked to skip
  waiting jsonb := '{"5": 7, "9": 20, "14": 31, "18": 54, "20": 73, "23": 97}';
  drafts int[] := array[11, 16];
  missing int[] := array[13, 22];  -- 22 has gone quiet as well
  skipper int := 21;
  late_actions int[] := array[7, 17];
  progdef jsonb := $j$[
    {"name": "Upper lower · 4 days", "days": [1, 2, 4, 5], "time": "18:00", "sessions": [
      {"name": "Upper A", "ex": [["Bench press", 3, 6, 8, 60, 150, "Pause for a second on the chest."], ["Barbell row", 3, 8, 10, 50, 120, null],
        ["Overhead press", 3, 8, 10, 35, 120, null], ["Lat pulldown", 3, 10, 12, 45, 90, null], ["Triceps pushdown", 2, 12, 15, 20, 60, null]]},
      {"name": "Lower A", "ex": [["Back squat", 3, 5, 7, 80, 180, "Same depth on every rep before you add weight."], ["Romanian deadlift", 3, 8, 10, 70, 120, null],
        ["Leg press", 3, 10, 12, 120, 120, null], ["Leg curl", 3, 10, 12, 35, 90, null], ["Calf raise", 3, 12, 15, 40, 60, null]]},
      {"name": "Upper B", "ex": [["Incline DB press", 3, 8, 10, 22, 120, null], ["Seated cable row", 3, 10, 12, 50, 90, null],
        ["DB shoulder press", 3, 8, 10, 16, 90, null], ["Pull-up", 3, 5, 8, 0, 120, "Use a band if you can't get five clean reps."], ["Lateral raise", 3, 12, 15, 8, 60, null]]},
      {"name": "Lower B", "ex": [["Deadlift", 3, 4, 6, 100, 180, null], ["Split squat", 3, 8, 10, 16, 90, null], ["Hip thrust", 3, 8, 12, 80, 120, null],
        ["Walking lunge", 2, 10, 12, 14, 90, null]]}]},
    {"name": "Full body · 3 days", "days": [1, 3, 5], "time": "07:00", "sessions": [
      {"name": "Day 1", "ex": [["Back squat", 3, 6, 8, 70, 150, null], ["Bench press", 3, 6, 8, 55, 150, null], ["Seated cable row", 3, 10, 12, 45, 90, null], ["Face pull", 2, 12, 15, 15, 60, null]]},
      {"name": "Day 2", "ex": [["Deadlift", 3, 5, 6, 90, 180, null], ["Overhead press", 3, 6, 8, 30, 120, null], ["Lat pulldown", 3, 10, 12, 40, 90, null], ["Hammer curl", 2, 10, 12, 10, 60, null]]},
      {"name": "Day 3", "ex": [["Leg press", 3, 10, 12, 110, 120, null], ["Incline DB press", 3, 8, 10, 20, 120, null], ["DB row", 3, 10, 12, 24, 90, null], ["Calf raise", 2, 12, 15, 35, 60, null]]}]},
    {"name": "Strength block · 12 weeks", "days": [1, 3, 6], "time": "18:30", "sessions": [
      {"name": "Squat day", "ex": [["Back squat", 5, 3, 5, 90, 240, "Top set first, then four back-off sets at the same weight."], ["Leg press", 3, 8, 10, 130, 120, null], ["Leg curl", 3, 10, 12, 40, 90, null]]},
      {"name": "Bench day", "ex": [["Bench press", 5, 3, 5, 70, 240, null], ["Barbell row", 4, 6, 8, 60, 150, null], ["Triceps pushdown", 3, 10, 12, 25, 60, null]]},
      {"name": "Deadlift day", "ex": [["Deadlift", 4, 3, 5, 120, 240, "Reset each rep from the floor. No bouncing."], ["Romanian deadlift", 3, 6, 8, 80, 150, null], ["Hip thrust", 3, 8, 10, 90, 120, null]]}]},
    {"name": "Home and gym · 2 days", "days": [2, 6], "time": "07:30", "sessions": [
      {"name": "Session A", "ex": [["Goblet squat", 3, 10, 12, 20, 90, null], ["Push-up", 3, 8, 15, 0, 90, null], ["DB row", 3, 10, 12, 22, 90, null]]},
      {"name": "Session B", "ex": [["Split squat", 3, 8, 10, 14, 90, null], ["DB shoulder press", 3, 8, 10, 14, 90, null], ["Hip thrust", 3, 10, 12, 60, 90, null]]}]}
  ]$j$;
  pv uuid[] := '{}'; ps uuid[][];
  p jsonb; s jsonb; e jsonb; pid uuid; vid uuid; sid uuid; k int; j int;
  hab uuid[] := '{}';
  i int; uid uuid; mid uuid; cid uuid; nm text; joined date; jts timestamptz; ago int; lvl numeric; prog int; weight_on boolean; goal text;
  w numeric; drift numeric; st_target int; d date; last_day date; arch date; f numeric; aid uuid; dow int; sess uuid; wid uuid; done_at timestamptz;
  keys text[]; dates date[]; vals numeric[]; wk date; ck uuid; sub timestamptz; rev timestamptz; ack timestamptz; prev jsonb; nsess int; up numeric;
  fb uuid[]; ac uuid; due date; tmpl uuid[]; ha uuid;
begin
  if exists (select 1 from auth.users where email like current_setting('demo.mail') || '.%@example.com') then
    raise exception 'The demo data is already loaded. Run demo-remove.sql first if you want to load it again.';
  end if;
  owner := app.owner_membership(ws);
  if owner is null then raise exception 'No workspace with id %', ws; end if;
  perform setseed(0.4242);
  select coalesce(time_zone, 'Europe/London') into tz from public.workspaces where id = ws;
  today := (t0 at time zone tz)::date;
  this_mon := today - (extract(isodow from today)::int - 1);
  last_wk := this_mon - 7;
  form := app.active_form(ws);
  select q.id into intake from public.questionnaires q where (q.workspace_id = ws or q.workspace_id is null) and q.purpose = 'intake' and q.status = 'published'
    order by (q.workspace_id is null), q.version desc limit 1;
  notice := coalesce((select c.notice_version from public.consent_events c where c.workspace_id = ws order by c.recorded_at desc limit 1), 'pilot-2026-12');

  -- Programmes, published, with a weekly plan of sessions.
  ps := array_fill(null::uuid, array[4, 4]);
  for k in 0 .. jsonb_array_length(progdef) - 1 loop
    p := progdef -> k;
    insert into public.programmes (workspace_id, name, created_at) values (ws, p ->> 'name', t0) returning id into pid;
    insert into public.programme_versions (workspace_id, programme_id, version, created_at) values (ws, pid, 1, t0) returning id into vid;
    for j in 0 .. jsonb_array_length(p -> 'sessions') - 1 loop
      s := p -> 'sessions' -> j;
      insert into public.programme_sessions (workspace_id, version_id, position, name) values (ws, vid, j + 1, s ->> 'name') returning id into sid;
      ps[k + 1][j + 1] := sid;
      for i in 0 .. jsonb_array_length(s -> 'ex') - 1 loop
        e := s -> 'ex' -> i;
        insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high, start_kg, load_unit, effort_kind, effort, rest_seconds, alternatives, note)
          select ws, sid, i + 1, x.id, (e ->> 1)::int, (e ->> 2)::int, (e ->> 3)::int, nullif((e ->> 4)::numeric, 0), 'kg', 'rpe', case when (e ->> 2)::int <= 5 then 8 else 8.5 end,
                 (e ->> 5)::int, '{}', e ->> 6
          from public.exercises x where x.workspace_id is null and x.name = e ->> 0 and x.archived_at is null limit 1;
      end loop;
    end loop;
    update public.programme_versions set published_at = t0 where id = vid;
    pv := pv || vid;
  end loop;
  -- One programme still being written, so the list shows a draft.
  insert into public.programmes (workspace_id, name, created_at) values (ws, 'Glute focus · 3 days', t0) returning id into pid;
  insert into public.programme_versions (workspace_id, programme_id, version, created_at) values (ws, pid, 1, t0) returning id into vid;
  insert into public.programme_sessions (workspace_id, version_id, position, name) values (ws, vid, 1, 'Lower 1') returning id into sid;
  insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high, start_kg, load_unit, alternatives)
    select ws, sid, 1, x.id, 4, 8, 12, 60, 'kg', '{}' from public.exercises x where x.workspace_id is null and x.name = 'Hip thrust' limit 1;

  -- Habits for the workspace library.
  insert into public.habits (workspace_id, name, kind, per_week, tier, cue, created_at) values (ws, 'Protein with every meal', 'yesno', 6, 'foundation', 'A palm-sized portion at breakfast, lunch and dinner', t0) returning id into ha; hab := hab || ha;
  insert into public.habits (workspace_id, name, kind, per_week, tier, cue, created_at) values (ws, 'Walk after dinner', 'yesno', 5, 'foundation', 'Ten minutes, straight after your evening meal', t0) returning id into ha; hab := hab || ha;
  insert into public.habits (workspace_id, name, kind, unit, rule_min, tier, created_at) values (ws, 'Water', 'number', 'litres', 2, 'foundation', t0) returning id into ha; hab := hab || ha;
  insert into public.habits (workspace_id, name, kind, rule_min, tier, metric_key, created_at) values (ws, 'Daily steps', 'number', 8000, 'foundation', 'steps', t0) returning id into ha; hab := hab || ha;
  insert into public.habits (workspace_id, name, kind, per_week, tier, cue, created_at) values (ws, 'Mobility routine', 'yesno', 3, 'growth', 'The 10-minute routine on rest days', t0) returning id into ha; hab := hab || ha;

  for i in 1 .. cardinality(names) loop
    nm := names[i];
    ago := case when i <= 4 then (array[3, 5, 9, 12])[i] else 18 + (i * 41) % 110 end;
    joined := today - ago;
    jts := (joined + time '09:15') at time zone tz + make_interval(mins => (i * 17) % 400);
    lvl := case when i = any(missing) then 0.32 when i = any(archived) then 0.6 else 0.62 + ((i * 13) % 33) / 100.0 end;
    prog := case when i % 9 = 0 or i in (2, 4) then 0 else 1 + i % 4 end;
    weight_on := i % 10 not in (3, 7);
    goal := case i % 4 when 0 then 'gain' when 1 then 'maintain' else 'lose' end;
    arch := case i when archived[1] then today - 18 when archived[2] then today - 35 else null end;
    last_day := case when i = 22 then today - 11 when arch is not null then arch - 3 else today end;
    up := lvl;

    -- The account and its client profile. The address can't receive mail and no password is set.
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, confirmation_token, recovery_token,
        email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token, reauthentication_token,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
      values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', format('%s.%s@example.com', current_setting('demo.mail'), lpad(i::text, 2, '0')),
        '', jts, '', '', '', '', '', '', '', '', '{"provider": "email", "providers": ["email"]}', jsonb_build_object('demo', true), t0, t0, false, false)
      returning id into uid;
    insert into public.profiles (user_id, display_name, created_at) values (uid, nm, jts) on conflict (user_id) do nothing;
    insert into public.email_preferences (user_id, reminders) values (uid, false) on conflict (user_id) do update set reminders = false;
    insert into public.email_suppressions (user_id, reason) values (uid, 'manual') on conflict do nothing;
    insert into public.memberships (workspace_id, user_id, role, created_at) values (ws, uid, 'client', jts) returning id into mid;
    insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at, created_at) values (ws, mid, nm, jts, jts) returning id into cid;
    insert into public.consent_events (workspace_id, client_id, purpose, notice_version, granted, recorded_at)
      select ws, cid, x, notice, true, jts from unnest(array['service_terms', 'privacy_notice', 'adult_declaration']) x;
    if weight_on then insert into public.consent_events (workspace_id, client_id, purpose, notice_version, granted, recorded_at) values (ws, cid, 'track_weight', notice, true, jts); end if;
    insert into public.client_metric_settings (workspace_id, client_id, metric_key, enabled)
      select ws, cid, x, x <> 'weight' or weight_on from unnest(array['weight', 'steps', 'sleep_hours', 'energy', 'hunger']) x;

    -- Starting answers, a day or so after joining (one new client hasn't sent them yet).
    if intake is not null and i <> 3 and joined + 1 <= today then
      insert into public.intake_submissions (id, workspace_id, client_id, questionnaire_id, submitted_at)
        values (gen_random_uuid(), ws, cid, intake, least(t0 - interval '2 hours', jts + make_interval(hours => 2 + (i * 7) % 30))) returning id into ck;
      perform pg_temp.answer(ws, intake, ck, 'intake', null, null, 0.6);
    end if;

    -- Targets and a phase.
    st_target := case when i % 5 in (0, 1, 3) then 7000 + 1000 * (i % 5) else null end;
    if st_target is not null then
      insert into public.client_targets (workspace_id, client_id, metric_key, target, starts_on, set_by, created_at) values (ws, cid, 'steps', st_target, joined, owner, jts);
    end if;
    if i % 3 = 0 then
      insert into public.client_targets (workspace_id, client_id, metric_key, target, starts_on, set_by, created_at) values (ws, cid, 'sleep_hours', 8, joined, owner, jts);
    end if;
    w := case goal when 'gain' then 58 + (i * 7) % 20 else 64 + (i * 11) % 38 end + round(random()::numeric * 3, 1);
    drift := case goal when 'lose' then -w * 0.0055 / 7 * (0.55 + lvl * 0.5) when 'gain' then w * 0.003 / 7 * (0.5 + lvl * 0.5) else (random() - 0.5) * 0.01 end;
    if weight_on and i % 5 <> 2 then
      insert into public.client_phases (workspace_id, client_id, name, goal, starts_on, planned_rate_pct, baseline_kg, set_by, created_at)
        values (ws, cid, case goal when 'lose' then (array['Winter cut', 'Fat loss phase'])[1 + i % 2] when 'gain' then 'Lean build' else 'Maintenance' end, goal,
                greatest(joined, today - 120), case goal when 'lose' then 0.5 when 'gain' then 0.25 end, round(w, 1), owner, jts);
    end if;

    -- Daily logging from joining (at most 120 days back).
    keys := '{}'; dates := '{}'; vals := '{}';
    d := greatest(joined, today - 120);
    while d <= last_day loop
      w := w + drift;
      if random() < lvl * (case when extract(isodow from d) >= 6 then 0.85 else 1 end) then
        if weight_on and random() < 0.8 then keys := keys || 'weight'::text; dates := dates || d; vals := vals || round(w + (random()::numeric - 0.5) * 0.9, 1); end if;
        keys := keys || 'steps'::text; dates := dates || d; vals := vals || round(coalesce(st_target, 7000) * (0.62 + random() * 0.6 * (0.6 + lvl * 0.5)))::numeric;
        if random() < 0.85 then keys := keys || 'sleep_hours'::text; dates := dates || d; vals := vals || (round((5.75 + random() * 2.75) * 4) / 4)::numeric; end if;
        if random() < 0.6 then keys := keys || 'energy'::text; dates := dates || d; vals := vals || (2 + floor(random() * 4))::numeric; end if;
        if random() < 0.55 then keys := keys || 'hunger'::text; dates := dates || d; vals := vals || (case when goal = 'lose' then 2 else 1 end + floor(random() * 4))::numeric; end if;
      end if;
      d := d + 1;
    end loop;
    -- History older than the app's 30-day logging window can't pass the logging check, so this insert alone skips triggers.
    set local session_replication_role = replica;
    insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value, recorded_at, raw_value, raw_unit)
      select ws, cid, x.mk, x.md, x.mv, least(t0, (x.md + time '20:30') at time zone tz), case when x.mk = 'weight' then x.mv end, case when x.mk = 'weight' then 'kg' end
      from unnest(keys, dates, vals) as x(mk, md, mv);
    set local session_replication_role = origin;

    -- Programme, weekly plan and logged workouts with sets. Loads climb every two or three weeks.
    if prog > 0 then
      p := progdef -> (prog - 1);
      insert into public.programme_assignments (workspace_id, client_id, version_id, starts_on, created_at) values (ws, cid, pv[prog], least(today, joined + 1), jts + interval '3 hours') returning id into aid;
      for j in 0 .. jsonb_array_length(p -> 'days') - 1 loop
        insert into public.session_rules (workspace_id, client_id, assignment_id, session_id, weekday, local_time, time_zone, valid_from, created_by, created_at)
          values (ws, cid, aid, ps[prog][j + 1], (p -> 'days' ->> j)::int, case when i % 3 = 0 then time '06:30' else (p ->> 'time')::time end, tz, least(today, joined + 1), owner, jts + interval '3 hours');
      end loop;
      f := 0.72 + (i % 6) * 0.08;
      d := least(today, joined + 1);
      while d <= last_day loop
        dow := extract(isodow from d)::int;
        j := (select x.n from jsonb_array_elements_text(p -> 'days') with ordinality x(v, n) where x.v::int = dow);
        done_at := ((d + case when i % 3 = 0 then time '06:30' else (p ->> 'time')::time end) at time zone tz) + make_interval(mins => 45 + (i * 3 + extract(doy from d)::int) % 25);
        -- today's session counts only once it would have finished
        if j is not null and done_at < t0 - interval '10 minutes' and random() < least(0.95, lvl * 1.1) then
          sess := ps[prog][j];
          insert into public.workout_logs (workspace_id, client_id, version_id, session_id, local_date, started_at, completed_at, client_request_id)
            values (ws, cid, pv[prog], sess, d, done_at - make_interval(mins => 48 + (i + extract(doy from d)::int) % 18), done_at, gen_random_uuid()) returning id into wid;
          insert into public.set_logs (workspace_id, workout_id, exercise_id, set_number, kg, reps, warmup)
            select ws, wid, se.exercise_id, n,
                   case when se.start_kg is null then 0
                        when se.start_kg >= 40 then round((se.start_kg * f + 2.5 * floor((d - joined) / 14)) / 2.5) * 2.5
                        else round(se.start_kg * f + floor((d - joined) / 21)) end,
                   greatest(1, se.rep_low + floor(random() * (se.rep_high - se.rep_low + 1))::int - case when n = se.sets and random() < 0.4 then 1 else 0 end),
                   false
            from public.session_exercises se cross join generate_series(1, se.sets) n
            where se.session_id = sess;
        end if;
        d := d + 1;
      end loop;
    end if;

    -- Habits for most clients who have been here a couple of weeks.
    if ago >= 14 and i % 3 <> 2 and arch is null then
      for j in 1 .. case when i % 4 = 0 then 2 else 1 end loop
        ha := hab[case when j = 2 then 3 when st_target is not null and i % 2 = 0 then 4 else 1 + i % 2 end];
        insert into public.habit_assignments (workspace_id, client_id, habit_id, starts_on, set_by, created_at) values (ws, cid, ha, joined + 7, owner, jts + interval '7 days') returning id into aid;
        if ha <> hab[4] then
          insert into public.habit_entries (assignment_id, workspace_id, client_id, local_date, value, updated_at)
            select aid, ws, cid, g::date,
                   case when ha = hab[3] then round((1.3 + random() * 1.6)::numeric, 1) when random() < 0.5 + lvl * 0.4 then 1 else 0 end,
                   least(t0, (g::date + time '21:00') at time zone tz)
            from generate_series(joined + 7, last_day, interval '1 day') g where random() < lvl + 0.05;
        end if;
      end loop;
    end if;

    -- Weekly check-ins for each full week, with replies. Last week's is left in the state set above.
    prev := null;
    wk := case when extract(isodow from joined) = 1 then joined else joined + (8 - extract(isodow from joined)::int) end;
    while wk <= last_wk and (arch is null or wk + 6 < arch) loop
      if wk = last_wk and (i = any(missing) or i = skipper or i = 22) then exit; end if;
      if wk < last_wk and random() > least(0.96, lvl + 0.14) then wk := wk + 7; continue; end if;
      if wk = last_wk and waiting ? i::text then
        sub := t0 - make_interval(hours => (waiting ->> i::text)::int, mins => (i * 7) % 50);
      elsif wk = last_wk then
        sub := t0 - make_interval(hours => 104 + (i * 5) % 30);
      else
        sub := ((wk + 6) + time '17:00') at time zone tz + make_interval(mins => floor(random() * 1500)::int);
      end if;
      insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start, submitted_at) values (ws, cid, form, wk, sub) returning id into ck;
      select count(*) into nsess from public.workout_logs x where x.client_id = cid and x.local_date between wk and wk + 6;
      prev := pg_temp.answer(ws, form, ck, 'checkin', prev, nsess, up);
      if wk = last_wk and (waiting ? i::text) then
        null;
      -- Loaded as of an earlier day (demo-build.sh): the refresh that follows makes this week's drafts instead.
      elsif wk = last_wk and i = any(drafts) and nullif(current_setting('demo.asof', true), '') is null then
        select array_agg(x.id) into tmpl from (select id from public.feedback_templates where active and grp = 'encourage' order by random() limit 1) x;
        insert into public.review_drafts (checkin_id, workspace_id, revision, template_ids, actions, updated_at, updated_by)
          values (ck, ws, 2, tmpl, '[]', t0 - make_interval(hours => 2 + i % 5), owner);
      else
        rev := least(t0 - interval '40 minutes', sub + make_interval(hours => 3, mins => floor(random() * 1700)::int));
        ack := case when random() < 0.85 then rev + make_interval(hours => 1 + floor(random() * 20)::int) end;
        if ack > t0 then ack := null; end if;
        insert into public.checkin_reviews (checkin_id, workspace_id, reviewer_id, reviewed_at, acknowledged_at) values (ck, ws, owner, rev, ack);
        select array_agg(x.id order by x.o) into fb from (
          (select id, 1 o from public.feedback_templates where active and grp = 'encourage' order by random() limit 1)
          union all
          (select id, 2 from public.feedback_templates where active and grp = case when nsess >= 2 and random() < 0.6 then 'adjust' else 'support' end order by random() limit 1)) x;
        insert into public.checkin_review_items (workspace_id, checkin_id, position, template_id, body_snapshot)
          select ws, ck, x.n, t.id, t.body from unnest(fb) with ordinality x(id, n) join public.feedback_templates t on t.id = x.id;
        if random() < 0.55 then
          select id into ac from public.action_templates where active order by random() limit 1;
          due := (rev at time zone tz)::date + 6;
          insert into public.client_actions (workspace_id, client_id, checkin_id, template_id, body_snapshot, due_on, completed_at, created_at)
            select ws, cid, ck, t.id, t.body, due,
                   case when due < today and not (i = any(late_actions) and wk >= last_wk - 7) and (due < today - 7 or random() < 0.8)
                        then least(t0, (due - 1 - floor(random() * 4)::int + time '19:00') at time zone tz) end,
                   rev
            from public.action_templates t where t.id = ac;
        end if;
      end if;
      wk := wk + 7;
    end loop;
    if i = skipper then
      insert into public.checkin_skip_requests (workspace_id, client_id, week_start, reason, requested_at) values (ws, cid, last_wk, 'travel', t0 - interval '5 days 3 hours');
    end if;

    if arch is not null then
      update public.client_profiles set archived_at = (arch + time '10:00') at time zone tz where id = cid;
      update public.programme_assignments set ends_on = arch where client_id = cid and ends_on is null;
    end if;
  end loop;

  -- Alerts the triggers wrote: dated when the event happened, and only recent or open ones left unread.
  update public.notifications n set created_at = wc.submitted_at, read_at = r.reviewed_at
    from public.weekly_checkins wc left join public.checkin_reviews r on r.checkin_id = wc.id
    where n.workspace_id = ws and n.kind = 'checkin_submitted' and n.subject_id = wc.id and n.created_at = now();
  update public.notifications n set created_at = r.reviewed_at, read_at = r.acknowledged_at
    from public.checkin_reviews r
    where n.workspace_id = ws and n.kind = 'feedback_sent' and n.subject_id = r.checkin_id and n.created_at = now();
  update public.notifications n set created_at = c.created_at, read_at = case when c.created_at < t0 - interval '4 days' then c.created_at + interval '3 hours' end
    from public.client_profiles c
    where n.workspace_id = ws and n.kind = 'client_joined' and n.client_id = c.id and n.created_at = now();
  update public.notifications n set created_at = s.requested_at
    from public.checkin_skip_requests s
    where n.workspace_id = ws and n.kind = 'skip_requested' and n.client_id = s.client_id and n.created_at = now();
  update public.notifications n set created_at = x.submitted_at, read_at = case when x.submitted_at < t0 - interval '4 days' then x.submitted_at + interval '2 hours' end
    from public.intake_submissions x
    where n.workspace_id = ws and n.kind = 'intake_completed' and n.client_id = x.client_id and n.created_at = now();
  update public.notifications n set created_at = a.created_at, read_at = a.created_at + interval '1 day'
    from public.programme_assignments a
    where n.workspace_id = ws and n.kind = 'programme_assigned' and n.client_id = a.client_id and n.created_at = now();
  update public.notifications n set read_at = coalesce(read_at, now())
    where n.workspace_id = ws and n.created_at = now();

  raise notice 'Demo data loaded: % clients.', cardinality(names);
end $demo$;

commit;
