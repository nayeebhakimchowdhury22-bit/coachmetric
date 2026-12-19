-- CM10 exercise catalogue (alignment spec, phase 2).
--   * built-in exercises (workspace_id null) stay shared and read-only; a coach's edit makes a workspace copy
--   * workspace exercises carry aliases, coaching cues, instructions, an optional https demonstration link,
--     a source, a review status and can be archived without breaking any programme or workout that uses them
--   * favourites are per coach
-- Built-in entries are original CoachMetric content (provenance: source = 'built_in').

alter table public.exercises
  add column workspace_id uuid references public.workspaces (id) on delete cascade,
  add column aliases text[] not null default '{}' check (cardinality(aliases) <= 8),
  add column cues text check (char_length(cues) <= 600),
  add column instructions text check (char_length(instructions) <= 1500),
  add column video_url text check (video_url ~ '^https://[^\s<>"]{4,}$' and char_length(video_url) <= 300),
  add column source text not null default 'built_in' check (source in ('built_in', 'workspace')),
  add column based_on uuid references public.exercises (id),
  add column review_status text not null default 'ok' check (review_status in ('ok', 'needs_review')),
  add column archived_at timestamptz,
  add column created_at timestamptz not null default now(),
  add constraint exercises_scope check ((workspace_id is null) = (source = 'built_in'));
alter table public.exercises drop constraint exercises_name_key;
create unique index exercises_builtin_name on public.exercises (lower(name)) where workspace_id is null;
create unique index exercises_workspace_name on public.exercises (workspace_id, lower(name)) where workspace_id is not null and archived_at is null;
create index exercises_workspace on public.exercises (workspace_id) where workspace_id is not null;

