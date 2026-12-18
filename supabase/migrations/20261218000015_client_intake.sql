-- CM04 client intake (alignment spec, phase 1).
--   * a one-off set of starting questions a new client answers after joining, before their first check-in
--   * built with the same form builder and the same six field types as check-ins (no free text)
--   * a built-in intake is used until the coach publishes their own
-- Signed PDF agreements and health questions are not included: they wait for privacy review.

-- ---------- forms gain a purpose ----------
alter table public.questionnaires add column purpose text not null default 'checkin' check (purpose in ('checkin', 'intake'));
alter table public.questionnaires drop constraint questionnaires_ws_version;
alter table public.questionnaires add constraint questionnaires_ws_purpose_version unique nulls not distinct (workspace_id, purpose, version);
drop index public.questionnaires_one_draft;
create unique index questionnaires_one_draft on public.questionnaires (workspace_id, purpose) where status = 'draft';
drop index public.questionnaires_active;
create index questionnaires_active on public.questionnaires (workspace_id, purpose, version desc) where status = 'published';

-- Built-in intake: original wording, no health or special-category questions.
with q as (
  insert into public.questionnaires (version, name, status, published_at, purpose)
  values (1, 'Getting started', 'published', now(), 'intake') returning id
), qs as (
  insert into public.questionnaire_questions (questionnaire_id, key, position, prompt, kind, required, min_value, max_value, unit)
  select q.id, v.key, v.pos, v.prompt, v.kind, v.req, v.lo, v.hi, v.unit from q, (values
    ('goal_main', 1, 'What is your main goal for the next 12 weeks?', 'choice', true, null::numeric, null::numeric, null::text),
    ('experience', 2, 'How long have you been training regularly?', 'choice', true, null, null, null),
    ('days_free', 3, 'How many days a week can you train?', 'number', true, 1, 7, 'days'),
    ('session_len', 4, 'How long can a typical session be?', 'choice', true, null, null, null),
    ('equipment', 5, 'What can you train with?', 'multi', true, null, null, null),
    ('tracking', 6, 'Have you tracked food or steps before?', 'yesno', false, null, null, null),
    ('confidence', 7, 'How confident are you about sticking to a plan?', 'scale5', true, null, null, null)
  ) as v (key, pos, prompt, kind, req, lo, hi, unit)
  returning questionnaire_id, key
)
insert into public.questionnaire_options (questionnaire_id, question_key, key, position, label)
select qs.questionnaire_id, qs.key, o.key, o.pos, o.label
from qs join (values
  ('goal_main', 'o1', 1, 'Lose body fat'), ('goal_main', 'o2', 2, 'Build muscle'), ('goal_main', 'o3', 3, 'Get stronger'),
  ('goal_main', 'o4', 4, 'Feel fitter day to day'), ('goal_main', 'o5', 5, 'Prepare for an event'),
  ('experience', 'o1', 1, 'Just starting'), ('experience', 'o2', 2, 'Under a year'), ('experience', 'o3', 3, '1 to 3 years'), ('experience', 'o4', 4, 'Over 3 years'),
  ('session_len', 'o1', 1, '30 minutes'), ('session_len', 'o2', 2, '45 minutes'), ('session_len', 'o3', 3, '60 minutes'), ('session_len', 'o4', 4, '75 minutes or more'),
  ('equipment', 'o1', 1, 'A full gym'), ('equipment', 'o2', 2, 'Dumbbells at home'), ('equipment', 'o3', 3, 'Resistance bands'),
  ('equipment', 'o4', 4, 'Bodyweight only'), ('equipment', 'o5', 5, 'Cardio machines'),
  ('tracking', 'yes', 1, 'Yes'), ('tracking', 'no', 2, 'No')
) as o (qk, key, pos, label) on o.qk = qs.key;

create or replace function app.active_form(ws uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select id from public.questionnaires where workspace_id = ws and purpose = 'checkin' and status = 'published' order by version desc limit 1),
    (select id from public.questionnaires where workspace_id is null and purpose = 'checkin' and status = 'published' order by version desc limit 1))
$$;
create function app.active_intake(ws uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select id from public.questionnaires where workspace_id = ws and purpose = 'intake' and status = 'published' order by version desc limit 1),
    (select id from public.questionnaires where workspace_id is null and purpose = 'intake' and status = 'published' order by version desc limit 1))
