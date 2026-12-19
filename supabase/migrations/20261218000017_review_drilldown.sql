-- CM12 review drill-down (alignment spec, phase 2).
--   * a workout keeps when the client started it, so the coach sees elapsed minutes
--   * a set can be marked as a warm-up, so warm-ups never count as personal records
-- Session cards, prescribed-versus-done and records are read from these rows on the review page.

alter table public.workout_logs
  add column started_at timestamptz,
  add constraint workout_logs_started_before_done check (started_at is null or started_at <= completed_at);
alter table public.set_logs add column warmup boolean not null default false;

-- Same rules as log_workout, plus the start time (kept only if it is within 6 hours before saving)
-- and warm-up flags ({"warmup": true} on a set). A retry with the same request id changes nothing.
create function public.log_workout_timed(ws uuid, request_id uuid, session uuid, on_date date, sets jsonb, started timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); wid uuid;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select id into wid from public.workout_logs where client_id = me and client_request_id = request_id;
  if wid is not null then return wid; end if;
  wid := public.log_workout(ws, request_id, session, on_date, sets);
  update public.workout_logs w set started_at = started
   where w.id = wid and started is not null and started <= w.completed_at and started >= w.completed_at - interval '6 hours';
  update public.set_logs s set warmup = true
   from jsonb_array_elements(sets) e
   where s.workout_id = wid and coalesce((e ->> 'warmup')::boolean, false)
     and s.exercise_id = (e ->> 'exercise_id')::uuid and s.set_number = (e ->> 'set_number')::smallint;
  return wid;
end $$;
revoke all on function public.log_workout_timed(uuid, uuid, uuid, date, jsonb, timestamptz) from public;
grant execute on function public.log_workout_timed(uuid, uuid, uuid, date, jsonb, timestamptz) to authenticated;

-- ---------- export includes workout timing and warm-ups ----------
alter function app.client_export(uuid) rename to client_export_v5;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v5(client) || jsonb_build_object(
    'workout_times', coalesce((select jsonb_agg(jsonb_build_object('date', w.local_date, 'started_at', w.started_at, 'completed_at', w.completed_at,
                 'warm_up_sets', (select count(*) from public.set_logs s where s.workout_id = w.id and s.warmup))
                 order by w.local_date, w.completed_at) from public.workout_logs w where w.client_id = client), '[]'))
$$;
revoke all on function app.client_export(uuid) from public, anon, authenticated;