-- Built-ins: everyone signed in. Workspace entries: people in that workspace (clients see their plan's names).
drop policy read_all on public.exercises;
create policy read_scoped on public.exercises for select to authenticated
  using (workspace_id is null or (select app.membership_id(workspace_id, array['owner', 'assistant', 'client']::public.member_role[])) is not null);
revoke insert, update, delete on public.exercises from authenticated;

-- A programme can only use built-in exercises or its own workspace's, and not archived ones.
create function app.check_session_exercise() returns trigger language plpgsql security definer set search_path = '' as $$
declare e public.exercises;
begin
  select * into e from public.exercises where id = new.exercise_id;
  if e.id is null or (e.workspace_id is not null and e.workspace_id <> new.workspace_id) then
    raise exception 'exercise_not_found' using errcode = 'P0001';
  end if;
  if e.archived_at is not null and (tg_op = 'INSERT' or new.exercise_id is distinct from old.exercise_id) then
    raise exception 'exercise_archived' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger check_exercise before insert or update on public.session_exercises
  for each row execute function app.check_session_exercise();

-- ---------- favourites ----------
create table public.exercise_favourites (
  membership_id uuid not null references public.memberships (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (membership_id, exercise_id)
);
alter table public.exercise_favourites enable row level security;
revoke all on public.exercise_favourites from anon, authenticated;
grant select on public.exercise_favourites to authenticated;
create policy own_read on public.exercise_favourites for select to authenticated
  using (membership_id in (select m.id from public.memberships m where m.user_id = (select auth.uid())));

create function public.set_exercise_favourites(ws uuid, ids uuid[], on_off boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare mid uuid := app.membership_id(ws, array['owner']::public.member_role[]); n integer;
begin
  if mid is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if ids is null or cardinality(ids) not between 1 and 100 then raise exception 'selection_invalid' using errcode = 'P0001'; end if;
  if on_off then
    insert into public.exercise_favourites (membership_id, exercise_id)
      select mid, e.id from public.exercises e
       where e.id = any (ids) and (e.workspace_id is null or e.workspace_id = ws)
      on conflict do nothing;
  else
    delete from public.exercise_favourites f where f.membership_id = mid and f.exercise_id = any (ids);
  end if;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.set_exercise_favourites(uuid, uuid[], boolean) from public;
grant execute on function public.set_exercise_favourites(uuid, uuid[], boolean) to authenticated;

-- Creates (ex null), edits a workspace exercise, or turns an edit of a built-in into a workspace copy.
-- Returns the id that now holds the coach's version.
create function public.save_exercise(ws uuid, ex uuid, name text, aliases text[], muscle text, equipment text,
  cues text, instructions text, video_url text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare mid uuid := app.membership_id(ws, array['owner']::public.member_role[]); cur public.exercises; nid uuid; clean text[];
begin
  if mid is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('exercise:' || mid, 120, 3600);
  if name is null or char_length(btrim(name)) not between 1 and 60 then raise exception 'exercise_name_invalid' using errcode = 'P0001'; end if;
  if muscle is null or muscle not in ('chest', 'back', 'shoulders', 'arms', 'legs', 'core', 'cardio', 'mobility')
     or equipment is null or equipment not in ('barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'other') then
    raise exception 'exercise_fields_invalid' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(distinct btrim(a)) filter (where btrim(a) <> ''), '{}') into clean from unnest(coalesce(aliases, '{}')) a;
  if cardinality(clean) > 8 or exists (select 1 from unnest(clean) a where char_length(a) > 60) then
    raise exception 'exercise_fields_invalid' using errcode = 'P0001';
  end if;
  if char_length(cues) > 600 or char_length(instructions) > 1500 then raise exception 'exercise_fields_invalid' using errcode = 'P0001'; end if;
  if video_url is not null and (video_url !~ '^https://[^\s<>"]{4,}$' or char_length(video_url) > 300) then raise exception 'exercise_link_invalid' using errcode = 'P0001'; end if;

  if ex is not null then
    select * into cur from public.exercises e where e.id = ex for update;
    if cur.id is null or (cur.workspace_id is not null and cur.workspace_id <> ws) then raise exception 'exercise_not_found' using errcode = 'P0001'; end if;
  end if;
  begin
    if cur.id is not null and cur.workspace_id = ws then
      update public.exercises e set name = btrim(save_exercise.name), aliases = clean, muscle_group = muscle, equipment = save_exercise.equipment,
        cues = nullif(btrim(save_exercise.cues), ''), instructions = nullif(btrim(save_exercise.instructions), ''),
        video_url = save_exercise.video_url, review_status = 'ok'
       where e.id = cur.id;
      return cur.id;
    end if;
    insert into public.exercises (workspace_id, source, based_on, name, aliases, muscle_group, equipment, cues, instructions, video_url)
      values (ws, 'workspace', cur.id, btrim(save_exercise.name), clean, muscle, save_exercise.equipment,
              nullif(btrim(save_exercise.cues), ''), nullif(btrim(save_exercise.instructions), ''), save_exercise.video_url)
      returning id into nid;
  exception when unique_violation then
    raise exception 'exercise_name_taken' using errcode = 'P0001';
  end;
  return nid;
end $$;
revoke all on function public.save_exercise(uuid, uuid, text, text[], text, text, text, text, text) from public;
grant execute on function public.save_exercise(uuid, uuid, text, text[], text, text, text, text, text) to authenticated;

-- Workspace exercises only. Archived ones stay in history and in published programmes.
create function public.archive_exercise(ws uuid, ex uuid, archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.exercises e set archived_at = case when archived then coalesce(e.archived_at, now()) else null end
   where e.id = ex and e.workspace_id = ws;
  if not found then raise exception 'exercise_not_found' using errcode = 'P0001'; end if;
exception when unique_violation then
  raise exception 'exercise_name_taken' using errcode = 'P0001';
end $$;
revoke all on function public.archive_exercise(uuid, uuid, boolean) from public;
grant execute on function public.archive_exercise(uuid, uuid, boolean) to authenticated;

create function public.set_exercise_review(ws uuid, ex uuid, status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if status not in ('ok', 'needs_review') then raise exception 'exercise_fields_invalid' using errcode = 'P0001'; end if;
  update public.exercises e set review_status = status where e.id = ex and e.workspace_id = ws;
  if not found then raise exception 'exercise_not_found' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.set_exercise_review(uuid, uuid, text) from public;
grant execute on function public.set_exercise_review(uuid, uuid, text) to authenticated;

create trigger audit after insert or update on public.exercises
  for each row when (new.workspace_id is not null) execute function app.audit_trigger();
