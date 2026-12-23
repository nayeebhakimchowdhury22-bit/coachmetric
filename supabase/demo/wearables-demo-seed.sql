-- CoachMetric wearable DEMO data for one coach workspace. Synthetic values only, for showing the Connected
-- devices, check-in autofill, Wearable insights and Wearable analytics screens. Nothing here came from a
-- device or a provider, and nothing here can sync: every connection and reading is marked is_demo, no
-- tokens are stored, and the sync job skips demo connections.
--
-- * Needs demo-seed.sql first: it uses the active demo clients (demo.client.NN@example.com), at least 20.
-- * 90 days per client, ending yesterday, across WHOOP, Oura, Garmin, Fitbit (Google Health), Apple Health
--   and Health Connect. Mixed activity levels; recovery improving for some and declining for others; gaps and
--   missing days; two clients with two devices that overlap (the app picks one source per day, never adds);
--   an expired connection, one needing reconnection, one failing to sync, one with a permission removed and
--   one disconnected (history kept); several time zones; some days confirmed into the check-in from a
--   device and some left as the client's own typed value.
-- * Sharing differs per client: most share everything, one shares only steps and sleep, one shares nothing.
-- * Run once, as a whole. Running it again stops with a message. wearables-demo-remove.sql takes it all out.
--
-- Change the workspace id on the next line if you load it into another workspace.
begin;
select set_config('demo.ws', coalesce(nullif(current_setting('demo.ws', true), ''), '6509c4a7-db94-47a9-946b-b9602de4b95f'), true),
       set_config('demo.mail', coalesce(nullif(current_setting('demo.mail', true), ''), 'demo.client'), true);

create function pg_temp.obs(ws uuid, cid uuid, conn uuid, prov text, dev text, metric text, val double precision, ounit text, oval double precision,
  at timestamptz, fin timestamptz, tz text, d date, rec text, q text, det jsonb) returns uuid language plpgsql as $$
declare oid uuid; u text;
begin
  select unit into u from public.wearable_metric_types where key = metric;
  insert into public.wearable_observations (workspace_id, client_id, connection_id, provider, source_device, metric_key, original_value, original_unit,
    value, unit, measured_at, measured_end, utc_offset_minutes, client_time_zone, local_date, synced_at, provider_record_id, provider_updated_at, quality, details, is_demo)
  values (ws, cid, conn, prov, dev, metric, oval, ounit, val, u, at, fin,
    (extract(epoch from (at at time zone tz) - (at at time zone 'UTC')) / 60)::smallint, tz, d, coalesce(fin, at) + interval '20 minutes',
    rec, coalesce(fin, at) + interval '20 minutes', q, det, true)
  on conflict (connection_id, provider_record_id, metric_key) do nothing
  returning id into oid;
  return oid;
end $$;

