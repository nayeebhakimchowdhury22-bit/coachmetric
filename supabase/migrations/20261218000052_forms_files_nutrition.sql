-- Custom forms, intake attachments, the nutrition switch and MyFitnessPal imports (Nayeeb, 29 Dec).
--   * a seventh answer type, free text (up to 1,000 characters), for check-ins, the intake and custom forms
--   * custom forms: a coach builds as many as they like, publishes them and sends them to chosen clients. A client
--     can only read a custom form that was sent to them, and always answers the version that was sent
--   * documents a coach attaches to the intake are emailed to the client when they finish it. The files live in a
--     private Storage bucket; the email job fetches them with links the client's own session made
--   * nutrition can be switched off for a whole business; nothing already logged is deleted
--   * a client's MyFitnessPal export (their food diary by day and meal) can be uploaded by them or their coach
-- Additive: run it BEFORE the matching app version goes live. The app running now carries on as it is.

-- ==================== free text ====================
alter table public.questionnaire_questions drop constraint questionnaire_questions_kind_check;
alter table public.questionnaire_questions add constraint questionnaire_questions_kind_check
  check (kind in ('choice', 'multi', 'yesno', 'scale5', 'scale10', 'number', 'text'));
alter table public.checkin_answers add column text_value text check (char_length(text_value) between 1 and 1000);
alter table public.checkin_answers drop constraint checkin_answers_one_value;
alter table public.checkin_answers add constraint checkin_answers_one_value check (num_nonnulls(option_key, option_keys, num_value, text_value) = 1);
alter table public.intake_answers add column text_value text check (char_length(text_value) between 1 and 1000);
alter table public.intake_answers drop constraint intake_answers_check;
alter table public.intake_answers add constraint intake_answers_one_value check (num_nonnulls(option_key, option_keys, num_value, text_value) = 1);

-- One answer checked against its question. Returns exactly one of the four values.
drop function app.check_answer(public.questionnaire_questions, jsonb);
create function app.check_answer(q public.questionnaire_questions, v jsonb, out option_key text, out option_keys text[], out num_value numeric, out text_value text)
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
  elsif q.kind = 'text' then
    if jsonb_typeof(v) <> 'string' then raise exception 'answers_invalid' using errcode = '22023'; end if;
    text_value := btrim(v #>> '{}', E' \t\r\n');
    if char_length(text_value) not between 1 and 1000 then raise exception 'answer_too_long' using errcode = 'P0001'; end if;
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

-- A whole set of answers checked against one form: one row per question answered. Unknown questions, missing required
-- ones and values that don't fit stop it. A blank free-text answer counts as not answered.
create function app.check_answers(f uuid, answers jsonb)
returns table (question_key text, option_key text, option_keys text[], num_value numeric, text_value text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare qq public.questionnaire_questions; v jsonb; a record;
begin
  if jsonb_typeof(answers) is distinct from 'object' or exists (select 1 from jsonb_object_keys(answers) x (k)
       where not exists (select 1 from public.questionnaire_questions y where y.questionnaire_id = f and y.key = x.k)) then
    raise exception 'answers_invalid' using errcode = '22023';
  end if;
  for qq in select * from public.questionnaire_questions y where y.questionnaire_id = f order by y.position loop
    v := answers -> qq.key;
    if v is null or v = 'null'::jsonb
       or (qq.kind = 'text' and jsonb_typeof(v) = 'string' and btrim(v #>> '{}', E' \t\r\n') = '') then
      if qq.required then raise exception 'answers_incomplete' using errcode = '22023'; end if;
      continue;
    end if;
    select * into a from app.check_answer(qq, v);
    question_key := qq.key; option_key := a.option_key; option_keys := a.option_keys; num_value := a.num_value; text_value := a.text_value;
    return next;
  end loop;
end $$;
revoke all on function app.check_answers(uuid, jsonb) from public, anon, authenticated;

-- As before (0040), with free text.
create or replace function public.submit_weekly_checkin(ws uuid, week date, answers jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); q uuid; cid uuid; owner_mid uuid;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if extract(isodow from week) <> 1 then raise exception 'week_must_start_monday' using errcode = '22023'; end if;
  -- Opens on the Monday after the week, or a day earlier for clients whose check-in day is Sunday.
  if week > app.latest_checkin_week(app.local_today(ws), (select checkin_day from public.client_profiles where id = me))
     or week < app.local_today(ws) - 35 then
    raise exception 'week_out_of_window' using errcode = '22008';
  end if;
  if jsonb_typeof(answers) is distinct from 'object' then raise exception 'answers_invalid' using errcode = '22023'; end if;
  q := app.active_form(ws);
  insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start)
  values (ws, me, q, week) returning id into cid;
  insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_key, option_keys, num_value, text_value)
    select ws, cid, q, a.question_key, a.option_key, a.option_keys, a.num_value, a.text_value from app.check_answers(q, answers) a;

  select id into owner_mid from public.memberships where workspace_id = ws and role = 'owner' and status = 'active';
  if owner_mid is not null then
    insert into public.notifications (workspace_id, recipient_id, kind) values (ws, owner_mid, 'checkin_submitted');
  end if;
  return cid;
exception when unique_violation then
  raise exception 'already_submitted' using errcode = '23505';
end $$;

-- ==================== custom forms ====================
create table public.forms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (workspace_id, id)
);
alter table public.forms enable row level security;
revoke all on public.forms from public, anon, authenticated;
grant select on public.forms to authenticated;
create policy owner_read on public.forms for select to authenticated using (workspace_id in (select app.owned_workspaces()));

alter table public.questionnaires add column form_id uuid;
alter table public.questionnaires add constraint questionnaires_form_fkey
  foreign key (workspace_id, form_id) references public.forms (workspace_id, id) on delete cascade;
alter table public.questionnaires drop constraint questionnaires_purpose_check;
alter table public.questionnaires add constraint questionnaires_purpose_check check (purpose in ('checkin', 'intake', 'custom'));
alter table public.questionnaires add constraint questionnaires_form_when_custom check ((purpose = 'custom') = (form_id is not null));
alter table public.questionnaires drop constraint questionnaires_ws_purpose_version;
alter table public.questionnaires add constraint questionnaires_ws_purpose_version unique nulls not distinct (workspace_id, purpose, form_id, version);
drop index public.questionnaires_one_draft;
create unique index questionnaires_one_draft on public.questionnaires (workspace_id, purpose, form_id) nulls not distinct where status = 'draft';
create index questionnaires_form on public.questionnaires (workspace_id, form_id);

-- One form sent to one client. The version is fixed when it is sent.
create table public.form_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  form_id uuid not null,
  questionnaire_id uuid not null references public.questionnaires (id),
  sent_at timestamptz not null default now(),
  answered_at timestamptz,
  unique (workspace_id, id),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade,
  foreign key (workspace_id, form_id) references public.forms (workspace_id, id) on delete cascade
);
create unique index form_requests_one_open on public.form_requests (client_id, form_id) where answered_at is null;
create index form_requests_client on public.form_requests (workspace_id, client_id, sent_at desc);
create index form_requests_form on public.form_requests (workspace_id, form_id, sent_at desc);
create index form_requests_version on public.form_requests (questionnaire_id);
create table public.form_answers (
  workspace_id uuid not null,
  request_id uuid not null,
  questionnaire_id uuid not null,
  question_key text not null,
  option_key text,
  option_keys text[],
  num_value numeric,
  text_value text check (char_length(text_value) between 1 and 1000),
  primary key (request_id, question_key),
  constraint form_answers_one_value check (num_nonnulls(option_key, option_keys, num_value, text_value) = 1),
  foreign key (workspace_id, request_id) references public.form_requests (workspace_id, id) on delete cascade,
  foreign key (questionnaire_id, question_key) references public.questionnaire_questions (questionnaire_id, key),
  foreign key (questionnaire_id, question_key, option_key) references public.questionnaire_options (questionnaire_id, question_key, key)
);
create index form_answers_question on public.form_answers (questionnaire_id, question_key, option_key);
create index form_answers_request on public.form_answers (workspace_id, request_id);
alter table public.form_requests enable row level security;
alter table public.form_answers enable row level security;
revoke all on public.form_requests, public.form_answers from public, anon, authenticated;
grant select on public.form_requests, public.form_answers to authenticated;
create policy owner_or_self_read on public.form_requests for select to authenticated using (
  workspace_id in (select app.owned_workspaces())
  or (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r));
