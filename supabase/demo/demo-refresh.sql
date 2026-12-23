-- Brings the demo roster (demo-seed.sql) up to date, so a demo given weeks later still looks like this week.
-- Synthetic values only. Touches demo clients (demo.client.NN@example.com) and nothing else.
--
-- * Daily entries, workouts, habit ticks and meals continue from the last day the roster has, up to yesterday
--   (and this morning's entries for some clients once it is past 9am).
-- * Check-ins from earlier weeks still waiting are replied to. The latest week is left in a realistic state:
--   seven waiting, two reply drafts, one request to skip, two not in, the rest replied to. Two clients have a
--   later check-in day, so theirs come in later in the week.
-- * Conversations, nutrition targets, logged meals, meal plans and daily Yes/No answers are added where a client has none.
-- * Safe to run again on any later day; it only adds what is missing since the last run.
-- * Runs with triggers off, so nothing here sends an email or raises an alert by itself. The coach's own alerts for
--   the new check-ins and messages are written at the end. demo-remove.sql takes everything out.
--
-- Afterwards run wearables-demo-remove.sql and wearables-demo-seed.sql to bring device readings up to date too.
-- Change the workspace id on the next line if the demo is in another workspace.
begin;
select set_config('demo.ws', coalesce(nullif(current_setting('demo.ws', true), ''), '6509c4a7-db94-47a9-946b-b9602de4b95f'), true),
       set_config('demo.mail', coalesce(nullif(current_setting('demo.mail', true), ''), 'demo.client'), true);
set local session_replication_role = replica;

-- Answers to a check-in form, a small step away from the client's previous answers.
create function pg_temp.answer_next(ws uuid, client uuid, ck uuid, form uuid, sessions integer) returns void language plpgsql as $$
declare q record; opts text[]; at integer; prev uuid; n numeric;
begin
  select w.id into prev from public.weekly_checkins w
   where w.client_id = client and w.questionnaire_id = form and w.id <> ck and exists (select 1 from public.checkin_answers a where a.checkin_id = w.id)
   order by w.week_start desc limit 1;
  for q in select * from public.questionnaire_questions where questionnaire_id = form order by position loop
    select array_agg(o.key order by o.position) into opts from public.questionnaire_options o where o.questionnaire_id = form and o.question_key = q.key;
    if q.kind in ('choice', 'yesno') and opts is not null then
      at := (select array_position(opts, a.option_key) from public.checkin_answers a where a.checkin_id = prev and a.question_key = q.key);
      if q.key = 'sessions' then at := sessions + 1;
      elsif at is null then at := 1 + floor(random() * cardinality(opts))::int;
      elsif random() < 0.45 then at := at + case when random() < 0.4 then -1 else 1 end; end if;
      insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_key)
        values (ws, ck, form, q.key, opts[greatest(1, least(cardinality(opts), at))]);
    elsif q.kind = 'multi' and opts is not null then
      insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_keys)
        values (ws, ck, form, q.key, array[opts[1 + floor(random() * cardinality(opts))::int]]);
    elsif q.kind in ('scale5', 'scale10', 'number') then
      n := case q.kind when 'scale5' then 3 + floor(random() * 3) when 'scale10' then 6 + floor(random() * 4) else round(q.min_value + (q.max_value - q.min_value) * 0.5) end;
      insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, num_value) values (ws, ck, form, q.key, n);
    end if;
  end loop;
end $$;

-- A short personal note that fits what the client answered.
create function pg_temp.note_for(ck uuid) returns text language sql as $$
  select case
    when a.o ->> 'sleep' in ('poor', 'fair') then 'Sleep is the one thing I would protect this week. Everything else gets easier when that is in place.'
    when a.o ->> 'challenge' = 'time' then 'Thanks for being honest about time. Aim for the first three exercises of each session and call it a win.'
    when a.o ->> 'sessions' in ('3', '4_plus') then 'Every session logged and the numbers are moving. Same plan next week, then we push the main lifts.'
    else 'Really pleased with this week. Your logging is what lets me make good calls, so keep it going.' end
  from (select coalesce(jsonb_object_agg(question_key, option_key), '{}') as o from public.checkin_answers where checkin_id = ck) a
$$;

