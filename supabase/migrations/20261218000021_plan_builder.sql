-- CM11 plan creation and execution (alignment spec, phase 2).
--   * a prescription can carry the load unit the coach thinks in (kg or lb; the load is still stored in kg),
--     effort (RPE or reps in reserve), rest, tempo, up to two alternative exercises and a short coach note
--   * duplicate a programme into a new draft
--   * a client can swap a prescribed exercise for one of the coach's alternatives; the set records what it
--     replaced, so the coach sees the substitution
-- Coach notes are instructions written by the coach and shown to the client. Clients still enter numbers only.

alter table public.session_exercises
  add column load_unit text not null default 'kg' check (load_unit in ('kg', 'lb')),
  add column effort_kind text check (effort_kind in ('rpe', 'rir')),
  add column effort numeric(3, 1) check (effort between 0 and 10),
  add column rest_seconds smallint check (rest_seconds between 0 and 900),
  add column tempo text check (tempo ~ '^[0-9X]-[0-9X]-[0-9X]-[0-9X]$'),
  add column alternatives uuid[] not null default '{}' check (cardinality(alternatives) <= 2),
  add column note text check (char_length(note) <= 200),
  add constraint session_exercises_effort_pair check ((effort_kind is null) = (effort is null));

alter table public.set_logs add column substitute_for uuid references public.exercises (id);

-- sessions: [{"name": text, "exercises": [{"exercise_id", "sets", "rep_low", "rep_high", "start_kg", "load_unit",
--   "effort_kind", "effort", "rest_seconds", "tempo", "alternatives": [uuid], "note"}]}]
-- Same rules as before (one draft replaced at a time; published versions never change), with the new fields.
create or replace function public.save_programme(ws uuid, programme uuid, name text, sessions jsonb, publish boolean)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare pid uuid := programme; vid uuid; next_v int; s jsonb; s_pos int := 0; sid uuid; e jsonb; e_pos int; alts uuid[];
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(coalesce(trim(name), '')) not between 1 and 80 then raise exception 'name_invalid' using errcode = '22023'; end if;
  if jsonb_typeof(sessions) <> 'array' or jsonb_array_length(sessions) not between 1 and 7 then
    raise exception 'sessions_invalid' using errcode = '22023';
  end if;
  if pid is null then
    insert into public.programmes (workspace_id, name) values (ws, trim(name)) returning id into pid;
  else
    update public.programmes p set name = trim(save_programme.name) where p.id = pid and p.workspace_id = ws and p.archived_at is null;
    if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  end if;
  delete from public.session_exercises x using public.programme_sessions ps, public.programme_versions v
    where x.session_id = ps.id and ps.version_id = v.id and v.programme_id = pid and v.published_at is null;
  delete from public.programme_sessions ps using public.programme_versions v
    where ps.version_id = v.id and v.programme_id = pid and v.published_at is null;
  select v.id into vid from public.programme_versions v where v.programme_id = pid and v.published_at is null;
  if vid is null then
    select coalesce(max(v.version), 0) + 1 into next_v from public.programme_versions v where v.programme_id = pid;
    insert into public.programme_versions (workspace_id, programme_id, version) values (ws, pid, next_v) returning id into vid;
  end if;
  for s in select * from jsonb_array_elements(sessions) loop
    s_pos := s_pos + 1;
    if jsonb_typeof(s -> 'exercises') <> 'array' or jsonb_array_length(s -> 'exercises') not between 1 and 12 then
      raise exception 'exercises_invalid' using errcode = '22023';
    end if;
    insert into public.programme_sessions (workspace_id, version_id, position, name)
      values (ws, vid, s_pos, trim(s ->> 'name')) returning id into sid;
    e_pos := 0;
    for e in select * from jsonb_array_elements(s -> 'exercises') loop
      e_pos := e_pos + 1;
      if e ? 'alternatives' and jsonb_typeof(e -> 'alternatives') <> 'array' then raise exception 'alternatives_invalid' using errcode = '22023'; end if;
      select coalesce(array_agg(distinct a::uuid), '{}') into alts from jsonb_array_elements_text(coalesce(e -> 'alternatives', '[]')) a;
      -- Alternatives must be exercises this coach can use, not archived, and not the exercise itself.
      if cardinality(alts) > 2 or (e ->> 'exercise_id')::uuid = any(alts)
         or (select count(*) from public.exercises x where x.id = any(alts) and x.archived_at is null
               and (x.workspace_id is null or x.workspace_id = ws)) <> cardinality(alts) then
        raise exception 'alternatives_invalid' using errcode = '22023';
      end if;
      insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high, start_kg,
                                            load_unit, effort_kind, effort, rest_seconds, tempo, alternatives, note)
        values (ws, sid, e_pos, (e ->> 'exercise_id')::uuid, (e ->> 'sets')::smallint, (e ->> 'rep_low')::smallint,
                (e ->> 'rep_high')::smallint, nullif(e ->> 'start_kg', '')::numeric,
                coalesce(nullif(e ->> 'load_unit', ''), 'kg'), nullif(e ->> 'effort_kind', ''), nullif(e ->> 'effort', '')::numeric,
                nullif(e ->> 'rest_seconds', '')::smallint, nullif(upper(btrim(e ->> 'tempo')), ''), alts, nullif(btrim(e ->> 'note'), ''));
    end loop;
  end loop;
  if publish then
    update public.programme_versions set published_at = now() where id = vid;
  end if;
  return vid;