$$;
revoke all on function app.active_intake(uuid) from public, anon;
grant execute on function app.active_intake(uuid) to authenticated;
create function public.active_intake_form(ws uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select case when app.membership_id(ws, array['owner', 'client']::public.member_role[]) is null then null else app.active_intake(ws) end
$$;
revoke all on function public.active_intake_form(uuid) from public;
grant execute on function public.active_intake_form(uuid) to authenticated;

-- ---------- editing: the existing functions become wrappers over purpose-aware ones ----------
drop function public.save_checkin_form(uuid, text, jsonb);

-- save_form_impl looks up "the draft" by workspace alone; give it the purpose through a setting
-- read inside the same transaction, so its tested body is reused unchanged apart from that lookup.
create function app.save_form_impl(ws uuid, form_name text, questions jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid; d uuid; q jsonb; i int := 0; k text; kind text; used text[] := '{}'; opts jsonb;
        purp text := coalesce(nullif(current_setting('app.form_purpose', true), ''), 'checkin');
begin
  me := app.membership_id(ws, array['owner']::public.member_role[]);
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('form:' || ws, 300, 3600);
  form_name := btrim(coalesce(form_name, ''));
  if char_length(form_name) not between 1 and 60 then raise exception 'form_name_invalid' using errcode = 'P0001'; end if;
  if jsonb_typeof(questions) is distinct from 'array' or jsonb_array_length(questions) not between 1 and 15 then
    raise exception 'form_questions_invalid' using errcode = 'P0001';
  end if;

  select id into d from public.questionnaires where workspace_id = ws and purpose = purp and status = 'draft' for update;
  if d is null then
    insert into public.questionnaires (workspace_id, name, status, version, published_at, purpose)
      values (ws, form_name, 'draft', null, null, purp) returning id into d;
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
revoke all on function app.save_form_impl(uuid, text, jsonb) from public, anon, authenticated;

create function public.save_form(ws uuid, purpose text, form_name text, questions jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if purpose not in ('checkin', 'intake') then raise exception 'form_questions_invalid' using errcode = 'P0001'; end if;
  perform set_config('app.form_purpose', purpose, true);
  return app.save_form_impl(ws, form_name, questions);
end $$;
revoke all on function public.save_form(uuid, text, text, jsonb) from public;
grant execute on function public.save_form(uuid, text, text, jsonb) to authenticated;
create function public.save_checkin_form(ws uuid, form_name text, questions jsonb)
returns uuid language sql security definer set search_path = '' as $$ select public.save_form(ws, 'checkin', form_name, questions) $$;
revoke all on function public.save_checkin_form(uuid, text, jsonb) from public;
grant execute on function public.save_checkin_form(uuid, text, jsonb) to authenticated;

create function public.publish_form(ws uuid, purpose text)
returns integer language plpgsql security definer set search_path = '' as $$
declare d uuid; v integer;
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select id into d from public.questionnaires q where q.workspace_id = ws and q.purpose = publish_form.purpose and q.status = 'draft' for update;
  if d is null then raise exception 'form_no_draft' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('form:' || ws || ':' || publish_form.purpose));
  select coalesce(max(version), 0) + 1 into v from public.questionnaires q where q.workspace_id = ws and q.purpose = publish_form.purpose;
  update public.questionnaires q set status = 'retired' where q.workspace_id = ws and q.purpose = publish_form.purpose and q.status = 'published';
  update public.questionnaires set status = 'published', version = v, published_at = now() where id = d;
  perform app.write_audit(ws, 'publish', 'questionnaires', d::text);
  return v;
end $$;
revoke all on function public.publish_form(uuid, text) from public;
grant execute on function public.publish_form(uuid, text) to authenticated;
create or replace function public.publish_checkin_form(ws uuid)
returns integer language sql security definer set search_path = '' as $$ select public.publish_form(ws, 'checkin') $$;

create function public.discard_form_draft(ws uuid, purpose text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.questionnaires q where q.workspace_id = ws and q.purpose = discard_form_draft.purpose and q.status = 'draft';
end $$;
revoke all on function public.discard_form_draft(uuid, text) from public;
grant execute on function public.discard_form_draft(uuid, text) to authenticated;
create or replace function public.discard_checkin_form_draft(ws uuid)
returns void language sql security definer set search_path = '' as $$ select public.discard_form_draft(ws, 'checkin') $$;

-- ---------- intake answers ----------
create table public.intake_submissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null unique,
  questionnaire_id uuid not null references public.questionnaires (id),
  submitted_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create table public.intake_answers (
  workspace_id uuid not null,
  submission_id uuid not null,
  questionnaire_id uuid not null,
  question_key text not null,
  option_key text,
  option_keys text[],
  num_value numeric,
  primary key (submission_id, question_key),
  check (num_nonnulls(option_key, option_keys, num_value) = 1),
  foreign key (workspace_id, submission_id) references public.intake_submissions (workspace_id, id) on delete cascade,
  foreign key (questionnaire_id, question_key) references public.questionnaire_questions (questionnaire_id, key),
  foreign key (questionnaire_id, question_key, option_key) references public.questionnaire_options (questionnaire_id, question_key, key)
);
alter table public.intake_submissions enable row level security;
alter table public.intake_answers enable row level security;
revoke all on public.intake_submissions, public.intake_answers from anon, authenticated;
grant select on public.intake_submissions, public.intake_answers to authenticated;
create policy owner_or_self_read on public.intake_submissions for select to authenticated
  using ((select app.is_owner(workspace_id)) or client_id = (select app.my_client(workspace_id)));
create policy via_submission on public.intake_answers for select to authenticated
  using (exists (select 1 from public.intake_submissions s where s.id = submission_id));

-- One answer checked against its question. Returns exactly one of the three values.
create function app.check_answer(q public.questionnaire_questions, v jsonb, out option_key text, out option_keys text[], out num_value numeric)
language plpgsql stable security definer set search_path = '' as $$
declare n numeric;
begin
  if q.kind in ('choice', 'yesno') then
    if jsonb_typeof(v) <> 'string' or not exists (select 1 from public.questionnaire_options o
         where o.questionnaire_id = q.questionnaire_id and o.question_key = q.key and o.key = v #>> '{}') then
      raise exception 'answers_invalid' using errcode = '22023';
    end if;
    option_key := v #>> '{}';
  elsif q.kind = 'multi' then
    if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) = 0
       or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'string' or not exists (
            select 1 from public.questionnaire_options o where o.questionnaire_id = q.questionnaire_id and o.question_key = q.key and o.key = e #>> '{}'))
       or (select count(distinct e) from jsonb_array_elements(v) e) <> jsonb_array_length(v) then
      raise exception 'answers_invalid' using errcode = '22023';
    end if;
    option_keys := array(select e #>> '{}' from jsonb_array_elements(v) e);
  else
    if jsonb_typeof(v) <> 'number' then raise exception 'answers_invalid' using errcode = '22023'; end if;
    n := (v #>> '{}')::numeric;
    if (q.kind = 'scale5' and (n not between 1 and 5 or n <> trunc(n)))
       or (q.kind = 'scale10' and (n not between 1 and 10 or n <> trunc(n)))
       or (q.kind = 'number' and n not between q.min_value and q.max_value) then
      raise exception 'value_out_of_range' using errcode = '22003';
    end if;
    num_value := n;
  end if;
end $$;
revoke all on function app.check_answer(public.questionnaire_questions, jsonb) from public, anon, authenticated;

create function public.submit_intake(ws uuid, answers jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); f uuid; sid uuid; qq public.questionnaire_questions; v jsonb; a record;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(answers) is distinct from 'object' then raise exception 'answers_invalid' using errcode = '22023'; end if;
  f := app.active_intake(ws);
  if exists (select 1 from jsonb_object_keys(answers) x (k)
             where not exists (select 1 from public.questionnaire_questions y where y.questionnaire_id = f and y.key = x.k)) then
    raise exception 'answers_invalid' using errcode = '22023';
  end if;
  insert into public.intake_submissions (workspace_id, client_id, questionnaire_id) values (ws, me, f) returning id into sid;
  for qq in select * from public.questionnaire_questions where questionnaire_id = f order by position loop
    v := answers -> qq.key;
    if v is null or v = 'null'::jsonb then
      if qq.required then raise exception 'answers_incomplete' using errcode = '22023'; end if;
      continue;
    end if;
    select * into a from app.check_answer(qq, v);
    insert into public.intake_answers (workspace_id, submission_id, questionnaire_id, question_key, option_key, option_keys, num_value)
      values (ws, sid, f, qq.key, a.option_key, a.option_keys, a.num_value);
  end loop;
  return sid;
exception when unique_violation then
  raise exception 'intake_already_sent' using errcode = 'P0001';
end $$;
revoke all on function public.submit_intake(uuid, jsonb) from public;
grant execute on function public.submit_intake(uuid, jsonb) to authenticated;

-- ---------- export includes intake ----------
alter function app.client_export(uuid) rename to client_export_v3;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v3(client) || jsonb_build_object(
    'intake', (select jsonb_build_object(
                 'submitted_at', s.submitted_at,
                 'answers', (select coalesce(jsonb_agg(jsonb_build_object(
                               'question', qq.prompt,
                               'answer', case when a.num_value is not null then to_jsonb(a.num_value)
                                              when a.option_keys is not null then (select to_jsonb(array_agg(o.label order by o.position))
                                                from public.questionnaire_options o where o.questionnaire_id = a.questionnaire_id
                                                 and o.question_key = a.question_key and o.key = any (a.option_keys))
                                              else (select to_jsonb(o.label) from public.questionnaire_options o where o.questionnaire_id = a.questionnaire_id
                                                 and o.question_key = a.question_key and o.key = a.option_key) end)
                               order by qq.position), '[]')
                             from public.intake_answers a
                             join public.questionnaire_questions qq on qq.questionnaire_id = a.questionnaire_id and qq.key = a.question_key
                             where a.submission_id = s.id))
               from public.intake_submissions s where s.client_id = client))
$$;
revoke all on function app.client_export(uuid) from public, anon, authenticated;