do $demo$
declare
  ws uuid := current_setting('demo.ws')::uuid;
  notice text := 'wear-2026-12';
  caps jsonb := '{
    "whoop": ["recovery_score","hrv_rmssd","resting_hr","sleep_total","sleep_efficiency","sleep_rem","sleep_deep","sleep_light","sleep_awake","workout_duration","workout_avg_hr","workout_energy","day_strain","total_energy"],
    "oura": ["steps","active_energy","readiness_score","hrv_rmssd","resting_hr","sleep_total","sleep_efficiency","sleep_rem","sleep_deep","sleep_light","sleep_awake","workout_duration"],
    "garmin": ["steps","active_energy","hrv_rmssd","resting_hr","sleep_total","sleep_rem","sleep_deep","sleep_light","sleep_awake","workout_duration","workout_avg_hr","weight"],
    "google_health": ["steps","total_energy","hrv_rmssd","resting_hr","sleep_total","sleep_rem","sleep_deep","sleep_light","sleep_awake","workout_duration","weight"],
    "apple_health": ["steps","active_energy","hrv_sdnn","resting_hr","sleep_total","sleep_rem","sleep_deep","sleep_light","sleep_awake","workout_duration","weight"],
    "health_connect": ["steps","active_energy","hrv_rmssd","resting_hr","sleep_total","sleep_rem","sleep_deep","sleep_light","sleep_awake","workout_duration","weight"]}';
  devname jsonb := '{"whoop":"WHOOP 5.0","oura":"Oura Ring 4","garmin":"Garmin Forerunner 265","google_health":"Pixel Watch 3","apple_health":"Apple Watch Series 10","health_connect":"Samsung Galaxy Watch7"}';
  -- One plan per client, in roster order: devices, connection state of the first device, time zone,
  -- recovery trend (-1 declining, 0 steady, 1 improving), activity level (steps base), sharing.
  plan jsonb := '[
    {"p":["whoop"],"tz":"Europe/London","tr":1,"steps":0,"share":"all"},
    {"p":["garmin"],"tz":"Europe/London","tr":-1,"steps":11500,"share":"all"},
    {"p":["oura"],"tz":"Europe/Dublin","tr":0,"steps":8200,"share":"all"},
    {"p":["apple_health","garmin"],"tz":"Europe/London","tr":1,"steps":9600,"share":"all"},
    {"p":["google_health"],"tz":"Europe/London","tr":-1,"steps":5200,"share":"all"},
    {"p":["whoop"],"st":"expired","tz":"Europe/London","tr":0,"steps":0,"share":"all"},
    {"p":["health_connect"],"tz":"Asia/Dubai","tr":0,"steps":7400,"share":"all"},
    {"p":["oura"],"tz":"America/New_York","tr":-1,"steps":6100,"share":"all"},
    {"p":["garmin"],"tz":"Europe/London","tr":1,"steps":13200,"share":"none"},
    {"p":["whoop","apple_health"],"tz":"Europe/London","tr":-1,"steps":10400,"share":"all"},
    {"p":["apple_health"],"tz":"Europe/Madrid","tr":0,"steps":4300,"share":"all"},
    {"p":["google_health"],"st":"reconnect_required","tz":"Europe/London","tr":0,"steps":6800,"share":"all"},
    {"p":["whoop"],"tz":"Australia/Sydney","tr":1,"steps":0,"share":"all"},
    {"p":["oura"],"tz":"Europe/London","tr":0,"steps":9100,"share":"all"},
    {"p":["garmin"],"tz":"Europe/London","tr":0,"steps":7800,"share":"steps_sleep"},
    {"p":["apple_health"],"tz":"Europe/London","tr":-1,"steps":3600,"share":"all"},
    {"p":["health_connect"],"tz":"Europe/London","tr":1,"steps":12100,"share":"all"},
    {"p":["whoop"],"st":"sync_failed","tz":"Europe/London","tr":-1,"steps":0,"share":"all"},
    {"p":["google_health"],"tz":"America/Chicago","tr":1,"steps":8900,"share":"all"},
    {"p":["oura"],"tz":"Europe/London","tr":0,"steps":6600,"share":"all"},
    {"p":["garmin"],"st":"disconnected","tz":"Europe/London","tr":0,"steps":9800,"share":"all"},
    {"p":["apple_health"],"tz":"Europe/Berlin","tr":1,"steps":7100,"share":"all"},
    {"p":["whoop"],"st":"permission_required","tz":"Europe/London","tr":0,"steps":0,"share":"all"},
    {"p":["garmin"],"tz":"Europe/London","tr":-1,"steps":10200,"share":"all"}]';
  ids uuid[]; cid uuid; pl jsonb; prov text; tz text; st text; conn uuid; conns uuid[]; tr int; sbase numeric;
  i int; j int; k int; n int; d date; today date; first_day date; last_day date; t float; miss float; gap_from date; gap_to date;
  slp numeric; rec numeric; hrv numeric; rhr numeric; steps numeric; w0 numeric; wv numeric; wtr numeric; wo numeric;
  wake timestamptz; bed timestamptz; mid timestamptz; m text; ms text[]; shares text[]; oid uuid; dev text; lvl numeric;
  first_conn uuid; first_prov text;
