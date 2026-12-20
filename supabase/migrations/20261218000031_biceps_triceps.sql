-- Splits the "arms" muscle group into biceps and triceps (Nayeeb, 20 Dec).
--   * every exercise that said arms becomes biceps or triceps. Catalogue movements follow their own target list
--     (whichever of biceps, triceps or forearms it names first; forearm work counts as biceps). Others, including
--     coach exercises, follow their name: triceps for pushdowns, extensions, skull crushers, dips, kickbacks and
--     close-grip presses, otherwise biceps. Ids don't change, so programmes and history are untouched.
--   * save_exercise accepts the new list. Nothing else stores a muscle group.

alter table public.exercises drop constraint exercises_muscle_group_check;

update public.exercises e set muscle_group = case
    when e.target is not null and substring(lower(e.target) from '(biceps|triceps|forearms)') = 'triceps' then 'triceps'
    when e.target is not null and substring(lower(e.target) from '(biceps|triceps|forearms)') is not null then 'biceps'
    when e.name ~* '(tricep|push ?-?down|extension|skull|dip|kick ?-?back|close.grip (bench|press))' then 'triceps'
    else 'biceps' end
 where e.muscle_group = 'arms';

alter table public.exercises add constraint exercises_muscle_group_check
  check (muscle_group in ('chest', 'back', 'shoulders', 'biceps', 'triceps', 'legs', 'core', 'cardio', 'mobility'));

-- Creates (ex null), edits a workspace exercise, or turns an edit of a built-in into a workspace copy.
-- Returns the id that now holds the coach's version.
create or replace function public.save_exercise(ws uuid, ex uuid, name text, aliases text[], muscle text, equipment text,
  cues text, instructions text, video_url text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare mid uuid := app.membership_id(ws, array['owner']::public.member_role[]); cur public.exercises; nid uuid; clean text[];
begin
  if mid is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('exercise:' || mid, 120, 3600);
  if name is null or char_length(btrim(name)) not between 1 and 60 then raise exception 'exercise_name_invalid' using errcode = 'P0001'; end if;
  if muscle is null or muscle not in ('chest', 'back', 'shoulders', 'biceps', 'triceps', 'legs', 'core', 'cardio', 'mobility')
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
