-- CM05/CM06 check-in form builder (alignment spec, phase 1).
--   * each workspace can have its own check-in form, built from six field types:
--     single choice, multiple choice, yes/no, scale 1-5, scale 1-10 and number
--   * forms are versioned: the coach edits a draft and publishes it; earlier versions are kept,
--     so every past check-in still points at the exact questions the client saw
--   * the built-in form (workspace_id null) stays the default until a workspace publishes its own
-- Free-text and photo fields are not offered: they wait for privacy review.

-- ---------- forms ----------
alter table public.questionnaires
  add column workspace_id uuid references public.workspaces (id),
  add column name text not null default 'Weekly check-in' check (char_length(name) between 1 and 60),
  add column status text not null default 'published' check (status in ('draft', 'published', 'retired')),
  add column created_at timestamptz not null default now(),
  alter column published_at drop not null,
  alter column published_at drop default;
alter table public.questionnaires drop constraint questionnaires_version_key;
alter table public.questionnaires add constraint questionnaires_ws_version unique nulls not distinct (workspace_id, version);
create unique index questionnaires_one_draft on public.questionnaires (workspace_id) where status = 'draft';
create index questionnaires_active on public.questionnaires (workspace_id, version desc) where status = 'published';
-- A draft has no version number until it is published.
alter table public.questionnaires alter column version drop not null;
alter table public.questionnaires add constraint questionnaires_version_when_published
  check ((status = 'draft') = (version is null) and (status = 'draft') = (published_at is null));

alter table public.questionnaire_questions
  add column kind text not null default 'choice' check (kind in ('choice', 'multi', 'yesno', 'scale5', 'scale10', 'number')),
  add column required boolean not null default true,
  add column min_value numeric,
  add column max_value numeric,
  add column unit text check (char_length(unit) <= 12),
  add constraint questionnaire_questions_prompt_len check (char_length(prompt) between 1 and 140),
  add constraint questionnaire_questions_number_range check (kind <> 'number' or (min_value is not null and max_value is not null and min_value < max_value));
alter table public.questionnaire_options add constraint questionnaire_options_label_len check (char_length(label) between 1 and 60);
alter table public.questionnaire_options drop constraint questionnaire_options_questionnaire_id_question_key_fkey;
alter table public.questionnaire_options add foreign key (questionnaire_id, question_key)
  references public.questionnaire_questions (questionnaire_id, key) on delete cascade;
alter table public.questionnaire_questions drop constraint questionnaire_questions_questionnaire_id_fkey;
alter table public.questionnaire_questions add foreign key (questionnaire_id) references public.questionnaires (id) on delete cascade;

-- ---------- typed answers ----------
alter table public.checkin_answers
  alter column option_key drop not null,
  add column option_keys text[],
  add column num_value numeric,
  add constraint checkin_answers_one_value check (num_nonnulls(option_key, option_keys, num_value) = 1);

-- ---------- who can read forms ----------
-- The built-in form is readable by everyone signed in; a workspace's forms only by its members,
-- and drafts only by the owner.
drop policy read_all on public.questionnaires;
drop policy read_all on public.questionnaire_questions;
drop policy read_all on public.questionnaire_options;
create function app.can_read_form(q uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.questionnaires f where f.id = q and (
    f.workspace_id is null
    or (f.status <> 'draft' and app.membership_id(f.workspace_id, array['owner', 'client']::public.member_role[]) is not null)
    or app.is_owner(f.workspace_id)))
$$;
revoke all on function app.can_read_form(uuid) from public, anon;
grant execute on function app.can_read_form(uuid) to authenticated;
create policy members_read on public.questionnaires for select to authenticated using ((select app.can_read_form(id)));
create policy members_read on public.questionnaire_questions for select to authenticated using ((select app.can_read_form(questionnaire_id)));
create policy members_read on public.questionnaire_options for select to authenticated using ((select app.can_read_form(questionnaire_id)));

