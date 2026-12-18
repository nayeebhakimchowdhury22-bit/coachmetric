-- CM08 review workspace (alignment spec, phase 1).
--   * saved review drafts with a revision number, so two tabs can't overwrite each other
--   * dated actions for the client, picked from a fixed list (no free text in the pilot)
--   * an optional steps target change that applies when the feedback is sent
--   * a one-time send keyed by a request key: a double click or a retry sends once
-- Coach private notes are free text and wait for privacy review; they are not in this migration.

-- ---------- action catalogue (original CoachMetric wording) ----------
create table public.action_templates (
  id uuid primary key default gen_random_uuid(),
  position smallint not null unique,
  body text not null check (char_length(body) between 1 and 120),
  active boolean not null default true
);
alter table public.action_templates enable row level security;
revoke all on public.action_templates from anon, authenticated;
grant select on public.action_templates to authenticated;
create policy read_all on public.action_templates for select to authenticated using (true);

insert into public.action_templates (position, body) values
  (1, 'Take a 10-minute walk after your main meal each day'),
  (2, 'Log your steps every day this week'),
  (3, 'Be in bed 30 minutes earlier on three nights'),
  (4, 'Complete every planned session this week'),
  (5, 'Add one extra set to your first exercise each session'),
  (6, 'Do 10 minutes of mobility on rest days'),
  (7, 'Drink a glass of water with every meal'),
  (8, 'Plan your training days for next week on Sunday'),
  (9, 'Log how you feel (energy and hunger) every evening'),
  (10, 'Take one full rest day and keep it easy');

-- ---------- drafts ----------
create table public.review_drafts (
  checkin_id uuid primary key,
  workspace_id uuid not null,
  revision integer not null default 1 check (revision > 0),
  template_ids uuid[] not null default '{}' check (coalesce(array_length(template_ids, 1), 0) <= 3),
  actions jsonb not null default '[]' check (jsonb_typeof(actions) = 'array' and jsonb_array_length(actions) <= 5),
  steps_target integer check (steps_target between 1000 and 40000),
  updated_at timestamptz not null default now(),
  updated_by uuid not null,
  foreign key (workspace_id, checkin_id) references public.weekly_checkins (workspace_id, id) on delete cascade,
  foreign key (workspace_id, updated_by) references public.memberships (workspace_id, id)
);
alter table public.review_drafts enable row level security;
revoke all on public.review_drafts from anon, authenticated;
grant select on public.review_drafts to authenticated;
create policy owner_read on public.review_drafts for select to authenticated
  using ((select app.is_owner(workspace_id)));

-- ---------- client actions ----------
create table public.client_actions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  checkin_id uuid not null,
  template_id uuid not null references public.action_templates (id),
  body_snapshot text not null,
  due_on date not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (checkin_id, template_id),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade,
  foreign key (workspace_id, checkin_id) references public.weekly_checkins (workspace_id, id) on delete cascade
);
create index client_actions_open on public.client_actions (workspace_id, client_id, due_on) where completed_at is null;
alter table public.client_actions enable row level security;
revoke all on public.client_actions from anon, authenticated;
grant select on public.client_actions to authenticated;
create policy owner_or_self_read on public.client_actions for select to authenticated
  using ((select app.is_owner(workspace_id)) or client_id = (select app.my_client(workspace_id)));

alter table public.checkin_reviews add column send_key uuid unique;

-- ---------- checks shared by save and send ----------
create function app.review_owner(checkin uuid)
returns public.weekly_checkins language plpgsql stable security definer set search_path = '' as $$
declare c public.weekly_checkins;
begin
  select * into c from public.weekly_checkins where id = checkin;
  if c.id is null or app.membership_id(c.workspace_id, array['owner']::public.member_role[]) is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return c;
end $$;
revoke all on function app.review_owner(uuid) from public, anon, authenticated;

-- Saves the draft. expected_revision is the revision the screen loaded (null when it saw no draft).
-- Returns the new revision. A stale revision raises draft_conflict and changes nothing.
create function public.save_review_draft(checkin uuid, expected_revision integer, templates uuid[], actions jsonb, steps_target integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare c public.weekly_checkins; me uuid; d public.review_drafts; n integer; today date;
begin
  c := app.review_owner(checkin);
  me := app.membership_id(c.workspace_id, array['owner']::public.member_role[]);
  perform app.rate_limit('draft:' || me, 600, 3600);
  if exists (select 1 from public.checkin_reviews r where r.checkin_id = c.id) then
    raise exception 'already_reviewed' using errcode = 'P0001';
  end if;
  templates := coalesce(templates, '{}');
  actions := coalesce(actions, '[]');
  n := coalesce(array_length(templates, 1), 0);
  if n > 3 or (select count(distinct t) from unnest(templates) t) <> n
     or (select count(*) from public.feedback_templates f where f.id = any (templates) and f.active) <> n then
    raise exception 'templates_invalid' using errcode = 'P0001';
  end if;
  today := app.local_today(c.workspace_id);
  if jsonb_typeof(actions) <> 'array' or jsonb_array_length(actions) > 5
     or exists (select 1 from jsonb_array_elements(actions) a
                where jsonb_typeof(a) <> 'object'
                   or (a ->> 'template_id') !~ '^[0-9a-f-]{36}$'
                   or (a ->> 'due_on') !~ '^\d{4}-\d{2}-\d{2}$')
  then raise exception 'actions_invalid' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_array_elements(actions) a
             where (a ->> 'due_on')::date not between today and today + 28
                or not exists (select 1 from public.action_templates t where t.id = (a ->> 'template_id')::uuid and t.active))
     or (select count(distinct a ->> 'template_id') from jsonb_array_elements(actions) a) <> jsonb_array_length(actions)
  then raise exception 'actions_invalid' using errcode = 'P0001'; end if;
  if steps_target is not null and steps_target not between 1000 and 40000 then
    raise exception 'value_out_of_range' using errcode = 'P0001';
  end if;
  -- Keep only the two fields we use, in a fixed shape.
  actions := coalesce((select jsonb_agg(jsonb_build_object('template_id', a ->> 'template_id', 'due_on', a ->> 'due_on') order by o)
                       from jsonb_array_elements(actions) with ordinality as x (a, o)), '[]');

  select * into d from public.review_drafts where checkin_id = c.id for update;
  if d.checkin_id is null then
    if expected_revision is not null then raise exception 'draft_conflict' using errcode = 'P0001'; end if;
    begin
      insert into public.review_drafts (checkin_id, workspace_id, template_ids, actions, steps_target, updated_by)
        values (c.id, c.workspace_id, templates, actions, steps_target, me);
    exception when unique_violation then
      raise exception 'draft_conflict' using errcode = 'P0001';
    end;
    return 1;
  end if;
  if expected_revision is distinct from d.revision then raise exception 'draft_conflict' using errcode = 'P0001'; end if;
  update public.review_drafts
     set template_ids = templates, actions = save_review_draft.actions, steps_target = save_review_draft.steps_target,
         revision = d.revision + 1, updated_at = now(), updated_by = me
   where checkin_id = c.id;
  return d.revision + 1;