begin
  if exists (select 1 from public.wearable_connections c where c.workspace_id = ws and c.is_demo) then
    raise exception 'The wearable demo is already loaded. Run wearables-demo-remove.sql first if you want to load it again.';
  end if;
  select array_agg(c.id order by c.created_at, c.id) into ids
    from public.client_profiles c join public.memberships mm on mm.id = c.membership_id join auth.users u on u.id = mm.user_id
   where c.workspace_id = ws and c.archived_at is null and u.email like current_setting('demo.mail') || '.%@example.com';
  if coalesce(cardinality(ids), 0) < 20 then raise exception 'Load demo-seed.sql first: found % demo clients, need 20.', coalesce(cardinality(ids), 0); end if;
  perform setseed(0.2026);
  today := app.local_today(ws);
  first_day := today - 90; last_day := today - 1;

  -- Metric history older than 30 days and is_demo rows go in directly (same approach as demo-seed.sql).
  set local session_replication_role = replica;

  for i in 1 .. least(cardinality(ids), jsonb_array_length(plan)) loop
    cid := ids[i]; pl := plan -> (i - 1);
    tz := pl ->> 'tz'; tr := (pl ->> 'tr')::int; st := coalesce(pl ->> 'st', 'active');
    sbase := (pl ->> 'steps')::numeric;
    lvl := 0.85 + random() * 0.3;
    miss := 0.04 + random() * 0.08;
    -- A recent gap for a few clients (holiday, charger left at home); none for the failing ones (they stop instead).
    gap_from := case when i in (3, 8, 16) then today - 6 when i in (5, 19) then today - 40 else null end;
    gap_to := case when gap_from is null then null when gap_from = today - 6 then today - 3 else gap_from + 5 end;
    select coalesce((select o.value from public.metric_observations o where o.client_id = cid and o.metric_key = 'weight' order by o.local_date desc limit 1), 62 + random() * 30) into w0;
    wtr := (random() - 0.6) * 0.04; -- kg per day, most drifting down a little
    conns := '{}';

    -- Imports and sharing: everything the client's devices offer; sharing as planned.
    ms := '{}';
    for j in 0 .. jsonb_array_length(pl -> 'p') - 1 loop
      ms := ms || array(select jsonb_array_elements_text(caps -> (pl -> 'p' ->> j)));
    end loop;
    ms := array(select distinct x from unnest(ms) x);
    shares := case pl ->> 'share' when 'all' then ms when 'none' then '{}'::text[] else array(select x from unnest(ms) x where x in ('steps', 'sleep_total')) end;
    insert into public.wearable_metric_prefs (workspace_id, client_id, metric_key, import_on, share_on, preferred_provider, updated_at)
      select ws, cid, x, true, x = any(shares), case when i = 4 and x = 'steps' then 'garmin' else null end, now() - interval '90 days'
        from unnest(ms) x
      on conflict (client_id, metric_key) do nothing;

    for j in 0 .. jsonb_array_length(pl -> 'p') - 1 loop
      prov := pl -> 'p' ->> j;
      dev := devname ->> prov;
      insert into public.wearable_connections (workspace_id, client_id, provider, status, provider_user_id, device_name, granted_scopes, time_zone, is_demo,
          created_at, connected_at, last_attempt_at, last_success_at, last_error, failure_count, next_sync_at, backfilled_at, disconnected_at)
        values (ws, cid, prov,
          case when j = 0 then st else 'active' end, 'demo-' || i || '-' || prov, dev, '{}', tz, true,
          now() - interval '91 days', now() - interval '91 days',
          case when j = 0 and st = 'sync_failed' then now() - interval '2 hours' else now() - interval '35 minutes' end,
          case when j = 0 and st in ('expired', 'reconnect_required', 'sync_failed', 'permission_required') then now() - interval '4 days'
               when j = 0 and st = 'disconnected' then now() - interval '12 days' else now() - interval '35 minutes' end,
          case when j = 0 and st = 'sync_failed' then 'http_503' when j = 0 and st = 'expired' then 'invalid_grant' when j = 0 and st = 'reconnect_required' then 'unauthorised'
               when j = 0 and st = 'permission_required' then 'forbidden' else null end,
          case when j = 0 and st = 'sync_failed' then 5 else 0 end, null, now() - interval '91 days',
          case when j = 0 and st = 'disconnected' then now() - interval '12 days' else null end)
        returning id into conn;
      conns := conns || conn;
      insert into public.wearable_consents (workspace_id, client_id, provider, purpose, metric_key, granted, notice_version, recorded_at)
        values (ws, cid, prov, 'connect', null, true, notice, now() - interval '91 days');
      if j = 0 then
        insert into public.wearable_consents (workspace_id, client_id, provider, purpose, metric_key, granted, notice_version, recorded_at)
          select ws, cid, null, 'import', x, true, notice, now() - interval '91 days' from unnest(ms) x
          union all select ws, cid, null, 'share_with_coach', x, true, notice, now() - interval '91 days' from unnest(shares) x;
        if i = 15 then
          insert into public.wearable_consents (workspace_id, client_id, provider, purpose, metric_key, granted, notice_version, recorded_at)
            select ws, cid, null, 'share_with_coach', x, false, notice, now() - interval '20 days' from unnest(ms) x where not x = any(shares);
        end if;
        if st = 'disconnected' then
          insert into public.wearable_consents (workspace_id, client_id, provider, purpose, metric_key, granted, notice_version, recorded_at)
            values (ws, cid, prov, 'disconnect', null, true, notice, now() - interval '12 days');
        end if;
      end if;
      insert into public.wearable_sync_runs (workspace_id, client_id, connection_id, trigger, started_at, finished_at, outcome, fetched, written, unchanged)
        values (ws, cid, conn, 'initial', now() - interval '91 days', now() - interval '91 days' + interval '6 seconds', 'ok', 30 * 12, 30 * 12, 0),
               (ws, cid, conn, 'scheduled', now() - interval '1 day', now() - interval '1 day' + interval '3 seconds',
                 case when j = 0 and st in ('sync_failed', 'expired', 'reconnect_required', 'permission_required', 'disconnected') then 'failed' else 'ok' end, 14, 12, 2);
      if j = 0 and st in ('sync_failed', 'expired', 'reconnect_required', 'permission_required') then
        insert into public.wearable_errors (connection_id, provider, stage, code, http_status, at)
          values (conn, prov, case when st = 'sync_failed' then 'sync' else 'refresh' end,
            case st when 'sync_failed' then 'http_503' when 'expired' then 'invalid_grant' when 'reconnect_required' then 'unauthorised' else 'forbidden' end,
            case st when 'sync_failed' then 503 when 'reconnect_required' then 401 when 'permission_required' then 403 else 400 end, now() - interval '2 hours');
      end if;
    end loop;

    -- Daily readings.
    n := 0;
    for k in 0 .. 89 loop
      d := first_day + k; t := k / 89.0;
      if gap_from is not null and d between gap_from and gap_to then continue; end if;
      if random() < miss then continue; end if;
      -- Failing connections stop on the day they failed.
      for j in 0 .. jsonb_array_length(pl -> 'p') - 1 loop
        prov := pl -> 'p' ->> j; conn := conns[j + 1]; dev := devname ->> prov;
        if j = 0 and st in ('expired', 'reconnect_required', 'sync_failed', 'permission_required') and d > today - 5 then continue; end if;
        if j = 0 and st = 'disconnected' and d > today - 13 then continue; end if;
        if j = 1 and random() < 0.25 then continue; end if; -- the second device is not worn every day
        wake := (d + time '06:40' + (random() * 70 - 25) * interval '1 minute') at time zone tz;
        slp := greatest(240, (400 + i * 2) * (1 + tr * 0.09 * (t - 0.5)) + (random() - 0.5) * 70 + case when extract(isodow from d) in (6, 7) then 30 else 0 end);
        bed := wake - (slp + 25 + random() * 20) * interval '1 minute';
        rec := least(99, greatest(5, (58 + (i % 5) * 3) + tr * 22 * (t - 0.5) + (random() - 0.5) * 28));
        hrv := greatest(15, (40 + (i * 7) % 50) * (1 + tr * 0.18 * (t - 0.5)) + (random() - 0.5) * 12);
        rhr := greatest(40, (54 + (i * 3) % 14) - tr * 3 * (t - 0.5) + (random() - 0.5) * 4);
        -- Clients whose recovery is falling dip more over the last three weeks, so the coach alerts have something to show.
        if tr = -1 and k > 68 then
          rec := greatest(5, rec - (k - 68) * 1.3); hrv := hrv * (1 - (k - 68) * 0.009); slp := slp - (k - 68) * 2.5; rhr := rhr + (k - 68) * 0.2;
        end if;
        steps := case when sbase = 0 then 0 else greatest(300, sbase * lvl * (0.8 + random() * 0.45) - case when extract(isodow from d) = 7 then 2000 else 0 end) end;
        wv := w0 - wtr * (89 - k) + (random() - 0.5) * 0.6;
        mid := (d + time '00:00') at time zone tz;
        if caps -> prov ? 'sleep_total' then
          oid := pg_temp.obs(ws, cid, conn, prov, dev, 'sleep_total', round(slp), 'min', round(slp), bed, wake, tz, d, 'demo:sleep:' || d, 'valid', jsonb_build_object('bed', extract(hour from bed at time zone tz) * 60 + extract(minute from bed at time zone tz), 'wake', extract(hour from wake at time zone tz) * 60 + extract(minute from wake at time zone tz)));
          oid := pg_temp.obs(ws, cid, conn, prov, dev, 'sleep_deep', round(slp * (0.17 + random() * 0.06)), 'min', null, bed, wake, tz, d, 'demo:sleep:' || d, 'valid', null);
          oid := pg_temp.obs(ws, cid, conn, prov, dev, 'sleep_rem', round(slp * (0.2 + random() * 0.06)), 'min', null, bed, wake, tz, d, 'demo:sleep:' || d, 'valid', null);
          oid := pg_temp.obs(ws, cid, conn, prov, dev, 'sleep_light', round(slp * 0.55), 'min', null, bed, wake, tz, d, 'demo:sleep:' || d, 'valid', null);
          oid := pg_temp.obs(ws, cid, conn, prov, dev, 'sleep_awake', round(20 + random() * 35), 'min', null, bed, wake, tz, d, 'demo:sleep:' || d, 'valid', null);
          if caps -> prov ? 'sleep_efficiency' then
            oid := pg_temp.obs(ws, cid, conn, prov, dev, 'sleep_efficiency', round(84 + random() * 11), '%', null, bed, wake, tz, d, 'demo:sleep:' || d, 'valid', null);
          end if;
        end if;
        if caps -> prov ? 'recovery_score' then
          -- WHOOP scores the night after it ends; the newest night is still pending for a couple of clients.
          if d = last_day and i in (1, 13) then
            oid := pg_temp.obs(ws, cid, conn, prov, dev, 'recovery_score', null, null, null, wake, null, tz, d, 'demo:recovery:' || d, 'pending', null);
          else
            oid := pg_temp.obs(ws, cid, conn, prov, dev, 'recovery_score', round(rec), '%', round(rec), wake, null, tz, d, 'demo:recovery:' || d, case when k < 4 then 'calibrating' else 'valid' end, null);
          end if;
        end if;
        if caps -> prov ? 'readiness_score' then
          oid := pg_temp.obs(ws, cid, conn, prov, dev, 'readiness_score', round(least(100, rec * 0.6 + 32)), 'score', round(least(100, rec * 0.6 + 32)), mid, null, tz, d, 'demo:readiness:' || d, 'valid', null);
        end if;
        if caps -> prov ? 'hrv_rmssd' then
          oid := pg_temp.obs(ws, cid, conn, prov, dev, 'hrv_rmssd', round(hrv), 'ms', round(hrv, 1), wake, null, tz, d, 'demo:hrv:' || d, 'valid', null);
        end if;
        if caps -> prov ? 'hrv_sdnn' then
          oid := pg_temp.obs(ws, cid, conn, prov, dev, 'hrv_sdnn', round(hrv * 0.9), 'ms', round(hrv * 0.9, 1), wake, null, tz, d, 'demo:hrv:' || d, 'valid', null);
        end if;
        if caps -> prov ? 'resting_hr' then
          oid := pg_temp.obs(ws, cid, conn, prov, dev, 'resting_hr', round(rhr), 'bpm', round(rhr), mid, null, tz, d, 'demo:rhr:' || d, 'valid', null);
        end if;
        if caps -> prov ? 'steps' and sbase > 0 then
          -- The second device counts a few hundred steps differently; the app never adds the two.
          oid := pg_temp.obs(ws, cid, conn, prov, dev, 'steps', round(steps * case when j = 1 then 0.94 else 1 end), 'count', round(steps), mid, mid + interval '1 day', tz, d, 'demo:steps:' || d, 'valid', null);
          if caps -> prov ? 'active_energy' then
            oid := pg_temp.obs(ws, cid, conn, prov, dev, 'active_energy', round(steps * 0.045 + 120), 'kcal', null, mid, mid + interval '1 day', tz, d, 'demo:energy:' || d, 'valid', null);
          end if;
        end if;
        if caps -> prov ? 'total_energy' then
          oid := pg_temp.obs(ws, cid, conn, prov, dev, 'total_energy', round(1900 + i * 25 + random() * 600), 'kcal', null, mid, mid + interval '1 day', tz, d, 'demo:energy:' || d, 'valid', null);
        end if;
        if caps -> prov ? 'day_strain' then
          oid := pg_temp.obs(ws, cid, conn, prov, dev, 'day_strain', round((7 + random() * 9)::numeric, 1), 'score', null, mid, mid + interval '1 day', tz, d, 'demo:cycle:' || d, 'valid', null);
        end if;
        -- Workouts on three or four days a week, fewer for clients whose recovery is falling.
        if extract(isodow from d) in (1, 3, 5) or (extract(isodow from d) = 6 and random() < 0.5) then
          if not (tr = -1 and t > 0.6 and random() < 0.45) then
            wo := round(35 + random() * 40);
            if caps -> prov ? 'workout_duration' then
              oid := pg_temp.obs(ws, cid, conn, prov, dev, 'workout_duration', wo, 'min', wo * 60000, wake + interval '10 hours', wake + interval '10 hours' + wo * interval '1 minute', tz, d, 'demo:workout:' || d, 'valid',
                jsonb_build_object('sport', (array['strength_training', 'running', 'cycling', 'functional_fitness'])[1 + (i + k) % 4]));
            end if;
            if caps -> prov ? 'workout_avg_hr' then
              oid := pg_temp.obs(ws, cid, conn, prov, dev, 'workout_avg_hr', round(118 + random() * 30), 'bpm', null, wake + interval '10 hours', wake + interval '10 hours' + wo * interval '1 minute', tz, d, 'demo:workout:' || d, 'valid', null);
            end if;
            if caps -> prov ? 'workout_energy' then
              oid := pg_temp.obs(ws, cid, conn, prov, dev, 'workout_energy', round(wo * (6 + random() * 4)), 'kcal', null, wake + interval '10 hours', wake + interval '10 hours' + wo * interval '1 minute', tz, d, 'demo:workout:' || d, 'valid', null);
            end if;
          end if;
        end if;
        if caps -> prov ? 'weight' and extract(isodow from d) in (1, 4) then
          oid := pg_temp.obs(ws, cid, conn, prov, dev, 'weight', round(wv, 1), 'kg', round(wv, 2), wake + interval '15 minutes', null, tz, d, 'demo:weight:' || d, 'valid', null);
        end if;
        n := n + 1;
      end loop;
    end loop;

    -- The last few days confirmed into the daily check-in from the first device, where the client had
    -- entered steps; a couple of days per client stay as the client's own typed value (a manual override).
    if st = 'active' then
      first_conn := conns[1]; first_prov := pl -> 'p' ->> 0;
      update public.metric_observations o
         set value = case when o.metric_key = 'sleep_hours' then round(w.value / 60.0, 1) else w.value end,
             source = 'wearable', source_provider = first_prov, source_observation = w.id
        from public.wearable_observations w
       where o.client_id = cid and o.local_date between today - 6 and today - 1 and o.local_date not in (today - 2, today - 5)
         and w.connection_id = first_conn and w.local_date = o.local_date and w.quality = 'valid'
         and ((o.metric_key = 'steps' and w.metric_key = 'steps') or (o.metric_key = 'sleep_hours' and w.metric_key = 'sleep_total'))
         and w.provider_record_id in ('demo:steps:' || o.local_date, 'demo:sleep:' || o.local_date);
    end if;
  end loop;
  set local session_replication_role = origin;
  raise notice 'Wearable demo loaded for % clients.', least(cardinality(ids), jsonb_array_length(plan));
end
$demo$;
commit;