create policy via_request on public.form_answers for select to authenticated
  using (exists (select 1 from public.form_requests s where s.id = request_id));

-- Check-in and intake forms as before; a custom form only for the owner and the clients it was sent to.
create or replace function app.can_read_form(q uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.questionnaires f where f.id = q and (
    f.workspace_id is null
    or (f.status <> 'draft' and f.purpose <> 'custom' and app.membership_id(f.workspace_id, array['owner', 'client']::public.member_role[]) is not null)
    or (f.purpose = 'custom' and exists (select 1 from public.form_requests r where r.questionnaire_id = f.id and r.client_id = app.my_client(f.workspace_id)))
    or app.is_owner(f.workspace_id)))
$$;

-- Saves a draft, replacing its questions. As before, plus the free-text type and which custom form it belongs to.
drop function app.save_form_impl(uuid, text, jsonb);
create function app.save_form_impl(ws uuid, purp text, form uuid, form_name text, questions jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare d uuid; q jsonb; i int := 0; k text; kind text; used text[] := '{}'; opts jsonb;
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('form:' || ws, 300, 3600);
  form_name := btrim(coalesce(form_name, ''));
  if char_length(form_name) not between 1 and 60 then raise exception 'form_name_invalid' using errcode = 'P0001'; end if;
  if jsonb_typeof(questions) is distinct from 'array' or jsonb_array_length(questions) not between 1 and 15 then
    raise exception 'form_questions_invalid' using errcode = 'P0001';
  end if;

  select x.id into d from public.questionnaires x
    where x.workspace_id = ws and x.purpose = purp and x.form_id is not distinct from form and x.status = 'draft' for update;
  if d is null then
    insert into public.questionnaires (workspace_id, name, status, version, published_at, purpose, form_id)
      values (ws, form_name, 'draft', null, null, purp, form) returning id into d;
  else
    update public.questionnaires set name = form_name where id = d;
    delete from public.questionnaire_questions where questionnaire_id = d;
  end if;

  for q in select value from jsonb_array_elements(questions) loop
    i := i + 1;
    kind := q ->> 'kind';
    k := coalesce(nullif(q ->> 'key', ''), 'q_' || chr(96 + i));
    if jsonb_typeof(q) <> 'object' or kind is null or kind not in ('choice', 'multi', 'yesno', 'scale5', 'scale10', 'number', 'text')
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
revoke all on function app.save_form_impl(uuid, text, uuid, text, jsonb) from public, anon, authenticated;

create function app.publish_form_impl(ws uuid, purp text, form uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare d uuid; v integer;
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select q.id into d from public.questionnaires q
    where q.workspace_id = ws and q.purpose = purp and q.form_id is not distinct from form and q.status = 'draft' for update;
  if d is null then raise exception 'form_no_draft' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('form:' || ws || ':' || purp || coalesce(':' || form, '')));
  select coalesce(max(q.version), 0) + 1 into v from public.questionnaires q where q.workspace_id = ws and q.purpose = purp and q.form_id is not distinct from form;
  update public.questionnaires q set status = 'retired' where q.workspace_id = ws and q.purpose = purp and q.form_id is not distinct from form and q.status = 'published';
  update public.questionnaires set status = 'published', version = v, published_at = now() where id = d;
  perform app.write_audit(ws, 'publish', 'questionnaires', d::text);
  return v;
end $$;
revoke all on function app.publish_form_impl(uuid, text, uuid) from public, anon, authenticated;

-- The check-in and intake functions keep their names and behaviour.
create or replace function public.save_form(ws uuid, purpose text, form_name text, questions jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if purpose is null or purpose not in ('checkin', 'intake') then raise exception 'form_questions_invalid' using errcode = 'P0001'; end if;
  return app.save_form_impl(ws, purpose, null, form_name, questions);
end $$;
create or replace function public.publish_form(ws uuid, purpose text)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if purpose is null or purpose not in ('checkin', 'intake') then raise exception 'form_no_draft' using errcode = 'P0001'; end if;
  return app.publish_form_impl(ws, purpose, null);
end $$;
create or replace function public.discard_form_draft(ws uuid, purpose text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.questionnaires q where q.workspace_id = ws and q.purpose = discard_form_draft.purpose and q.form_id is null and q.status = 'draft';
end $$;

-- Saves a custom form's draft. With no form id it starts a new form. Returns the form's id.
create function public.save_custom_form(ws uuid, form uuid, form_name text, questions jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare f uuid := form; nm text := btrim(coalesce(form_name, ''));
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(nm) not between 1 and 60 then raise exception 'form_name_invalid' using errcode = 'P0001'; end if;
  if f is null then
    perform pg_advisory_xact_lock(hashtext('forms:' || ws));
    if (select count(*) from public.forms x where x.workspace_id = ws and x.archived_at is null) >= 50 then
      raise exception 'form_limit' using errcode = 'P0001';
    end if;
    insert into public.forms (workspace_id, name) values (ws, nm) returning id into f;
  else
    update public.forms x set name = nm where x.id = f and x.workspace_id = ws and x.archived_at is null;
    if not found then raise exception 'form_missing' using errcode = 'P0001'; end if;
  end if;
  perform app.save_form_impl(ws, 'custom', f, nm, questions);
  return f;
end $$;

create function public.publish_custom_form(ws uuid, form uuid)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if form is null or not exists (select 1 from public.forms x where x.id = form and x.workspace_id = ws and x.archived_at is null and app.is_owner(ws)) then
    raise exception 'form_missing' using errcode = 'P0001';
  end if;
  return app.publish_form_impl(ws, 'custom', form);
end $$;

-- Drops the draft. A form that was never published goes with it. Returns whether the form is still there.
create function public.discard_custom_draft(ws uuid, form uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare live public.questionnaires;
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.questionnaires q where q.workspace_id = ws and q.form_id = form and q.status = 'draft';
  select * into live from public.questionnaires q where q.workspace_id = ws and q.form_id = form and q.status = 'published';
  if live.id is null then
    delete from public.forms f where f.workspace_id = ws and f.id = form;
    return false;
  end if;
  update public.forms f set name = live.name where f.workspace_id = ws and f.id = form;
  return true;
end $$;

-- Takes a form away: it can't be sent again and unanswered requests are withdrawn. Answers already given stay.
create function public.archive_custom_form(ws uuid, form uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.forms f set archived_at = now() where f.workspace_id = ws and f.id = form and f.archived_at is null;
  if not found then raise exception 'form_missing' using errcode = 'P0001'; end if;
  delete from public.form_requests r where r.workspace_id = ws and r.form_id = form and r.answered_at is null;
  delete from public.questionnaires q where q.workspace_id = ws and q.form_id = form and q.status = 'draft';
  perform app.write_audit(ws, 'archive', 'forms', form::text);
end $$;

-- Sends the live version to some clients (1 to 500). Clients still answering this form are skipped, so pressing Send
-- twice does nothing more. Returns how many it went to.
create function public.send_custom_form(ws uuid, form uuid, clients uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare f uuid; r record; n integer := 0; mid uuid; uid uuid;
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('formsend:' || ws, 60, 3600);
  if clients is null or cardinality(clients) not between 1 and 500
     or exists (select 1 from unnest(clients) c where not exists (
       select 1 from public.client_profiles cp where cp.id = c and cp.workspace_id = ws and cp.archived_at is null)) then
    raise exception 'form_clients_invalid' using errcode = 'P0001';
  end if;
  select q.id into f from public.questionnaires q join public.forms x on x.id = q.form_id and x.archived_at is null
    where q.workspace_id = ws and q.form_id = form and q.status = 'published';
  if f is null then raise exception 'form_not_published' using errcode = 'P0001'; end if;
  for r in
    insert into public.form_requests (workspace_id, client_id, form_id, questionnaire_id)
      select ws, c, form, f from (select distinct unnest(clients)) x (c)
    on conflict (client_id, form_id) where answered_at is null do nothing
    returning id, client_id
  loop
    n := n + 1;
    select m.id, m.user_id into mid, uid from public.client_profiles cp join public.memberships m on m.id = cp.membership_id where cp.id = r.client_id;
    perform app.notify(ws, mid, 'form_sent', 'form:' || r.id, r.client_id, r.id);
    if uid is not null and app.control_on('email') and app.wants_updates(uid) then
      insert into public.email_outbox (user_id, workspace_id, kind, occurrence, subject_id)
        values (uid, ws, 'form_sent', app.local_today(ws), r.id) on conflict do nothing;
    end if;
  end loop;
  if n > 0 then perform app.write_audit(ws, 'send', 'forms', form::text); end if;
  return n;
end $$;

-- Withdraws a form a client hasn't answered yet.
create function public.withdraw_form(request uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.form_requests r where r.id = request and r.answered_at is null and app.is_owner(r.workspace_id);
  if not found then raise exception 'form_closed' using errcode = 'P0001'; end if;
end $$;

create function public.submit_custom_form(ws uuid, request uuid, answers jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); r public.form_requests;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.form_requests x where x.id = request and x.workspace_id = ws and x.client_id = me for update;
  if r.id is null then raise exception 'form_closed' using errcode = 'P0001'; end if;
  if r.answered_at is not null then raise exception 'form_already_sent' using errcode = 'P0001'; end if;
  insert into public.form_answers (workspace_id, request_id, questionnaire_id, question_key, option_key, option_keys, num_value, text_value)
    select ws, r.id, r.questionnaire_id, a.question_key, a.option_key, a.option_keys, a.num_value, a.text_value from app.check_answers(r.questionnaire_id, answers) a;
  update public.form_requests set answered_at = now() where id = r.id;
  perform app.notify(ws, app.owner_membership(ws), 'form_answered', 'formdone:' || r.id, me, r.id);
end $$;
revoke all on function public.save_custom_form(uuid, uuid, text, jsonb), public.publish_custom_form(uuid, uuid), public.discard_custom_draft(uuid, uuid),
  public.archive_custom_form(uuid, uuid), public.send_custom_form(uuid, uuid, uuid[]), public.withdraw_form(uuid), public.submit_custom_form(uuid, uuid, jsonb) from public, anon;
grant execute on function public.save_custom_form(uuid, uuid, text, jsonb), public.publish_custom_form(uuid, uuid), public.discard_custom_draft(uuid, uuid),
  public.archive_custom_form(uuid, uuid), public.send_custom_form(uuid, uuid, uuid[]), public.withdraw_form(uuid), public.submit_custom_form(uuid, uuid, jsonb) to authenticated;

-- ---------- alerts ----------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'checkin_submitted', 'skip_requested', 'rights_requested', 'client_joined', 'intake_completed', 'form_answered',
  'feedback_sent', 'programme_assigned', 'board_posted', 'reminder', 'message_received', 'form_sent'));
create or replace function public.set_alert_mute(ws uuid, p_kind text, muted boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  select * into m from public.memberships where id = app.membership_id(ws, array['owner', 'client']::public.member_role[]);
  if m.id is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if muted is null or not (
       (m.role = 'owner' and p_kind in ('checkin_submitted', 'skip_requested', 'rights_requested', 'client_joined', 'intake_completed', 'message_received', 'form_answered'))
    or (m.role = 'client' and p_kind in ('feedback_sent', 'programme_assigned', 'board_posted', 'message_received', 'form_sent'))) then
    raise exception 'alert_kind_invalid' using errcode = 'P0001';
  end if;
  if muted then
    insert into public.notification_mutes (membership_id, kind) values (m.id, p_kind) on conflict do nothing;
  else
    delete from public.notification_mutes where membership_id = m.id and kind = p_kind;
  end if;
end $$;

-- ==================== intake attachments ====================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('intake-files', 'intake-files', false, 10485760, array['application/pdf', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'text/plain', 'text/csv', 'image/png', 'image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table public.intake_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(name) between 3 and 120 and name !~ '[/\\[:cntrl:]]'),
  object_path text not null unique,
  mime text not null,
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  status text not null default 'uploading' check (status in ('uploading', 'ready')),
  created_at timestamptz not null default now()
);
create index intake_files_ws on public.intake_files (workspace_id, created_at);
-- Which documents a client was given when they finished: later changes to the list never reach back.
alter table public.intake_submissions add column file_ids uuid[] not null default '{}';
-- Short-lived download links for the email job, made by the client's own session. Nobody can read them.
create table public.intake_file_links (
  submission_id uuid not null references public.intake_submissions (id) on delete cascade,
  file_id uuid not null references public.intake_files (id) on delete cascade,
  token text not null check (char_length(token) between 10 and 4000),
  created_at timestamptz not null default now(),
  primary key (submission_id, file_id)
);
create index intake_file_links_file on public.intake_file_links (file_id);
alter table public.intake_files enable row level security;
alter table public.intake_file_links enable row level security;
revoke all on public.intake_files, public.intake_file_links from public, anon, authenticated;
grant select on public.intake_files to authenticated;

create function app.intake_file_mine(file uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.intake_files f join public.intake_submissions s on s.workspace_id = f.workspace_id
                  where f.id = file and f.status = 'ready' and f.id = any (s.file_ids) and s.client_id = app.my_client(f.workspace_id))
$$;
create policy owner_or_given_read on public.intake_files for select to authenticated
  using (workspace_id in (select app.owned_workspaces()) or app.intake_file_mine(id));

create function app.intake_upload_allowed(path text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.intake_files f where f.object_path = path and f.status = 'uploading'
                    and f.created_at > now() - interval '2 hours' and app.is_owner(f.workspace_id))
$$;
create function app.intake_read_allowed(path text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.intake_files f where f.object_path = path and (app.is_owner(f.workspace_id) or app.intake_file_mine(f.id)))
$$;
create function app.intake_delete_allowed(path text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.intake_files f where f.object_path = path and app.is_owner(f.workspace_id))
$$;
revoke all on function app.intake_file_mine(uuid), app.intake_upload_allowed(text), app.intake_read_allowed(text), app.intake_delete_allowed(text) from public, anon;
grant execute on function app.intake_file_mine(uuid), app.intake_upload_allowed(text), app.intake_read_allowed(text), app.intake_delete_allowed(text) to authenticated;
create policy intake_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'intake-files' and app.intake_upload_allowed(name));
create policy intake_files_select on storage.objects for select to authenticated
  using (bucket_id = 'intake-files' and app.intake_read_allowed(name));
create policy intake_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'intake-files' and app.intake_delete_allowed(name));

-- Starts an upload. Up to 5 documents, 10 MB each and 15 MB together, so the email stays small enough to arrive.
create function public.begin_intake_file(ws uuid, p_name text, p_mime text, p_size bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare fid uuid := gen_random_uuid(); path text; nm text := btrim(coalesce(p_name, '')); n integer; total bigint;
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('intakefile:' || ws, 40, 3600);
  if char_length(nm) not between 3 and 120 or nm ~ '[/\\[:cntrl:]]' or p_size is null or p_size not between 1 and 10485760
     or not exists (select 1 from storage.buckets b where b.id = 'intake-files' and p_mime = any (b.allowed_mime_types)) then
    raise exception 'file_invalid' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('intakefile:' || ws));
  -- An upload that never arrived leaves nothing behind.
  delete from public.intake_files f where f.workspace_id = ws and f.status = 'uploading' and f.created_at < now() - interval '10 minutes'
    and not exists (select 1 from storage.objects o where o.bucket_id = 'intake-files' and o.name = f.object_path);
  select count(*), coalesce(sum(f.size_bytes), 0) into n, total from public.intake_files f where f.workspace_id = ws;
  if n >= 5 or total + p_size > 15728640 then raise exception 'file_limit' using errcode = 'P0001'; end if;
  path := ws || '/' || fid;
  insert into public.intake_files (id, workspace_id, name, object_path, mime, size_bytes) values (fid, ws, nm, path, p_mime, p_size);
  return jsonb_build_object('id', fid, 'path', path);
end $$;

create function public.finish_intake_file(file uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.intake_files; o record; sz bigint;
begin
  select * into f from public.intake_files where id = file;
  if f.id is null or not app.is_owner(f.workspace_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if f.status = 'ready' then return; end if;
  select metadata into o from storage.objects where bucket_id = 'intake-files' and name = f.object_path;
  if not found then raise exception 'file_missing' using errcode = 'P0001'; end if;
  sz := nullif(o.metadata ->> 'size', '')::bigint;
  -- The size must be the one that was counted against the limits.
  if sz is distinct from f.size_bytes or split_part(coalesce(o.metadata ->> 'mimetype', ''), ';', 1) <> f.mime then
    raise exception 'file_invalid' using errcode = 'P0001';
  end if;
  update public.intake_files set status = 'ready' where id = f.id;
  perform app.write_audit(f.workspace_id, 'add', 'intake_files', f.id::text);
end $$;

-- Forgets a document once Storage no longer has its file (the app removes the file first).
create function public.remove_intake_file(file uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.intake_files;
begin
  select * into f from public.intake_files where id = file;
  if f.id is null or not app.is_owner(f.workspace_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if exists (select 1 from storage.objects o where o.bucket_id = 'intake-files' and o.name = f.object_path) then
    raise exception 'file_still_there' using errcode = 'P0001';
  end if;
  delete from public.intake_files where id = f.id;
  perform app.write_audit(f.workspace_id, 'remove', 'intake_files', f.id::text);
end $$;

-- As before (0015), with free text, and it queues the documents email.
create or replace function public.submit_intake(ws uuid, answers jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); f uuid; sid uuid; files uuid[];
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(answers) is distinct from 'object' then raise exception 'answers_invalid' using errcode = '22023'; end if;
  f := app.active_intake(ws);
  files := array(select x.id from public.intake_files x where x.workspace_id = ws and x.status = 'ready' order by x.created_at, x.id);
  insert into public.intake_submissions (workspace_id, client_id, questionnaire_id, file_ids) values (ws, me, f, files) returning id into sid;
  insert into public.intake_answers (workspace_id, submission_id, questionnaire_id, question_key, option_key, option_keys, num_value, text_value)
    select ws, sid, f, a.question_key, a.option_key, a.option_keys, a.num_value, a.text_value from app.check_answers(f, answers) a;
  if cardinality(files) > 0 and app.control_on('email') then
    -- Half a minute's grace, so the links the job needs are there before it looks.
    insert into public.email_outbox (user_id, workspace_id, kind, occurrence, subject_id, next_attempt_at)
      values (auth.uid(), ws, 'intake_files', app.local_today(ws), sid, now() + interval '30 seconds') on conflict do nothing;
  end if;
  return sid;
exception when unique_violation then
  raise exception 'intake_already_sent' using errcode = 'P0001';
end $$;

-- The client's session hands over the links it made: {"<file id>": "<token>"}. Only for documents they were given.
create function public.save_intake_links(ws uuid, links jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare s public.intake_submissions; n integer;
begin
  select * into s from public.intake_submissions x where x.workspace_id = ws and x.client_id = app.my_active_client(ws);
  if s.id is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(links) is distinct from 'object' then raise exception 'answers_invalid' using errcode = '22023'; end if;
  delete from public.intake_file_links l where l.created_at < now() - interval '8 days';
  insert into public.intake_file_links (submission_id, file_id, token)
    select s.id, f.id, links ->> f.id::text from public.intake_files f
     where f.workspace_id = ws and f.id = any (s.file_ids) and links ->> f.id::text ~ '^[A-Za-z0-9._~-]+$' and char_length(links ->> f.id::text) between 10 and 4000
    on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.begin_intake_file(uuid, text, text, bigint), public.finish_intake_file(uuid), public.remove_intake_file(uuid), public.save_intake_links(uuid, jsonb) from public, anon;
grant execute on function public.begin_intake_file(uuid, text, text, bigint), public.finish_intake_file(uuid), public.remove_intake_file(uuid), public.save_intake_links(uuid, jsonb) to authenticated;

-- ---------- the two new emails ----------
alter table public.email_outbox drop constraint email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('checkin_reminder', 'coach_missed_checkins', 'daily_reminder', 'message_received', 'checkin_reviewed',
                  'board_post', 'board_guide', 'board_event', 'board_poll', 'plan_changed', 'form_sent', 'intake_files'));

-- As before, except that switching updates off also leaves the documents a client is waiting for.
create or replace function public.set_email_updates(on_off boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or on_off is null then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.email_preferences (user_id, updates, updated_at) values (uid, on_off, now())
    on conflict (user_id) do update set updates = excluded.updates, updated_at = now();
  if not on_off then
    update public.email_outbox set status = 'cancelled', updated_at = now()
      where user_id = uid and status in ('queued', 'failed') and subject_id is not null and kind not in ('plan_changed', 'intake_files');
  end if;
end $$;
create or replace function public.job_stop_emails(token text, person uuid, what text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  if what is null or what not in ('updates', 'reminders') then raise exception 'invalid' using errcode = '22023'; end if;
  -- The account may have been deleted since the email went out.
  if not exists (select 1 from auth.users u where u.id = person) then return; end if;
  if what = 'updates' then
    insert into public.email_preferences (user_id, updates, updated_at) values (person, false, now())
      on conflict (user_id) do update set updates = false, updated_at = now();
    update public.email_outbox set status = 'cancelled', updated_at = now()
      where user_id = person and status in ('queued', 'failed') and subject_id is not null and kind not in ('plan_changed', 'intake_files');
  else
    -- Mail apps may repeat the request: only a real change goes in the consent history.
    if coalesce((select p.reminders from public.email_preferences p where p.user_id = person), true) then
      insert into public.consent_events (workspace_id, client_id, purpose, notice_version, granted)
        select cp.workspace_id, cp.id, 'reminders', 'email-unsubscribe', false
        from public.client_profiles cp
        join public.memberships m on m.id = cp.membership_id
        where m.user_id = person and m.status = 'active' and cp.archived_at is null;
    end if;
    insert into public.email_preferences (user_id, reminders, updated_at) values (person, false, now())
      on conflict (user_id) do update set reminders = false, updated_at = now();
    update public.email_outbox set status = 'cancelled', updated_at = now()
      where user_id = person and status in ('queued', 'failed') and subject_id is null;
  end if;
end $$;

-- As before (0048) for every other kind; the two new ones are decided here.
alter function app.still_due(public.email_outbox) rename to still_due_v1;
create function app.still_due(o public.email_outbox)
returns boolean language sql stable security definer set search_path = '' as $$
  select case o.kind
    -- Still unanswered, and the person still wants updates.
    when 'form_sent' then app.control_on('email') and app.wants_updates(o.user_id) and exists (
      select 1 from public.form_requests r
        join public.client_profiles cp on cp.id = r.client_id and cp.archived_at is null
        join public.workspaces w on w.id = r.workspace_id and w.status = 'active'
        join public.memberships m on m.id = cp.membership_id and m.user_id = o.user_id and m.status = 'active'
        where r.id = o.subject_id and r.answered_at is null)
    -- Asked for by finishing the intake, so the updates switch doesn't stop it. A bounce does.
    when 'intake_files' then app.control_on('email')
      and not exists (select 1 from public.email_suppressions s where s.user_id = o.user_id)
      and exists (
        select 1 from public.intake_submissions s
          join public.client_profiles cp on cp.id = s.client_id and cp.archived_at is null
          join public.workspaces w on w.id = s.workspace_id and w.status = 'active'
          join public.memberships m on m.id = cp.membership_id and m.user_id = o.user_id and m.status = 'active'
          where s.id = o.subject_id
            and exists (select 1 from public.intake_files f where f.id = any (s.file_ids) and f.status = 'ready'))
    else app.still_due_v1(o) end
$$;
revoke all on function app.still_due_v1(public.email_outbox), app.still_due(public.email_outbox) from public, anon, authenticated;

-- As before (0050), and also hands out the documents for an intake email.
drop function public.job_claim_emails(text, integer);
create function public.job_claim_emails(token text, max_rows integer default 50)
returns table (outbox_id uuid, email text, kind text, attempts smallint, workspace_id uuid, to_coach boolean, business text, plan jsonb, person uuid, subject uuid, files jsonb)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare o public.email_outbox;
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  for o in
    select * from public.email_outbox e
    where (e.status in ('queued', 'failed') and e.next_attempt_at <= now())
       or (e.status = 'sending' and e.updated_at < now() - interval '15 minutes')
    order by e.next_attempt_at
    limit least(greatest(coalesce(max_rows, 50), 1), 200)
    for update skip locked
  loop
    if not app.still_due(o) then
      update public.email_outbox set status = 'cancelled', updated_at = now() where id = o.id;
      continue;
    end if;
    update public.email_outbox set status = 'sending', attempts = o.attempts + 1, updated_at = now()
      where id = o.id;
    outbox_id := o.id; kind := o.kind; attempts := o.attempts + 1; workspace_id := o.workspace_id; person := o.user_id;
    subject := case when o.kind = 'form_sent' then o.subject_id end;
    email := (select u.email from auth.users u where u.id = o.user_id);
    to_coach := exists (select 1 from public.memberships m where m.workspace_id = o.workspace_id and m.user_id = o.user_id
                          and m.role = 'owner' and m.status = 'active');
    business := case when o.subject_id is not null and not to_coach then
      (select coalesce(nullif(btrim(w.business_name), ''), w.name) from public.workspaces w where w.id = o.workspace_id) end;
    plan := case when o.kind = 'plan_changed' then
      (select jsonb_build_object('from', f.name, 'to', t.name, 'pence', t.monthly_price_pence, 'places', t.client_places,
                                 'up', t.client_places > f.client_places,
                                 'clients', (select count(*) from public.client_profiles c where c.workspace_id = o.workspace_id and c.archived_at is null))
         from public.plans f, public.plans t where f.code = o.plan_from and t.code = o.plan_to) end;
    files := case when o.kind = 'intake_files' then
      (select jsonb_agg(jsonb_build_object('name', f.name, 'mime', f.mime, 'size', f.size_bytes, 'path', f.object_path, 'token', l.token) order by f.created_at, f.id)
         from public.intake_submissions s join public.intake_files f on f.id = any (s.file_ids) and f.status = 'ready'
         left join public.intake_file_links l on l.submission_id = s.id and l.file_id = f.id
        where s.id = o.subject_id) end;
    return next;
  end loop;
end $$;
revoke all on function public.job_claim_emails(text, integer) from public;
grant execute on function public.job_claim_emails(text, integer) to anon, authenticated;

-- ==================== nutrition on or off ====================
alter table public.workspaces add column nutrition_on boolean not null default true;
create function public.set_nutrition(ws uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_on is null or not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.workspaces w set nutrition_on = p_on, updated_at = now() where w.id = ws and w.nutrition_on is distinct from p_on;
  if found then perform app.write_audit(ws, case when p_on then 'nutrition_on' else 'nutrition_off' end, 'workspace', ws::text); end if;
end $$;
revoke all on function public.set_nutrition(uuid, boolean) from public, anon;
grant execute on function public.set_nutrition(uuid, boolean) to authenticated;

-- ==================== MyFitnessPal ====================
-- One row per client, day and meal from their MyFitnessPal food diary export. A day imported again is replaced.
create table public.nutrition_imports (
  workspace_id uuid not null,
  client_id uuid not null,
  local_date date not null,
  meal text not null check (char_length(meal) between 1 and 60),
  kcal numeric(7, 1) check (kcal between 0 and 20000),
  protein_g numeric(6, 1) check (protein_g between 0 and 2000),
  carbs_g numeric(6, 1) check (carbs_g between 0 and 3000),
  fat_g numeric(6, 1) check (fat_g between 0 and 2000),
  imported_at timestamptz not null default now(),
  by_coach boolean not null,
  primary key (client_id, local_date, meal),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create index nutrition_imports_ws on public.nutrition_imports (workspace_id, local_date);
create index nutrition_imports_client on public.nutrition_imports (workspace_id, client_id);
alter table public.nutrition_imports enable row level security;
revoke all on public.nutrition_imports from public, anon, authenticated;
grant select on public.nutrition_imports to authenticated;
create policy owner_or_self_read on public.nutrition_imports for select to authenticated using (
  workspace_id in (select app.owned_workspaces())
  or (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r));

-- rows: [{"date", "meal", "kcal", "protein_g", "carbs_g", "fat_g"}], up to 2,500 at a time, from the last 400 days.
-- The coach names the client; a client can only import their own. Returns the number of days saved.
create function public.import_nutrition(ws uuid, client uuid, items jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare coach boolean := app.is_owner(ws); target uuid; today date := app.local_today(ws); n integer;
begin
  target := case when coach then (select cp.id from public.client_profiles cp where cp.id = client and cp.workspace_id = ws and cp.archived_at is null)
                 else app.my_active_client(ws) end;
  if target is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('nutritionimport:' || target, 60, 3600);
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 2500 then
    raise exception 'import_file_invalid' using errcode = 'P0001';
  end if;
  begin
    delete from public.nutrition_imports i where i.client_id = target
      and i.local_date in (select (x ->> 'date')::date from jsonb_array_elements(items) x);
    insert into public.nutrition_imports (workspace_id, client_id, local_date, meal, kcal, protein_g, carbs_g, fat_g, by_coach)
      select ws, target, (x ->> 'date')::date, btrim(x ->> 'meal'), (x ->> 'kcal')::numeric, (x ->> 'protein_g')::numeric,
             (x ->> 'carbs_g')::numeric, (x ->> 'fat_g')::numeric, coach
        from jsonb_array_elements(items) x;
    if exists (select 1 from jsonb_array_elements(items) x where (x ->> 'date')::date not between today - 400 and today + 1) then
      raise exception 'out of range' using errcode = '22008';
    end if;
  exception when data_exception or integrity_constraint_violation then
    raise exception 'import_file_invalid' using errcode = 'P0001';
  end;
  select count(distinct x ->> 'date') into n from jsonb_array_elements(items) x;
  perform app.write_audit(ws, 'import', 'nutrition_imports', target::text);
  return n;
end $$;

create function public.clear_nutrition_import(ws uuid, client uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare target uuid := case when app.is_owner(ws) then client else app.my_active_client(ws) end;
begin
  if target is null then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.nutrition_imports i where i.client_id = target and i.workspace_id = ws;
  perform app.write_audit(ws, 'clear', 'nutrition_imports', target::text);
end $$;
revoke all on function public.import_nutrition(uuid, uuid, jsonb), public.clear_nutrition_import(uuid, uuid) from public, anon;
grant execute on function public.import_nutrition(uuid, uuid, jsonb), public.clear_nutrition_import(uuid, uuid) to authenticated;

-- ==================== downloads and AI ====================
-- The client's data download shows free-text answers, and AI assistance never receives them. These functions are long
-- and otherwise unchanged, so the one line is changed in place; if it isn't there exactly as expected, nothing is applied.
do $$
declare f record; d text; n integer := 0;
begin
  for f in select p.oid, pg_get_functiondef(p.oid) def from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname like 'client\_export%' loop
    if position('case when a.num_value is not null then to_jsonb(a.num_value)' in f.def) > 0 then
      execute replace(f.def, 'case when a.num_value is not null then to_jsonb(a.num_value)',
        'case when a.text_value is not null then to_jsonb(a.text_value) when a.num_value is not null then to_jsonb(a.num_value)');
      n := n + 1;
    end if;
  end loop;
  if n <> 2 then raise exception 'expected 2 export functions, found %', n; end if;
  d := pg_get_functiondef('app.ai_client_bundle_v1(uuid, date, date)'::regprocedure);
  if position('from public.checkin_answers a where a.checkin_id = c.id)' in d) = 0 then raise exception 'ai bundle not as expected'; end if;
  execute replace(d, 'from public.checkin_answers a where a.checkin_id = c.id)', 'from public.checkin_answers a where a.checkin_id = c.id and a.text_value is null)');
end $$;

alter function app.client_export(uuid) rename to client_export_v18;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v18(client) || jsonb_build_object(
    'forms', coalesce((select jsonb_agg(jsonb_build_object('form', q.name, 'sent_at', r.sent_at, 'answered_at', r.answered_at,
               'answers', (select coalesce(jsonb_agg(jsonb_build_object('question', qq.prompt,
                             'answer', case when a.text_value is not null then to_jsonb(a.text_value) when a.num_value is not null then to_jsonb(a.num_value)
                                            when a.option_keys is not null then (select to_jsonb(array_agg(o.label order by o.position))
                                              from public.questionnaire_options o where o.questionnaire_id = a.questionnaire_id
                                               and o.question_key = a.question_key and o.key = any (a.option_keys))
                                            else (select to_jsonb(o.label) from public.questionnaire_options o where o.questionnaire_id = a.questionnaire_id
                                               and o.question_key = a.question_key and o.key = a.option_key) end) order by qq.position), '[]')
                           from public.form_answers a join public.questionnaire_questions qq on qq.questionnaire_id = a.questionnaire_id and qq.key = a.question_key
                           where a.request_id = r.id)) order by r.sent_at)
               from public.form_requests r join public.questionnaires q on q.id = r.questionnaire_id where r.client_id = client), '[]'),
    'intake_documents', coalesce((select jsonb_agg(f.name order by f.created_at) from public.intake_submissions s join public.intake_files f on f.id = any (s.file_ids)
               where s.client_id = client), '[]'),
    'myfitnesspal', coalesce((select jsonb_agg(jsonb_build_object('date', i.local_date, 'meal', i.meal, 'kcal', i.kcal, 'protein_g', i.protein_g,
               'carbs_g', i.carbs_g, 'fat_g', i.fat_g, 'imported_at', i.imported_at) order by i.local_date, i.meal)
               from public.nutrition_imports i where i.client_id = client), '[]'))
$$;
revoke all on function app.client_export_v18(uuid), app.client_export(uuid) from public, anon, authenticated;