end $$;
revoke all on function public.save_review_draft(uuid, integer, uuid[], jsonb, integer) from public;
grant execute on function public.save_review_draft(uuid, integer, uuid[], jsonb, integer) to authenticated;

-- Sends the saved draft once. The same send_key again returns 'already_sent' and changes nothing.
create function public.send_review(checkin uuid, send_key uuid, expected_revision integer)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.weekly_checkins; me uuid; d public.review_drafts; prior uuid; client_mid uuid;
begin
  c := app.review_owner(checkin);
  me := app.membership_id(c.workspace_id, array['owner']::public.member_role[]);
  if send_key is null then raise exception 'send_key_missing' using errcode = 'P0001'; end if;
  -- Lock the draft first: a second click waits here, then sees the first one's result below.
  select * into d from public.review_drafts where checkin_id = c.id for update;
  select r.send_key into prior from public.checkin_reviews r where r.checkin_id = c.id;
  if found then
    if prior = send_review.send_key then return 'already_sent'; end if;
    raise exception 'already_reviewed' using errcode = 'P0001';
  end if;
  if d.checkin_id is null or d.revision is distinct from expected_revision then
    raise exception 'draft_conflict' using errcode = 'P0001';
  end if;
  if coalesce(array_length(d.template_ids, 1), 0) = 0
     or (select count(*) from public.feedback_templates f where f.id = any (d.template_ids) and f.active) <> array_length(d.template_ids, 1) then
    raise exception 'templates_invalid' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(d.actions) a where (a ->> 'due_on')::date < app.local_today(c.workspace_id)) then
    raise exception 'action_date_past' using errcode = 'P0001';
  end if;

  insert into public.checkin_reviews (checkin_id, workspace_id, reviewer_id, send_key) values (c.id, c.workspace_id, me, send_review.send_key);
  insert into public.checkin_review_items (workspace_id, checkin_id, position, template_id, body_snapshot)
  select c.workspace_id, c.id, t.ord, f.id, f.body
  from unnest(d.template_ids) with ordinality as t (id, ord)
  join public.feedback_templates f on f.id = t.id;
  insert into public.client_actions (workspace_id, client_id, checkin_id, template_id, body_snapshot, due_on)
  select c.workspace_id, c.client_id, c.id, t.id, t.body, (a ->> 'due_on')::date
  from jsonb_array_elements(d.actions) a
  join public.action_templates t on t.id = (a ->> 'template_id')::uuid;
  if d.steps_target is not null then
    perform public.set_target(c.client_id, 'steps', d.steps_target, app.local_today(c.workspace_id));
  end if;
  delete from public.review_drafts where checkin_id = c.id;
  select cp.membership_id into client_mid from public.client_profiles cp where cp.id = c.client_id;
  insert into public.notifications (workspace_id, recipient_id, kind) values (c.workspace_id, client_mid, 'feedback_sent');
  return 'sent';
end $$;
revoke all on function public.send_review(uuid, uuid, integer) from public;
grant execute on function public.send_review(uuid, uuid, integer) to authenticated;

-- The client ticks an action done (or undoes it). Only their own, in an active profile.
create function public.set_action_done(action uuid, done boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.client_actions;
begin
  select * into a from public.client_actions where id = action;
  if a.id is null or a.client_id is distinct from app.my_active_client(a.workspace_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.client_actions set completed_at = case when done then coalesce(completed_at, now()) end where id = a.id;
end $$;
revoke all on function public.set_action_done(uuid, boolean) from public;
grant execute on function public.set_action_done(uuid, boolean) to authenticated;

-- ---------- export includes actions ----------
alter function app.client_export(uuid) rename to client_export_base;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_base(client) || jsonb_build_object(
    'actions', coalesce((select jsonb_agg(jsonb_build_object('action', a.body_snapshot, 'due_on', a.due_on,
                 'completed_at', a.completed_at, 'set_at', a.created_at) order by a.due_on, a.created_at)
                 from public.client_actions a where a.client_id = client), '[]'))
$$;
revoke all on function app.client_export(uuid) from public, anon, authenticated;