end $$;

-- A new draft programme copied from the latest version of another in the same workspace. Owner only.
create function public.duplicate_programme(ws uuid, programme uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare src public.programmes; v public.programme_versions; pid uuid; vid uuid; s record; sid uuid;
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into src from public.programmes p where p.id = programme and p.workspace_id = ws;
  if src.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform app.rate_limit('programme_copy:' || ws, 60, 3600);
  select * into v from public.programme_versions pv where pv.programme_id = src.id order by pv.version desc limit 1;
  insert into public.programmes (workspace_id, name) values (ws, left('Copy of ' || src.name, 80)) returning id into pid;
  insert into public.programme_versions (workspace_id, programme_id, version) values (ws, pid, 1) returning id into vid;
  for s in select * from public.programme_sessions ps where ps.version_id = v.id order by ps.position loop
    insert into public.programme_sessions (workspace_id, version_id, position, name) values (ws, vid, s.position, s.name) returning id into sid;
    insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high, start_kg,
                                          load_unit, effort_kind, effort, rest_seconds, tempo, alternatives, note)
      select ws, sid, x.position, x.exercise_id, x.sets, x.rep_low, x.rep_high, x.start_kg, x.load_unit, x.effort_kind, x.effort,
             x.rest_seconds, x.tempo, x.alternatives, x.note
      from public.session_exercises x join public.exercises e on e.id = x.exercise_id
      where x.session_id = s.id and e.archived_at is null order by x.position;
  end loop;
  return pid;
end $$;
revoke all on function public.duplicate_programme(uuid, uuid) from public;
grant execute on function public.duplicate_programme(uuid, uuid) to authenticated;

-- Workouts: a set may use one of the coach's alternatives instead of the prescribed exercise. It records
-- which prescribed exercise it replaced. Everything else is as before.
create or replace function public.log_workout(ws uuid, request_id uuid, session uuid, on_date date, sets jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); vid uuid; wid uuid; today date := app.local_today(ws);
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select id into wid from public.workout_logs where client_id = me and client_request_id = request_id;
  if wid is not null then return wid; end if;
  if on_date > today or on_date < today - 7 then raise exception 'date_out_of_window' using errcode = '22008'; end if;
  select s.version_id into vid from public.programme_sessions s where s.id = session and s.workspace_id = ws;
  if vid is null or not exists (
       select 1 from public.programme_assignments a
       where a.client_id = me and a.version_id = vid and a.starts_on <= on_date and (a.ends_on is null or a.ends_on >= on_date)) then
    raise exception 'session_not_assigned' using errcode = '42501';
  end if;
  if jsonb_typeof(sets) <> 'array' or jsonb_array_length(sets) not between 1 and 100 then
    raise exception 'sets_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(sets) e
             where case when nullif(e ->> 'substitute_for', '') is null then
                     not exists (select 1 from public.session_exercises x where x.session_id = session and x.exercise_id = (e ->> 'exercise_id')::uuid)
                   else
                     not exists (select 1 from public.session_exercises x where x.session_id = session
                                 and x.exercise_id = (e ->> 'substitute_for')::uuid and (e ->> 'exercise_id')::uuid = any(x.alternatives))
                   end) then
    raise exception 'exercise_not_in_session' using errcode = '22023';
  end if;
  insert into public.workout_logs (workspace_id, client_id, version_id, session_id, local_date, client_request_id)
  values (ws, me, vid, session, on_date, request_id)
  on conflict (client_id, client_request_id) do nothing returning id into wid;
  if wid is null then
    select id into wid from public.workout_logs where client_id = me and client_request_id = request_id;
    return wid;
  end if;
  insert into public.set_logs (workspace_id, workout_id, exercise_id, set_number, kg, reps, substitute_for)
  select ws, wid, (e ->> 'exercise_id')::uuid, (e ->> 'set_number')::smallint, (e ->> 'kg')::numeric, (e ->> 'reps')::smallint,
         nullif(e ->> 'substitute_for', '')::uuid
  from jsonb_array_elements(sets) e;
  return wid;
end $$;

-- ---------- export includes substitutions ----------
alter function app.client_export(uuid) rename to client_export_v8;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v8(client) || jsonb_build_object(
    'substituted_sets', coalesce((select jsonb_agg(jsonb_build_object('date', w.local_date, 'set_number', s.set_number,
                 'exercise', e.name, 'instead_of', r.name) order by w.local_date, s.set_number)
               from public.set_logs s join public.workout_logs w on w.id = s.workout_id
               join public.exercises e on e.id = s.exercise_id join public.exercises r on r.id = s.substitute_for
              where w.client_id = client), '[]'))
$$;
revoke all on function app.client_export(uuid) from public, anon, authenticated;