-- The form clients of this workspace fill in now.
create function app.active_form(ws uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select id from public.questionnaires where workspace_id = ws and status = 'published' order by version desc limit 1),
    (select id from public.questionnaires where workspace_id is null and status = 'published' order by version desc limit 1))
$$;
revoke all on function app.active_form(uuid) from public, anon;
grant execute on function app.active_form(uuid) to authenticated;
create function public.active_checkin_form(ws uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select case when app.membership_id(ws, array['owner', 'client']::public.member_role[]) is null then null else app.active_form(ws) end
$$;
revoke all on function public.active_checkin_form(uuid) from public;
grant execute on function public.active_checkin_form(uuid) to authenticated;

-- ---------- editing ----------
-- Saves the workspace's draft form, replacing its questions. questions is an array of
--   {key?, prompt, kind, required, options?: [label...], min?, max?, unit?}
-- Keys are kept when given (so the same question can be compared across versions) or made up.
create function public.save_checkin_form(ws uuid, form_name text, questions jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid; d uuid; q jsonb; i int := 0; k text; kind text; used text[] := '{}'; opts jsonb; j int;
begin
  me := app.membership_id(ws, array['owner']::public.member_role[]);
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('form:' || ws, 300, 3600);
  form_name := btrim(coalesce(form_name, ''));
  if char_length(form_name) not between 1 and 60 then raise exception 'form_name_invalid' using errcode = 'P0001'; end if;
  if jsonb_typeof(questions) is distinct from 'array' or jsonb_array_length(questions) not between 1 and 15 then
    raise exception 'form_questions_invalid' using errcode = 'P0001';
  end if;

  select id into d from public.questionnaires where workspace_id = ws and status = 'draft' for update;
  if d is null then
    insert into public.questionnaires (workspace_id, name, status, version, published_at)
      values (ws, form_name, 'draft', null, null) returning id into d;
  else
    update public.questionnaires set name = form_name where id = d;
    delete from public.questionnaire_questions where questionnaire_id = d;
  end if;

  for q in select value from jsonb_array_elements(questions) loop
    i := i + 1;
    kind := q ->> 'kind';
    k := coalesce(nullif(q ->> 'key', ''), 'q_' || chr(96 + i));
    if jsonb_typeof(q) <> 'object' or kind is null or kind not in ('choice', 'multi', 'yesno', 'scale5', 'scale10', 'number')
       or k !~ '^[a-z_]{2,32}$' or k = any (used)
       or char_length(btrim(coalesce(q ->> 'prompt', ''))) not between 1 and 140 then
      raise exception 'form_questions_invalid' using errcode = 'P0001';
    end if;
    used := used || k;
    if kind = 'number' and (
         jsonb_typeof(q -> 'min') <> 'number' or jsonb_typeof(q -> 'max') <> 'number'
         or (q ->> 'min')::numeric >= (q ->> 'max')::numeric
         or abs((q ->> 'min')::numeric) > 1000000 or abs((q ->> 'max')::numeric) > 1000000
         or char_length(coalesce(q ->> 'unit', '')) > 12) then
      raise exception 'form_number_invalid' using errcode = 'P0001';
    end if;
    insert into public.questionnaire_questions (questionnaire_id, key, position, prompt, kind, required, min_value, max_value, unit)
      values (d, k, i, btrim(q ->> 'prompt'), kind, coalesce((q ->> 'required')::boolean, true),
              case when kind = 'number' then (q ->> 'min')::numeric end,
              case when kind = 'number' then (q ->> 'max')::numeric end,
              case when kind = 'number' then nullif(btrim(q ->> 'unit'), '') end);
    if kind in ('choice', 'multi') then
      opts := q -> 'options';
      if jsonb_typeof(opts) is distinct from 'array' or jsonb_array_length(opts) not between 2 and 8
         or exists (select 1 from jsonb_array_elements(opts) o where jsonb_typeof(o) <> 'string' or char_length(btrim(o #>> '{}')) not between 1 and 60)
         or (select count(distinct lower(btrim(o #>> '{}'))) from jsonb_array_elements(opts) o) <> jsonb_array_length(opts) then
        raise exception 'form_options_invalid' using errcode = 'P0001';
      end if;
      insert into public.questionnaire_options (questionnaire_id, question_key, key, position, label)
      select d, k, 'o' || n, n, btrim(o #>> '{}') from jsonb_array_elements(opts) with ordinality as x (o, n);
    elsif kind = 'yesno' then
      insert into public.questionnaire_options (questionnaire_id, question_key, key, position, label)
        values (d, k, 'yes', 1, 'Yes'), (d, k, 'no', 2, 'No');
    end if;
  end loop;
  if not exists (select 1 from public.questionnaire_questions where questionnaire_id = d and required) then
    raise exception 'form_needs_required' using errcode = 'P0001';
  end if;
  perform app.write_audit(ws, 'save', 'questionnaires', d::text);
  return d;
end $$;
revoke all on function public.save_checkin_form(uuid, text, jsonb) from public;
grant execute on function public.save_checkin_form(uuid, text, jsonb) to authenticated;

-- Publishes the draft as the next version. The previous version is retired but kept.
create function public.publish_checkin_form(ws uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare d uuid; v integer;
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select id into d from public.questionnaires where workspace_id = ws and status = 'draft' for update;
  if d is null then raise exception 'form_no_draft' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('form:' || ws));
  select coalesce(max(version), 0) + 1 into v from public.questionnaires where workspace_id = ws;
  update public.questionnaires set status = 'retired' where workspace_id = ws and status = 'published';
  update public.questionnaires set status = 'published', version = v, published_at = now() where id = d;
  perform app.write_audit(ws, 'publish', 'questionnaires', d::text);
  return v;
end $$;
revoke all on function public.publish_checkin_form(uuid) from public;
grant execute on function public.publish_checkin_form(uuid) to authenticated;

create function public.discard_checkin_form_draft(ws uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.questionnaires where workspace_id = ws and status = 'draft';
end $$;
revoke all on function public.discard_checkin_form_draft(uuid) from public;
grant execute on function public.discard_checkin_form_draft(uuid) to authenticated;

-- ---------- submitting ----------
-- answers: {"question_key": value}. Choice and yes/no take an option key, multiple choice an array of
-- option keys, scales and numbers a number. Optional questions may be left out.
create or replace function public.submit_weekly_checkin(ws uuid, week date, answers jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); q uuid; cid uuid; owner_mid uuid; qq record; v jsonb; n numeric;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if extract(isodow from week) <> 1 then raise exception 'week_must_start_monday' using errcode = '22023'; end if;
  if week > app.local_today(ws) - ((extract(isodow from app.local_today(ws))::int - 1) + 7)
     or week < app.local_today(ws) - 35 then
    raise exception 'week_out_of_window' using errcode = '22008';
  end if;
  if jsonb_typeof(answers) <> 'object' then raise exception 'answers_invalid' using errcode = '22023'; end if;
  q := app.active_form(ws);
  if exists (select 1 from jsonb_object_keys(answers) a (k)
             where not exists (select 1 from public.questionnaire_questions x where x.questionnaire_id = q and x.key = a.k)) then
    raise exception 'answers_invalid' using errcode = '22023';
  end if;
  insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start)
  values (ws, me, q, week) returning id into cid;

  for qq in select * from public.questionnaire_questions where questionnaire_id = q order by position loop
    v := answers -> qq.key;
    if v is null or v = 'null'::jsonb then
      if qq.required then raise exception 'answers_incomplete' using errcode = '22023'; end if;
      continue;
    end if;
    if qq.kind in ('choice', 'yesno') then
      if jsonb_typeof(v) <> 'string' or not exists (select 1 from public.questionnaire_options o
           where o.questionnaire_id = q and o.question_key = qq.key and o.key = v #>> '{}') then
        raise exception 'answers_invalid' using errcode = '22023';
      end if;
      insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_key)
        values (ws, cid, q, qq.key, v #>> '{}');
    elsif qq.kind = 'multi' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) = 0
         or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'string' or not exists (
              select 1 from public.questionnaire_options o where o.questionnaire_id = q and o.question_key = qq.key and o.key = e #>> '{}'))
         or (select count(distinct e) from jsonb_array_elements(v) e) <> jsonb_array_length(v) then
        raise exception 'answers_invalid' using errcode = '22023';
      end if;
      insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_keys)
        values (ws, cid, q, qq.key, array(select e #>> '{}' from jsonb_array_elements(v) e));
    else
      if jsonb_typeof(v) <> 'number' then raise exception 'answers_invalid' using errcode = '22023'; end if;
      n := (v #>> '{}')::numeric;
      if (qq.kind = 'scale5' and (n not between 1 and 5 or n <> trunc(n)))
         or (qq.kind = 'scale10' and (n not between 1 and 10 or n <> trunc(n)))
         or (qq.kind = 'number' and n not between qq.min_value and qq.max_value) then
        raise exception 'value_out_of_range' using errcode = '22003';
      end if;
      insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, num_value)
        values (ws, cid, q, qq.key, n);
    end if;
  end loop;

  select id into owner_mid from public.memberships where workspace_id = ws and role = 'owner' and status = 'active';
  if owner_mid is not null then
    insert into public.notifications (workspace_id, recipient_id, kind) values (ws, owner_mid, 'checkin_submitted');
  end if;
  return cid;
exception when unique_violation then
  raise exception 'already_submitted' using errcode = '23505';
end $$;

-- ---------- export shows answers as the client gave them ----------
create or replace function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_base(client) || jsonb_build_object(
    'checkins', coalesce((select jsonb_agg(jsonb_build_object(
                   'week_start', k.week_start, 'submitted_at', k.submitted_at,
                   'form', (select jsonb_build_object('name', f.name, 'version', f.version) from public.questionnaires f where f.id = k.questionnaire_id),
                   'answers', (select coalesce(jsonb_agg(jsonb_build_object(
                                 'question', qq.prompt,
                                 'answer', case when a.num_value is not null then to_jsonb(a.num_value)
                                                when a.option_keys is not null then (select to_jsonb(array_agg(o.label order by o.position))
                                                  from public.questionnaire_options o where o.questionnaire_id = a.questionnaire_id
                                                   and o.question_key = a.question_key and o.key = any (a.option_keys))
                                                else (select to_jsonb(o.label) from public.questionnaire_options o where o.questionnaire_id = a.questionnaire_id
                                                   and o.question_key = a.question_key and o.key = a.option_key) end)
                                 order by qq.position), '[]')
                               from public.checkin_answers a
                               join public.questionnaire_questions qq on qq.questionnaire_id = a.questionnaire_id and qq.key = a.question_key
                               where a.checkin_id = k.id),
                   'feedback', (select coalesce(jsonb_agg(i.body_snapshot order by i.position), '[]')
                                from public.checkin_review_items i where i.checkin_id = k.id),
                   'feedback_acknowledged_at', (select r.acknowledged_at from public.checkin_reviews r where r.checkin_id = k.id))
                 order by k.week_start) from public.weekly_checkins k where k.client_id = client), '[]'),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('action', a.body_snapshot, 'due_on', a.due_on,
                 'completed_at', a.completed_at, 'set_at', a.created_at) order by a.due_on, a.created_at)
                 from public.client_actions a where a.client_id = client), '[]'),
    'skip_requests', coalesce((select jsonb_agg(jsonb_build_object('week_start', s.week_start, 'reason', s.reason,
                 'status', s.status, 'requested_at', s.requested_at, 'decided_at', s.decided_at) order by s.week_start)
                 from public.checkin_skip_requests s where s.client_id = client), '[]'))
$$;
