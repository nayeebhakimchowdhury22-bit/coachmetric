-- Moves wearable DEMO data that is already loaded onto the two devices in scope, WHOOP and Apple Health
-- (Nayeeb, 30 Dec). Only rows marked is_demo, and the choices of the invented clients who own them, are changed;
-- real connections and real clients are not touched. Nothing is removed. Running it again changes nothing.
--   Oura -> WHOOP. Garmin, Fitbit and Health Connect -> Apple Health, or WHOOP where the client already has Apple Health.
-- Measurements the new device doesn't supply become ones it does, so no screen shows WHOOP counting steps.
begin;
do $demo$
declare
  c record; tgt text; dev text; own boolean; n integer := 0;
  whoop_map jsonb := '{"readiness_score": "recovery_score", "steps": "total_energy", "active_energy": "day_strain"}';
  apple_map jsonb := '{"hrv_rmssd": "hrv_sdnn"}';
  map jsonb;
begin
  set local session_replication_role = replica;
  for c in select x.id, x.client_id, x.provider from public.wearable_connections x
            where x.is_demo and x.provider in ('oura', 'garmin', 'google_health', 'health_connect') order by x.id loop
    own := not exists (select 1 from public.wearable_connections r where r.client_id = c.client_id and r.id <> c.id);
    tgt := case when c.provider = 'oura' or exists (select 1 from public.wearable_connections a where a.client_id = c.client_id and a.provider = 'apple_health')
                then 'whoop' else 'apple_health' end;
    if exists (select 1 from public.wearable_connections r where r.client_id = c.client_id and (r.provider = tgt or not r.is_demo) and r.id <> c.id) then
      raise exception 'client % already has %', c.client_id, tgt;
    end if;
    dev := case tgt when 'whoop' then 'WHOOP 5.0' else 'Apple Watch Series 10' end;
    map := case tgt when 'whoop' then whoop_map else apple_map end;

    -- Check-in entries confirmed from this device: steps go back to being the client's own under WHOOP.
    update public.metric_observations o
       set source = case when tgt = 'whoop' and w.metric_key = 'steps' then 'manual' else 'wearable' end,
           source_provider = case when tgt = 'whoop' and w.metric_key = 'steps' then null else tgt end,
           source_observation = case when tgt = 'whoop' and w.metric_key = 'steps' then null else o.source_observation end
      from public.wearable_observations w where w.id = o.source_observation and w.connection_id = c.id and o.source = 'wearable';

    update public.wearable_observations w
       set provider = tgt, source_device = dev, metric_key = t.key, unit = t.unit, value = case
             when w.metric_key = t.key then w.value
             when w.metric_key = 'readiness_score' then least(99, greatest(5, round((w.value - 32) / 0.6)))
             when w.metric_key = 'steps' then round(1650 + w.value * 0.07)
             when w.metric_key = 'active_energy' then least(20, round(4 + w.value / 60, 1))
             when w.metric_key = 'hrv_rmssd' then round(w.value * 0.9) end,
           original_value = case when w.metric_key = t.key then w.original_value end,
           original_unit = case when w.metric_key = t.key then w.original_unit end
      from public.wearable_metric_types t
     where w.connection_id = c.id and w.is_demo and t.key = coalesce(map ->> w.metric_key, w.metric_key);

    if own then
      update public.wearable_metric_prefs p set metric_key = map ->> p.metric_key where p.client_id = c.client_id and map ? p.metric_key;
      update public.wearable_consents s set metric_key = map ->> s.metric_key where s.client_id = c.client_id and map ? s.metric_key;
    else
      insert into public.wearable_metric_prefs (workspace_id, client_id, metric_key, import_on, share_on, updated_at)
        select p.workspace_id, p.client_id, map ->> p.metric_key, p.import_on, p.share_on, p.updated_at
          from public.wearable_metric_prefs p where p.client_id = c.client_id and map ? p.metric_key
        on conflict (client_id, metric_key) do nothing;
    end if;
    update public.wearable_metric_prefs p set preferred_provider = null where p.client_id = c.client_id and p.preferred_provider = c.provider;
    update public.wearable_consents s set provider = tgt where s.client_id = c.client_id and s.provider = c.provider;
    update public.wearable_errors e set provider = tgt where e.connection_id = c.id;
    update public.wearable_connections x set provider = tgt, device_name = dev, provider_user_id = replace(x.provider_user_id, c.provider, tgt) where x.id = c.id;
    n := n + 1;
  end loop;
  set local session_replication_role = origin;
  if exists (select 1 from public.wearable_observations w where w.is_demo and w.provider not in ('whoop', 'apple_health')) then
    raise exception 'some demo readings were not moved';
  end if;
  raise notice 'Moved % demo connections.', n;
end
$demo$;
commit;
