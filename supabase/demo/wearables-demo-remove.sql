-- Takes out everything wearables-demo-seed.sql added to the workspace: the demo connections (is_demo) with
-- their readings, sync history and errors, and the demo clients' device choices, consent records and alert
-- actions. Check-in entries the seed marked as confirmed from a device go back to being the client's own
-- entries (their values stay). Real connections and real clients are not touched. Safe to run more than once.
--
-- Change the workspace id on the next line if you loaded the demo into another workspace.
begin;
select set_config('demo.ws', coalesce(nullif(current_setting('demo.ws', true), ''), '6509c4a7-db94-47a9-946b-b9602de4b95f'), true),
       set_config('demo.mail', coalesce(nullif(current_setting('demo.mail', true), ''), 'demo.client'), true);

do $demo$
declare
  ws uuid := current_setting('demo.ws')::uuid;
  ids uuid[];
begin
  select array_agg(distinct c.client_id) into ids from public.wearable_connections c where c.workspace_id = ws and c.is_demo;
  if ids is null then raise notice 'No wearable demo data found.'; return; end if;
  -- Only clients whose every connection is a demo one (a real connection keeps its owner's choices).
  ids := array(select x from unnest(ids) x where not exists (select 1 from public.wearable_connections r where r.client_id = x and not r.is_demo));
  update public.metric_observations o set source = 'manual', source_provider = null, source_observation = null
   where o.workspace_id = ws and o.source = 'wearable'
     and o.source_observation in (select w.id from public.wearable_observations w where w.workspace_id = ws and w.is_demo);
  delete from public.metric_observation_revisions where workspace_id = ws and client_id = any(ids) and (old_source = 'wearable' or new_source = 'wearable');
  delete from public.wearable_connections where workspace_id = ws and is_demo; -- readings, runs and errors go with them
  delete from public.wearable_metric_prefs where workspace_id = ws and client_id = any(ids);
  delete from public.wearable_consents where workspace_id = ws and client_id = any(ids);
  delete from public.wearable_alert_states where workspace_id = ws and client_id = any(ids);
  raise notice 'Wearable demo removed for % clients.', cardinality(ids);
end
$demo$;
commit;