-- A sent reply: one encouraging line, one other, sometimes a short personal note and an action.
create function pg_temp.reply(ws uuid, client uuid, ck uuid, owner uuid, at timestamptz, tz text, body text) returns void language plpgsql as $$
declare fb uuid[]; due date;
begin
  insert into public.checkin_reviews (checkin_id, workspace_id, reviewer_id, reviewed_at, acknowledged_at, note)
    values (ck, ws, owner, at, case when at + interval '5 hours' < now() then at + interval '5 hours' end, body);
  select array_agg(x.id order by x.o) into fb from (
    (select id, 1 o from public.feedback_templates where active and grp = 'encourage' order by random() limit 1)
    union all (select id, 2 from public.feedback_templates where active and grp = case when random() < 0.6 then 'adjust' else 'support' end order by random() limit 1)) x;
  insert into public.checkin_review_items (workspace_id, checkin_id, position, template_id, body_snapshot)
    select ws, ck, x.n, t.id, t.body from unnest(fb) with ordinality x(id, n) join public.feedback_templates t on t.id = x.id;
  if random() < 0.55 then
    due := (at at time zone tz)::date + 6;
    insert into public.client_actions (workspace_id, client_id, checkin_id, template_id, body_snapshot, due_on, completed_at, created_at)
      select ws, client, ck, t.id, t.body, due, case when due < app.local_today(ws) then (due - 1 + time '19:00') at time zone tz end, at
        from (select * from public.action_templates where active order by random() limit 1) t;
  end if;
end $$;

-- One set meal, scaled to the client. Calories follow from the macros.
create function pg_temp.pm(foods text, p numeric, c numeric, f numeric, k numeric) returns jsonb language sql as $$
  select jsonb_build_object('foods', foods, 'protein_g', round(p * k), 'carbs_g', round(c * k), 'fat_g', round(f * k),
    'kcal', round(p * k) * 4 + round(c * k) * 4 + round(f * k) * 9)
$$;

-- One Yes or No per meal, matching the day's comment: the meal it names is the one missed. Null when the day has no meals.
create function pg_temp.kept(ok boolean, comment text, meals jsonb, seed text) returns boolean[] language sql immutable as $$
  select array_agg(ok or not (n = x.miss or (comment is null and n = x.miss % jsonb_array_length(meals) + 1 and abs(hashtext(seed || 'b')) % 3 = 0)) order by n)
    from (select least(jsonb_array_length(meals), case
            when comment ~* 'lunch' then 2 when comment ~* 'meal 3|shake' then 3 when comment ~* 'dinner|birthday' then 4
            else 1 + abs(hashtext(seed)) % greatest(1, jsonb_array_length(meals)) end) as miss) x
    cross join lateral generate_series(1, jsonb_array_length(meals)) n
$$;

do $demo$
declare
  ws uuid := current_setting('demo.ws')::uuid;
  owner uuid; owner_user uuid; tz text; today date; this_mon date; last_wk date; form uuid;
  hr integer; c record; i integer; d date; d0 date; dn date; meals_from date; answers_from date; wk date; lvl numeric; w numeric; drift numeric; target numeric; k numeric;
  sub timestamptz; rev timestamptz; ck uuid; wid uuid; r record; m jsonb; conv jsonb; at timestamptz; mid uuid; n integer; done_at timestamptz;
  quiet int[] := array[22]; missing int[] := array[13, 22]; skipper int := 21; late int[] := array[7, 17];
  drafts int[] := array[11, 16];
  waiting jsonb := '{"5": "0 06:52", "9": "0 07:41", "18": "0 12:16", "23": "0 18:34", "12": "1 07:12", "14": "1 12:43", "20": "1 20:06"}';
  fed int[] := array[1, 3, 5, 6, 8, 10, 12, 14, 16, 17, 20, 24];      -- log meals and have targets
  planned int[] := array[3, 5, 8, 12, 14, 16, 20, 24];                -- have meals set by the coach
  menu jsonb := $j${
    "b": [["Porridge with whey and berries", 32, 58, 9], ["Three eggs on sourdough", 27, 36, 20], ["Greek yoghurt, granola and banana", 28, 55, 10], ["Overnight oats with peanut butter", 26, 52, 16]],
    "l": [["Chicken, rice and greens", 44, 62, 11], ["Tuna and bean salad wrap", 38, 48, 14], ["Turkey chilli with rice", 42, 58, 13], ["Salmon and new potatoes", 38, 45, 21]],
    "s": [["Protein shake and an apple", 27, 27, 3], ["Cottage cheese and crackers", 20, 24, 7], ["Skyr with honey", 20, 26, 1], ["Rice cakes and peanut butter", 9, 26, 14]],
    "d": [["Beef stir fry with noodles", 42, 60, 17], ["Baked cod, wedges and peas", 40, 52, 12], ["Chicken fajita bowl", 45, 58, 18], ["Lentil and sweet potato curry", 24, 72, 14]]}$j$;
  convs jsonb := $j${
    "1":  [[true, 6, "09:20", "Welcome aboard, Amelia! Your programme is in Train. Start with Day 1 whenever suits you."], [false, 6, "12:05", "Thank you! Doing Day 1 tomorrow morning. How heavy should I start?"], [true, 6, "12:31", "Pick a weight where the last two reps are hard but tidy. Log it and I will adjust from there."]],
    "5":  [[false, 4, "18:10", "Gym is shut on Friday. Can I do Day 3 at home?"], [true, 4, "18:44", "Yes. Swap leg press for split squats and use dumbbells for the rest. The swap button is on each exercise."], [false, 3, "20:02", "Done, that worked really well."]],
    "8":  [[true, 5, "08:15", "Third week in a row with every session logged. Brilliant work, Hannah."], [false, 5, "08:52", "Thanks! Bench finally feels strong again."]],
    "10": [[true, 3, "10:05", "How did the heavier squats feel on Saturday?"], [false, 3, "13:20", "Tough but good. Depth was solid on all but the last set."], [true, 3, "13:41", "That is what I like to hear. Keep the weight the same next week."], [false, 1, "19:37", "Quick one: is it OK to train the day before my flight on Saturday?"]],
    "12": [[false, 6, "07:45", "Weight went up 0.6 kg overnight, is that normal?"], [true, 6, "08:30", "Completely. Look at your weekly average rather than a single day. It is still heading down."], [false, 6, "08:34", "Phew. OK, ignoring it!"]],
    "14": [[true, 8, "17:00", "I have added your meals for training days and rest days. Have a look on Nutrition and tell me if anything will not work."], [false, 8, "18:12", "Love it, so much easier than guessing. Can I swap the cod for chicken?"], [true, 8, "18:20", "Of course. Same portion size and you are fine."], [false, 1, "21:04", "Hit all four meals today. First time ever!"]],
    "16": [[true, 4, "11:10", "Your deadlift is up 10 kg since you started, Priya. Proud of that one."], [false, 4, "12:26", "I still can't believe it. Thank you!"]],
    "17": [[false, 5, "06:58", "Slept badly all week, should I still train tonight?"], [true, 5, "07:25", "Train, but drop one set from everything and stop there. Early night after."], [false, 4, "07:10", "Good call. Slept 8 hours."]],
    "20": [[true, 7, "09:00", "Steps are averaging over your target. Shall we add 500 a day?"], [false, 7, "09:48", "Let's do it."], [false, 1, "17:22", "Shoulder feels a bit pinchy on overhead press. Anything I can do instead?"]],
    "24": [[false, 9, "19:15", "Which protein powder do you recommend?"], [true, 9, "19:52", "Any plain whey you like the taste of. Food first, powder to fill the gap."]]}$j$;
begin
  select w.time_zone into tz from public.workspaces w where w.id = ws;
  owner := app.owner_membership(ws);
  if owner is null then raise exception 'No workspace with id %', ws; end if;
  select user_id into owner_user from public.memberships where id = owner;
  today := app.local_today(ws); hr := extract(hour from now() at time zone tz);
  this_mon := today - (extract(isodow from today)::int - 1); last_wk := this_mon - 7;
  form := app.active_form(ws);
  perform setseed(((today - date '2026-01-01') % 1000) / 1000.0);

  create temp table roster on commit drop as
    select cp.id, right(split_part(u.email, '@', 1), 2)::int as i, cp.display_name as name, u.id as user_id, cp.checkin_day,
           (cp.created_at at time zone tz)::date as joined
      from public.client_profiles cp join public.memberships m on m.id = cp.membership_id join auth.users u on u.id = m.user_id
     where cp.workspace_id = ws and cp.archived_at is null and u.email like current_setting('demo.mail') || '.%@example.com';
  if not exists (select 1 from roster) then raise exception 'Load demo-seed.sql first.'; end if;

  -- A few clients check in on other days, set once.
  if not exists (select 1 from roster where checkin_day <> 1) then
    update public.client_profiles p set checkin_day = x.d
      from roster t join (values (8, 7), (10, 4), (17, 5), (24, 7)) x(i, d) on x.i = t.i where p.id = t.id;
    update roster t set checkin_day = p.checkin_day from public.client_profiles p where p.id = t.id;
  end if;

  -- ---------- daily entries ----------
  select max(o.local_date) + 1 into d0 from public.metric_observations o join roster t on t.id = o.client_id;
  for c in select t.*, (select p.goal from public.client_phases p where p.client_id = t.id and p.ends_on is null order by p.starts_on desc limit 1) as goal from roster t where not t.i = any(quiet) loop
    lvl := case when c.i = 13 then 0.3 else 0.68 + ((c.i * 13) % 30) / 100.0 end;
    w := (select avg(value) from (select value from public.metric_observations where client_id = c.id and metric_key = 'weight' order by local_date desc limit 4) x);
    drift := case c.goal when 'lose' then -w * 0.0006 when 'gain' then w * 0.0003 else 0 end;
    target := coalesce((select g.target from public.client_targets g where g.client_id = c.id and g.metric_key = 'steps' and g.ends_on is null limit 1), 7000);
    for d in select g::date from generate_series(greatest(d0, c.joined), case when hr >= 9 then today else today - 1 end, interval '1 day') g loop
      w := w + drift;
      if random() > lvl then continue; end if;
      at := least(now(), (d + time '07:20') at time zone tz + make_interval(mins => (c.i * 7) % 50));
      insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value, recorded_at, raw_value, raw_unit)
        select ws, c.id, x.k, d, x.v, at, case when x.k = 'weight' then x.v end, case when x.k = 'weight' then 'kg' end from (values
          ('weight', case when random() < 0.8 then round(w + (random()::numeric - 0.5) * 0.7, 1) end),
          ('sleep_hours', case when random() < 0.88 then (round((6 + random() * 2.5) * 4) / 4)::numeric end),
          -- steps, energy and hunger are known at the end of the day, so not for this morning
          ('steps', case when d < today then round(target * (0.72 + random() * 0.5))::numeric end),
          ('energy', case when d < today and random() < 0.65 then (3 + floor(random() * 3))::numeric end),
          ('hunger', case when d < today and random() < 0.6 then (1 + floor(random() * 4))::numeric end)) x(k, v)
        where x.v is not null and exists (select 1 from public.client_metric_settings s where s.client_id = c.id and s.metric_key = x.k and s.enabled)
      on conflict do nothing;
    end loop;
  end loop;

  -- ---------- workouts: planned sessions since the last one logged on the roster ----------
  select max(l.local_date) + 1 into d0 from public.workout_logs l join roster t on t.id = l.client_id;
  for c in select t.id, t.i, a.version_id, a.starts_on, s.session_id, s.weekday, s.local_time
             from roster t join public.programme_assignments a on a.client_id = t.id and a.ends_on is null
             join public.session_rules s on s.assignment_id = a.id and s.valid_to is null where not t.i = any(quiet) order by t.i, s.weekday loop
    lvl := case when c.i = 13 then 0.3 else 0.72 + ((c.i * 13) % 26) / 100.0 end;
    for d in select g::date from generate_series(greatest(d0, c.starts_on), today, interval '1 day') g where extract(isodow from g) = c.weekday loop
      done_at := (d + c.local_time) at time zone tz + make_interval(mins => 47 + (c.i * 3 + extract(day from d)::int) % 22);
      if done_at > now() - interval '10 minutes' or random() > lvl then continue; end if;
      insert into public.workout_logs (workspace_id, client_id, version_id, session_id, local_date, started_at, completed_at, client_request_id)
        values (ws, c.id, c.version_id, c.session_id, d, done_at - make_interval(mins => 46 + (c.i + extract(day from d)::int) % 17), done_at, gen_random_uuid()) returning id into wid;
      insert into public.set_logs (workspace_id, workout_id, exercise_id, set_number, kg, reps, warmup)
        select ws, wid, se.exercise_id, g.n,
          case when se.start_kg is null then 0
               else coalesce(prev.kg + case when u.up and prev.kg >= 40 then 2.5 when u.up then 1 else 0 end, round(se.start_kg * 0.8 / 2.5) * 2.5) end,
          greatest(1, se.rep_low + floor(random() * (se.rep_high - se.rep_low + 1))::int), false
        from public.session_exercises se
        cross join lateral (select random() < 0.35 and se.id is not null as up) u
        left join lateral (select max(x.kg) as kg from public.set_logs x where x.workout_id =
            (select l.id from public.workout_logs l join public.set_logs y on y.workout_id = l.id and y.exercise_id = se.exercise_id
              where l.client_id = c.id and l.id <> wid order by l.local_date desc limit 1) and x.exercise_id = se.exercise_id) prev on true
        cross join lateral generate_series(1, se.sets) g(n)
        where se.session_id = c.session_id;
    end loop;
  end loop;

  -- ---------- habits ----------
  select max(e.local_date) + 1 into d0 from public.habit_entries e join roster t on t.id = e.client_id;
  insert into public.habit_entries (assignment_id, workspace_id, client_id, local_date, value, updated_at)
    select a.id, ws, t.id, g::date, case when h.kind = 'yesno' then case when random() < 0.82 then 1 else 0 end else round((coalesce(h.rule_min, 2) * (0.75 + random() * 0.6))::numeric, 1) end,
           (g::date + time '21:00') at time zone tz
      from public.habit_assignments a join roster t on t.id = a.client_id join public.habits h on h.id = a.habit_id
      cross join generate_series(greatest(d0, a.starts_on), today - 1, interval '1 day') g
     where a.ends_on is null and h.metric_key is null and not t.i = any(quiet) and random() < 0.85
  on conflict do nothing;

  -- ---------- check-ins ----------
  -- Earlier weeks: reply to what was still waiting, and approve skips that were never answered.
  delete from public.review_drafts r0 using public.weekly_checkins x, roster t where x.id = r0.checkin_id and t.id = x.client_id and x.week_start < last_wk;
  for r in select x.id, x.client_id, x.submitted_at, t.i from public.weekly_checkins x join roster t on t.id = x.client_id
            where x.week_start < last_wk and not exists (select 1 from public.checkin_reviews v where v.checkin_id = x.id) loop
    perform pg_temp.reply(ws, r.client_id, r.id, owner, least(now() - interval '30 minutes', r.submitted_at + interval '9 hours' + make_interval(mins => (r.i * 37) % 300)), tz,
      case when r.i % 3 = 0 then pg_temp.note_for(r.id) end);
  end loop;
  update public.checkin_skip_requests s set status = 'approved', decided_at = s.requested_at + interval '20 hours', decided_by = owner
    from roster t where t.id = s.client_id and s.status = 'pending' and s.week_start < last_wk;

  for c in select t.*, coalesce((select max(x.week_start) from public.weekly_checkins x where x.client_id = t.id), t.joined - 7) as had from roster t loop
    wk := c.had + 7;
    if extract(isodow from wk) <> 1 then wk := wk + (8 - extract(isodow from wk)::int); end if;
    while wk <= last_wk loop
      if wk < c.joined or c.i = any(quiet) or (wk = last_wk and (c.i = any(missing) or c.i = skipper)) or (wk < last_wk and (c.i + (wk - date '2026-01-05') / 7) % 9 = 0)
         or exists (select 1 from public.checkin_skip_requests s where s.client_id = c.id and s.week_start = wk and s.status = 'approved') then wk := wk + 7; continue; end if;
      -- Sent on the client's own check-in day, in the morning for most.
      d := wk + 6 + c.checkin_day % 7;
      if wk = last_wk and waiting ? c.i::text and c.checkin_day = 1 then
        sub := (d + split_part(waiting ->> c.i::text, ' ', 1)::int + split_part(waiting ->> c.i::text, ' ', 2)::time) at time zone tz;
      else sub := (d + case when c.checkin_day = 7 then time '17:30' else time '06:45' end) at time zone tz + make_interval(mins => (c.i * 53) % 290); end if;
      if sub > now() - interval '15 minutes' then exit; end if;
      insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start, submitted_at) values (ws, c.id, form, wk, sub) returning id into ck;
      perform pg_temp.answer_next(ws, c.id, ck, form, (select count(*)::int from public.workout_logs l where l.client_id = c.id and l.local_date between wk and wk + 6));
      rev := sub + interval '6 hours' + make_interval(mins => (c.i * 71) % 900);
      -- A reply sent in the small hours moves to the next morning.
      if extract(hour from rev at time zone tz) not between 7 and 21 then rev := date_trunc('day', rev at time zone tz + interval '4 hours') at time zone tz + interval '8 hours' + make_interval(mins => c.i * 3); end if;
      if wk = last_wk and c.i = any(drafts) then
        insert into public.review_drafts (checkin_id, workspace_id, revision, template_ids, actions, updated_at, updated_by, note)
          values (ck, ws, 2, array(select id from public.feedback_templates where active and grp = 'encourage' order by random() limit 1), '[]',
                  greatest(sub, now() - make_interval(hours => 3 + c.i % 5)), owner, pg_temp.note_for(ck));
      elsif wk = last_wk and (waiting ? c.i::text or rev > now()) then null; -- waiting for a reply
      else perform pg_temp.reply(ws, c.id, ck, owner, rev, tz, case when c.i % 2 = 0 and c.i not in (2, 4) then pg_temp.note_for(ck) end); end if;
      wk := wk + 7;
    end loop;
    if c.i = skipper and not exists (select 1 from public.checkin_skip_requests s where s.client_id = c.id and s.week_start = last_wk)
       and not exists (select 1 from public.weekly_checkins x where x.client_id = c.id and x.week_start = last_wk) then
      insert into public.checkin_skip_requests (workspace_id, client_id, week_start, reason, requested_at) values (ws, c.id, last_wk, 'holiday', least(now() - interval '3 hours', (this_mon + time '09:26') at time zone tz));
    end if;
  end loop;
  -- Actions: most are ticked by their due date; two clients keep an overdue one.
  update public.client_actions a set completed_at = (a.due_on - 1 + time '18:40') at time zone tz
    from roster t where t.id = a.client_id and a.completed_at is null and a.due_on < today and not (t.i = any(late) and a.due_on >= today - 14);

  -- ---------- nutrition ----------
  select max(x.local_date) + 1 into meals_from from public.meals x join roster t on t.id = x.client_id;
  select max(x.local_date) + 1 into answers_from from public.meal_adherence x join roster t on t.id = x.client_id;
  for c in select t.*, (select p.goal from public.client_phases p where p.client_id = t.id and p.ends_on is null order by p.starts_on desc limit 1) as goal from roster t where t.i = any(fed) loop
    lvl := 0.74 + ((c.i * 11) % 20) / 100.0;
    k := 0.82 + ((c.i * 7) % 5) * 0.08; -- portion size
    if not exists (select 1 from public.nutrition_targets x where x.client_id = c.id) then
      insert into public.nutrition_targets (workspace_id, client_id, kcal, protein_g, carbs_g, fat_g, starts_on, set_by, created_at)
        values (ws, c.id, round(1850 * k / 50) * 50, round(145 * k / 5) * 5, round(200 * k / 5) * 5, round(50 * k / 5) * 5, greatest(c.joined, today - 28), owner, now() - interval '28 days');
    end if;
    -- From the day after the roster's last, so a day a client left blank stays blank when this runs again.
    select greatest(case when exists (select 1 from public.meals x where x.client_id = c.id) then meals_from else today - 21 end, c.joined) into dn;
    for d in select g::date from generate_series(dn, today - 1, interval '1 day') g loop
      if random() > lvl and c.i <> 14 then continue; end if; -- 14 tells the coach they logged every meal
      insert into public.meals (workspace_id, client_id, local_date, eaten_at, name, kcal, protein_g, carbs_g, fat_g, created_at, updated_at)
        select ws, c.id, d, x.t + make_interval(mins => (floor(random() * 9) * 5)::int), it ->> 0,
               round(((it ->> 1)::numeric * 4 + (it ->> 2)::numeric * 4 + (it ->> 3)::numeric * 9) * k), round((it ->> 1)::numeric * k), round((it ->> 2)::numeric * k), round((it ->> 3)::numeric * k),
               (d + x.t + interval '50 minutes') at time zone tz, (d + x.t + interval '50 minutes') at time zone tz
          from (values ('b', time '07:30'), ('l', time '12:40'), ('s', time '16:00'), ('d', time '19:00')) x(slot, t)
          cross join lateral (select menu -> x.slot -> ((c.i + (d - date '2026-01-01') * 3 + ascii(x.slot)) % 4) as it) y
         where c.i = 14 or random() < case x.slot when 's' then 0.75 else 0.95 end;
    end loop;
    update public.meals x set coach_note = case c.i % 3 when 0 then 'Great balance here. More dinners like this one.' when 1 then 'Good protein hit straight after training.' else 'Nice choice. Add a handful of greens and it is perfect.' end,
        coach_noted_at = (x.local_date + 1 + time '08:30') at time zone tz
      where x.id = (select z.id from public.meals z where z.client_id = c.id and z.local_date between today - 6 and today - 2 and z.eaten_at > '18:00' order by z.local_date desc limit 1)
        and not exists (select 1 from public.meals z where z.client_id = c.id and z.coach_noted_at > now() - interval '7 days');
    if c.i = any(planned) then
      if not exists (select 1 from public.meal_plans x where x.client_id = c.id) then
        insert into public.meal_plans (workspace_id, client_id, day_type, meals, starts_on, set_by, created_at)
          select ws, c.id, x.dt, x.meals, greatest(c.joined, today - 14), owner, now() - interval '14 days' from (values
            ('training', jsonb_build_array(pg_temp.pm('Porridge with whey and berries', 35, 65, 9, k), pg_temp.pm('Chicken, rice and greens', 45, 65, 11, k), pg_temp.pm('Shake and a banana after training', 28, 40, 3, k), pg_temp.pm('Lean beef stir fry with noodles', 42, 60, 16, k))),
            ('rest', jsonb_build_array(pg_temp.pm('Three eggs on sourdough', 28, 34, 20, k), pg_temp.pm('Chicken salad with new potatoes', 44, 38, 15, k), pg_temp.pm('Greek yoghurt and berries', 24, 20, 6, k), pg_temp.pm('Baked salmon, rice and vegetables', 40, 45, 20, k)))) x(dt, meals);
      end if;
      select greatest(case when exists (select 1 from public.meal_adherence x where x.client_id = c.id) then answers_from else min(p.starts_on) end, today - 30) into dn from public.meal_plans p where p.client_id = c.id;
      for d in select g::date from generate_series(dn, today - 1, interval '1 day') g loop
        if random() > lvl + 0.06 then continue; end if;
        insert into public.meal_adherence (workspace_id, client_id, local_date, day_type, adhered, comment, meals, created_at, updated_at)
          select ws, c.id, d, p.day_type, y.ok,
                 case when y.ok and random() < 0.25 then (array['Prepped it all on Sunday, so easy.', 'Felt full all day.', 'Swapped the greens, same portions.'])[1 + floor(random() * 3)::int]
                      when not y.ok and random() < 0.8 then (array['Work lunch, had to improvise.', 'Skipped meal 3, wasn''t hungry.', 'Family birthday. One slice of cake, no regrets.', 'Ran out of time for meal 3.'])[1 + floor(random() * 4)::int] end,
                 p.meals, (d + time '20:45') at time zone tz, (d + time '20:45') at time zone tz
            from public.meal_plans p cross join lateral (select random() < 0.78 and p.id is not null as ok) y
           where p.client_id = c.id and p.starts_on <= d and (p.ends_on is null or p.ends_on >= d)
             and p.day_type = case when exists (select 1 from public.workout_logs l where l.client_id = c.id and l.local_date = d)
                                     or exists (select 1 from public.session_rules s where s.client_id = c.id and s.valid_to is null and s.valid_from <= d and s.weekday = extract(isodow from d)) then 'training' else 'rest' end;
      end loop;
    end if;
  end loop;

  -- A Yes or No for each meal, on new days and on any day still answered as a whole.
  update public.meal_adherence x set comment = replace(x.comment, 'Skipped the shake', 'Skipped meal 3'),
         meals_kept = pg_temp.kept(x.adhered, x.comment, x.meals, x.client_id::text || x.local_date)
    from roster t where t.id = x.client_id and x.meals_kept is null;

  -- The latest check-in's nutrition answer agrees with the share of meals kept that week.
  update public.checkin_answers a set option_key = case when z.share >= 0.9 then '90_plus' when z.share >= 0.7 then '70_90' when z.share >= 0.5 then '50_70' else 'under_50' end
    from (select x.id, avg((select avg(y::int) from unnest(m2.meals_kept) y)) as share from public.weekly_checkins x join roster t on t.id = x.client_id
            join public.meal_adherence m2 on m2.client_id = x.client_id and m2.local_date between x.week_start and x.week_start + 6
           where x.week_start = last_wk group by x.id) z
   where a.checkin_id = z.id and a.question_key = 'nutrition' and a.option_key in ('under_50', '50_70', '70_90', '90_plus');

  -- ---------- conversations, for clients without one ----------
  for c in select * from roster loop
    conv := convs -> c.i::text;
    -- Someone who was only ever written to answers the next morning.
    if conv is null and exists (select 1 from public.messages x where x.client_id = c.id) and not exists (select 1 from public.messages x where x.client_id = c.id and not x.from_coach) then
      select x.created_at + interval '7 hours' into at from public.messages x where x.client_id = c.id order by x.created_at desc limit 1;
      if at < now() - interval '10 minutes' then
        insert into public.messages (workspace_id, client_id, from_coach, sender_id, body, created_at) values (ws, c.id, false, c.user_id, 'Going well, thanks! Really enjoying having everything in one place. Ready for my programme when you are.', at);
      end if;
    elsif conv is not null and not exists (select 1 from public.messages x where x.client_id = c.id) then
      insert into public.message_threads (client_id, workspace_id, enabled, changed_at) values (c.id, ws, true, now() - interval '20 days') on conflict (client_id) do nothing;
      for m in select value from jsonb_array_elements(conv) loop
        insert into public.messages (workspace_id, client_id, from_coach, sender_id, body, created_at)
          values (ws, c.id, (m ->> 0)::boolean, case when (m ->> 0)::boolean then owner_user else c.user_id end, m ->> 3, (today - (m ->> 1)::int + (m ->> 2)::time) at time zone tz);
      end loop;
    else continue; end if;
    -- The coach has read everything except a client's message at the very end from the last two days.
    update public.message_threads t set last_message_at = z.last_at, client_read_at = z.last_at,
        coach_read_at = case when not z.from_coach and z.last_at > now() - interval '3 days' and c.i in (2, 10, 14, 20) then z.last_at - interval '1 minute' else z.last_at end
      from (select x.created_at as last_at, x.from_coach from public.messages x where x.client_id = c.id order by x.created_at desc limit 1) z
     where t.client_id = c.id;
  end loop;

  -- ---------- the coach's alerts ----------
  insert into public.notifications (workspace_id, recipient_id, kind, event_key, client_id, subject_id, created_at)
    select ws, owner, 'checkin_submitted', 'checkin:' || x.id, x.client_id, x.id, x.submitted_at from public.weekly_checkins x join roster t on t.id = x.client_id where x.week_start >= last_wk
    union all select ws, owner, 'skip_requested', 'skip:' || s.id, s.client_id, s.id, s.requested_at from public.checkin_skip_requests s join roster t on t.id = s.client_id where s.status = 'pending'
    union all select ws, owner, 'message_received', 'msg:' || x.id, x.client_id, x.id, x.created_at from public.messages x join roster t on t.id = x.client_id join public.message_threads th on th.client_id = x.client_id
               where not x.from_coach and x.created_at > coalesce(th.coach_read_at, '-infinity')
  on conflict do nothing;
  update public.notifications n0 set read_at = greatest(n0.created_at, v.reviewed_at) from public.checkin_reviews v
   where n0.recipient_id = owner and n0.kind = 'checkin_submitted' and n0.subject_id = v.checkin_id and n0.read_at is null and n0.client_id in (select id from roster);
  update public.notifications n0 set read_at = s.decided_at from public.checkin_skip_requests s
   where n0.recipient_id = owner and n0.kind = 'skip_requested' and n0.event_key = 'skip:' || s.id and n0.read_at is null and s.decided_at is not null and n0.client_id in (select id from roster);
  update public.notifications n0 set read_at = n0.created_at + interval '3 hours'
   where n0.recipient_id = owner and n0.kind in ('client_joined', 'intake_completed') and n0.read_at is null and n0.created_at < now() - interval '4 days' and n0.client_id in (select id from roster);
end $demo$;
set local session_replication_role = origin;
commit;
