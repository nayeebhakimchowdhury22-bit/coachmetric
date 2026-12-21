-- AI-assisted coaching (20 Dec spec, capabilities A to G). Additive only.
--
--   * ai_settings: the workspace switch (off by default), reply style and the starting thresholds for the new
--     signals. Every threshold change bumps rule_version and keeps the old values in ai_rule_history, so a coach
--     can see which rules produced an earlier result.
--   * ai_summaries: one stored weekly summary per client and period (unique), refreshed in place with a revision.
--   * ai_signals: adherence, plateau and engagement signals. One row per occurrence (unique key), so a retry or a
--     second job never makes a duplicate, a dismissal stays with that occurrence, and a new occurrence surfaces.
--   * ai_events: who generated, reviewed, dismissed, inserted or sent what and when. No prompts, no health data,
--     no model output: only the kind, the client id, the rule and model versions.
--   * ai_usage: provider calls per workspace per day, for the usage cap and cost monitoring.
--   * A personal note on the check-in reply (review_drafts.note, checkin_reviews.note). It is the coach's text:
--     an AI draft only reaches it when the coach presses Insert, and only goes to the client through Send.
--   * ai_client_bundle / ai_roster_facts: the read-only data the deterministic rules use, checked for the owner on
--     every call (or for the scheduled job by its token). No generated SQL ever runs.
--
-- Nothing here changes an existing rule, table, policy or function's behaviour. With ai_settings.enabled false
-- (the default) the app shows no new controls and makes no provider requests.

-- ---------- settings ----------
create table public.ai_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  enabled boolean not null default false,
  reply_style text not null default 'balanced' check (reply_style in ('balanced', 'warm', 'direct', 'short')),
  summary_words smallint not null default 120 check (summary_words between 60 and 200),
  adherence_drop_pts smallint not null default 20 check (adherence_drop_pts between 5 and 60),
  adherence_min_opps smallint not null default 4 check (adherence_min_opps between 2 and 14),
  plateau_min_exposures smallint not null default 4 check (plateau_min_exposures between 3 and 10),
  plateau_min_days smallint not null default 21 check (plateau_min_days between 14 and 90),
  quiet_days smallint not null default 7 check (quiet_days between 3 and 21),
  rule_version integer not null default 1 check (rule_version > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create table public.ai_rule_history (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  rule_version integer not null,
  adherence_drop_pts smallint not null, adherence_min_opps smallint not null,
  plateau_min_exposures smallint not null, plateau_min_days smallint not null, quiet_days smallint not null,
  summary_words smallint not null,
  changed_at timestamptz not null default now(),
  primary key (workspace_id, rule_version)
);

-- ---------- outputs ----------
create table public.ai_summaries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  period_start date not null,
  period_end date not null,
  revision integer not null default 1 check (revision > 0),
  body text not null check (char_length(body) between 1 and 2000),
  facts jsonb not null default '[]' check (jsonb_typeof(facts) = 'array'),
  coverage text check (char_length(coverage) <= 300),
  source text not null check (source in ('rules', 'model')),
  model text check (char_length(model) <= 80),
  rule_version integer not null,
  input_hash text not null check (char_length(input_hash) between 8 and 128),
  generated_at timestamptz not null default now(),
  check (period_end >= period_start and period_end - period_start <= 13),
  unique (workspace_id, client_id, period_start),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);

create table public.ai_signals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  kind text not null check (kind in ('adherence', 'plateau', 'engagement', 'concern')),
  occurrence_key text not null check (char_length(occurrence_key) between 3 and 200),
  title text not null check (char_length(title) between 1 and 160),
  detail text not null check (char_length(detail) between 1 and 600),
  owner_side text not null default 'client' check (owner_side in ('client', 'coach')),
  evidence jsonb not null default '[]' check (jsonb_typeof(evidence) = 'array'),
  rule_version integer not null,
  observed_on date not null,
  status text not null default 'open' check (status in ('open', 'snoozed', 'dismissed', 'reviewed', 'resolved')),
  snoozed_until date,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  acted_at timestamptz,
  acted_by uuid,
  resolved_at timestamptz,
  unique (workspace_id, client_id, occurrence_key),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create index ai_signals_open on public.ai_signals (workspace_id, status, observed_on desc);

create table public.ai_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  actor uuid,
  kind text not null check (kind in ('summary_generated', 'signals_checked', 'draft_generated', 'draft_inserted', 'draft_discarded',
                                     'question_answered', 'signal_snoozed', 'signal_dismissed', 'signal_reviewed', 'signal_reopened', 'reply_sent_with_note',
                                     'settings_changed', 'provider_failed')),
  client_id uuid,
  source text check (source in ('rules', 'model')),
  model text check (char_length(model) <= 80),
  rule_version integer,
  created_at timestamptz not null default now()
);
create index ai_events_ws on public.ai_events (workspace_id, created_at desc);

create table public.ai_usage (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  day date not null,
  calls integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  failures integer not null default 0,
  primary key (workspace_id, day)
);

-- ---------- the personal note on a reply ----------
alter table public.review_drafts add column note text check (char_length(note) between 1 and 1200);
alter table public.checkin_reviews add column note text check (char_length(note) between 1 and 1200);

-- ---------- access ----------
alter table public.ai_settings enable row level security;
alter table public.ai_rule_history enable row level security;
alter table public.ai_summaries enable row level security;
alter table public.ai_signals enable row level security;
alter table public.ai_events enable row level security;
alter table public.ai_usage enable row level security;
revoke all on public.ai_settings, public.ai_rule_history, public.ai_summaries, public.ai_signals, public.ai_events, public.ai_usage
  from public, anon, authenticated;
-- Owners read their own workspace's rows. Every write goes through the functions below.
grant select on public.ai_settings, public.ai_rule_history, public.ai_summaries, public.ai_signals, public.ai_events, public.ai_usage to authenticated;
create policy owner_read on public.ai_settings for select to authenticated using (app.is_owner(workspace_id));
create policy owner_read on public.ai_rule_history for select to authenticated using (app.is_owner(workspace_id));
create policy owner_read on public.ai_summaries for select to authenticated using (app.is_owner(workspace_id));
create policy owner_read on public.ai_signals for select to authenticated using (app.is_owner(workspace_id));
create policy owner_read on public.ai_events for select to authenticated using (app.is_owner(workspace_id));
create policy owner_read on public.ai_usage for select to authenticated using (app.is_owner(workspace_id));

-- The owner with a second factor, or nothing. Returns the owner's membership id.
create function app.ai_owner(ws uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare me uuid;
begin
  me := app.membership_id(ws, array['owner']::public.member_role[]);
  if me is null or not coalesce(app.is_owner(ws), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  return me;
end $$;
revoke all on function app.ai_owner(uuid) from public, anon, authenticated;

create function app.ai_on(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select s.enabled from public.ai_settings s where s.workspace_id = ws), false)
$$;
revoke all on function app.ai_on(uuid) from public, anon, authenticated;

-- ---------- settings ----------
create function public.set_ai_settings(ws uuid, enabled boolean, reply_style text, summary_words integer, adherence_drop_pts integer,
  adherence_min_opps integer, plateau_min_exposures integer, plateau_min_days integer, quiet_days integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare me uuid := app.ai_owner(ws); cur public.ai_settings; v integer; changed boolean;
begin
  perform app.rate_limit('ai_settings:' || me, 60, 3600);
  select * into cur from public.ai_settings s where s.workspace_id = ws for update;
  if cur.workspace_id is null then
    insert into public.ai_settings (workspace_id, enabled, reply_style, summary_words, adherence_drop_pts, adherence_min_opps,
                                    plateau_min_exposures, plateau_min_days, quiet_days, updated_by)
      values (ws, enabled, reply_style, summary_words, adherence_drop_pts, adherence_min_opps, plateau_min_exposures, plateau_min_days, quiet_days, me);
    v := 1;
  else
    changed := (cur.summary_words, cur.adherence_drop_pts, cur.adherence_min_opps, cur.plateau_min_exposures, cur.plateau_min_days, cur.quiet_days)
      is distinct from (summary_words::smallint, adherence_drop_pts::smallint, adherence_min_opps::smallint, plateau_min_exposures::smallint,
                        plateau_min_days::smallint, quiet_days::smallint);
    v := cur.rule_version + case when changed then 1 else 0 end;
    update public.ai_settings s set enabled = set_ai_settings.enabled, reply_style = set_ai_settings.reply_style,
      summary_words = set_ai_settings.summary_words, adherence_drop_pts = set_ai_settings.adherence_drop_pts,
      adherence_min_opps = set_ai_settings.adherence_min_opps, plateau_min_exposures = set_ai_settings.plateau_min_exposures,
      plateau_min_days = set_ai_settings.plateau_min_days, quiet_days = set_ai_settings.quiet_days,
      rule_version = v, updated_at = now(), updated_by = me
    where s.workspace_id = ws;
  end if;
  insert into public.ai_rule_history (workspace_id, rule_version, adherence_drop_pts, adherence_min_opps, plateau_min_exposures, plateau_min_days, quiet_days, summary_words)
    values (ws, v, adherence_drop_pts, adherence_min_opps, plateau_min_exposures, plateau_min_days, quiet_days, summary_words)
    on conflict (workspace_id, rule_version) do nothing;
  insert into public.ai_events (workspace_id, actor, kind, rule_version) values (ws, me, 'settings_changed', v);
  return v;
end $$;
revoke all on function public.set_ai_settings(uuid, boolean, text, integer, integer, integer, integer, integer, integer) from public;
grant execute on function public.set_ai_settings(uuid, boolean, text, integer, integer, integer, integer, integer, integer) to authenticated;

-- ---------- usage cap ----------
-- Counts one provider call against the workspace's daily cap. False (and nothing counted) once the cap is reached.
create function app.ai_take_call(ws uuid, cap integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into public.ai_usage (workspace_id, day, calls) values (ws, app.local_today(ws), 1)
    on conflict (workspace_id, day) do update set calls = public.ai_usage.calls + 1
    where public.ai_usage.calls < cap
    returning calls into n;
  return n is not null;
end $$;
revoke all on function app.ai_take_call(uuid, integer) from public, anon, authenticated;

create function public.ai_take_call(ws uuid, cap integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform app.ai_owner(ws);
  if not app.ai_on(ws) then return false; end if;
  return app.ai_take_call(ws, least(greatest(cap, 1), 2000));
end $$;
revoke all on function public.ai_take_call(uuid, integer) from public;
grant execute on function public.ai_take_call(uuid, integer) to authenticated;

create function public.ai_record_usage(ws uuid, input_tokens integer, output_tokens integer, failed boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.ai_owner(ws);
  insert into public.ai_usage (workspace_id, day, input_tokens, output_tokens, failures)
    values (ws, app.local_today(ws), greatest(coalesce(input_tokens, 0), 0), greatest(coalesce(output_tokens, 0), 0), case when failed then 1 else 0 end)
    on conflict (workspace_id, day) do update set input_tokens = public.ai_usage.input_tokens + excluded.input_tokens,
      output_tokens = public.ai_usage.output_tokens + excluded.output_tokens, failures = public.ai_usage.failures + excluded.failures;
end $$;
revoke all on function public.ai_record_usage(uuid, integer, integer, boolean) from public;
grant execute on function public.ai_record_usage(uuid, integer, integer, boolean) to authenticated;

-- ---------- audit ----------
create function public.log_ai_event(ws uuid, p_kind text, client uuid, p_source text, p_model text, p_rule_version integer)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.ai_owner(ws);
begin
  if client is not null and not exists (select 1 from public.client_profiles cp where cp.id = client and cp.workspace_id = ws) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform app.rate_limit('ai_event:' || me, 2000, 3600);
  insert into public.ai_events (workspace_id, actor, kind, client_id, source, model, rule_version)
    values (ws, me, p_kind, client, p_source, left(p_model, 80), p_rule_version);
end $$;
revoke all on function public.log_ai_event(uuid, text, uuid, text, text, integer) from public;
grant execute on function public.log_ai_event(uuid, text, uuid, text, text, integer) to authenticated;

-- ---------- summaries ----------
-- Stores (or refreshes) one summary for a client and period. The same input hash changes nothing, so a retried
-- job leaves exactly one current summary. Returns the revision now stored.
create function app.save_ai_summary(ws uuid, client uuid, p_start date, p_end date, p_body text, p_facts jsonb, p_coverage text,
  p_source text, p_model text, p_rule_version integer, p_hash text, actor uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare cur public.ai_summaries; cp public.client_profiles;
begin
  select * into cp from public.client_profiles where id = client and workspace_id = ws;
  if cp.id is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into cur from public.ai_summaries s where s.workspace_id = ws and s.client_id = client and s.period_start = p_start for update;
  if cur.id is not null and cur.input_hash = p_hash and cur.rule_version = p_rule_version and cur.source = p_source then
    return cur.revision;
  end if;
  if cur.id is null then
    begin
      insert into public.ai_summaries (workspace_id, client_id, period_start, period_end, body, facts, coverage, source, model, rule_version, input_hash)
        values (ws, client, p_start, p_end, p_body, coalesce(p_facts, '[]'), p_coverage, p_source, left(p_model, 80), p_rule_version, p_hash);
    exception when unique_violation then
      return (select s.revision from public.ai_summaries s where s.workspace_id = ws and s.client_id = client and s.period_start = p_start);
    end;
    insert into public.ai_events (workspace_id, actor, kind, client_id, source, model, rule_version)
      values (ws, actor, 'summary_generated', client, p_source, left(p_model, 80), p_rule_version);
    return 1;
  end if;
  update public.ai_summaries s set period_end = p_end, body = p_body, facts = coalesce(p_facts, '[]'), coverage = p_coverage, source = p_source,
    model = left(p_model, 80), rule_version = p_rule_version, input_hash = p_hash, revision = cur.revision + 1, generated_at = now()
  where s.id = cur.id;
  insert into public.ai_events (workspace_id, actor, kind, client_id, source, model, rule_version)
    values (ws, actor, 'summary_generated', client, p_source, left(p_model, 80), p_rule_version);
  return cur.revision + 1;
end $$;
revoke all on function app.save_ai_summary(uuid, uuid, date, date, text, jsonb, text, text, text, integer, text, uuid) from public, anon, authenticated;

create function public.save_ai_summary(ws uuid, client uuid, p_start date, p_end date, p_body text, p_facts jsonb, p_coverage text,
  p_source text, p_model text, p_rule_version integer, p_hash text)
returns integer language plpgsql security definer set search_path = '' as $$
declare me uuid := app.ai_owner(ws);
begin
  if not app.ai_on(ws) then raise exception 'ai_off' using errcode = 'P0001'; end if;
  perform app.rate_limit('ai_summary:' || me, 600, 3600);
  return app.save_ai_summary(ws, client, p_start, p_end, p_body, p_facts, p_coverage, p_source, p_model, p_rule_version, p_hash, me);
end $$;
revoke all on function public.save_ai_summary(uuid, uuid, date, date, text, jsonb, text, text, text, integer, text) from public;
grant execute on function public.save_ai_summary(uuid, uuid, date, date, text, jsonb, text, text, text, integer, text) to authenticated;

-- ---------- signals ----------
-- Replaces what is current for one client: each signal in the list is inserted or refreshed by its occurrence
-- key (a dismissed or reviewed one stays as the coach left it), and any open or snoozed signal of the checked
-- kinds that is no longer present is resolved. signals: [{"kind","key","title","detail","side","evidence","observed_on"}]
create function app.sync_ai_signals(ws uuid, client uuid, kinds text[], signals jsonb, p_rule_version integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare s jsonb; n integer := 0; keys text[] := '{}';
begin
  if not exists (select 1 from public.client_profiles cp where cp.id = client and cp.workspace_id = ws) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(signals) <> 'array' or jsonb_array_length(signals) > 40 then raise exception 'signals_invalid' using errcode = 'P0001'; end if;
  for s in select * from jsonb_array_elements(signals) loop
    if (s ->> 'kind') <> all (kinds) then raise exception 'signals_invalid' using errcode = 'P0001'; end if;
    keys := keys || (s ->> 'key');
    insert into public.ai_signals (workspace_id, client_id, kind, occurrence_key, title, detail, owner_side, evidence, rule_version, observed_on)
      values (ws, client, s ->> 'kind', s ->> 'key', s ->> 'title', s ->> 'detail', coalesce(s ->> 'side', 'client'),
              coalesce(s -> 'evidence', '[]'), p_rule_version, (s ->> 'observed_on')::date)
      on conflict (workspace_id, client_id, occurrence_key) do update
        set title = excluded.title, detail = excluded.detail, owner_side = excluded.owner_side, evidence = excluded.evidence,
            rule_version = excluded.rule_version, last_seen = now(),
            -- A resolved signal that comes back is open again; a snooze that has run out reopens it.
            status = case when public.ai_signals.status = 'resolved' then 'open'
                          when public.ai_signals.status = 'snoozed' and public.ai_signals.snoozed_until < app.local_today(ws) then 'open'
                          else public.ai_signals.status end,
            resolved_at = case when public.ai_signals.status = 'resolved' then null else public.ai_signals.resolved_at end;
    n := n + 1;
  end loop;
  -- Whatever cleared is resolved, including one the coach dismissed or reviewed: if it comes back later it is a
  -- new occurrence and shows again.
  update public.ai_signals g set status = 'resolved', resolved_at = now()
   where g.workspace_id = ws and g.client_id = client and g.kind = any (kinds) and g.status <> 'resolved'
     and not (g.occurrence_key = any (keys));
  return n;
end $$;
revoke all on function app.sync_ai_signals(uuid, uuid, text[], jsonb, integer) from public, anon, authenticated;

create function public.sync_ai_signals(ws uuid, client uuid, kinds text[], signals jsonb, p_rule_version integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare me uuid := app.ai_owner(ws);
begin
  if not app.ai_on(ws) then raise exception 'ai_off' using errcode = 'P0001'; end if;
  if kinds is null or not (kinds <@ array['adherence', 'plateau', 'engagement', 'concern']) then raise exception 'signals_invalid' using errcode = 'P0001'; end if;
  perform app.rate_limit('ai_sync:' || me, 5000, 3600);
  return app.sync_ai_signals(ws, client, kinds, signals, p_rule_version);
end $$;
revoke all on function public.sync_ai_signals(uuid, uuid, text[], jsonb, integer) from public;
grant execute on function public.sync_ai_signals(uuid, uuid, text[], jsonb, integer) to authenticated;

-- The coach snoozes (until a date), dismisses or marks a signal reviewed. Never touches the check-in itself.
create function public.act_ai_signal(signal uuid, action text, until date)
returns void language plpgsql security definer set search_path = '' as $$
declare g public.ai_signals; me uuid;
begin
  select * into g from public.ai_signals where id = signal;
  if g.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  me := app.ai_owner(g.workspace_id);
  if action = 'snooze' then
    if until is null or until <= app.local_today(g.workspace_id) or until > app.local_today(g.workspace_id) + 60 then
      raise exception 'snooze_invalid' using errcode = 'P0001';
    end if;
    update public.ai_signals set status = 'snoozed', snoozed_until = until, acted_at = now(), acted_by = me where id = g.id;
  elsif action = 'dismiss' then
    update public.ai_signals set status = 'dismissed', acted_at = now(), acted_by = me where id = g.id;
  elsif action = 'reviewed' then
    update public.ai_signals set status = 'reviewed', acted_at = now(), acted_by = me where id = g.id;
  elsif action = 'reopen' then
    update public.ai_signals set status = 'open', snoozed_until = null, acted_at = now(), acted_by = me where id = g.id;
  else
    raise exception 'action_invalid' using errcode = 'P0001';
  end if;
  insert into public.ai_events (workspace_id, actor, kind, client_id, rule_version)
    values (g.workspace_id, me, case action when 'snooze' then 'signal_snoozed' when 'dismiss' then 'signal_dismissed' when 'reopen' then 'signal_reopened' else 'signal_reviewed' end,
            g.client_id, g.rule_version);
end $$;
revoke all on function public.act_ai_signal(uuid, text, date) from public;
grant execute on function public.act_ai_signal(uuid, text, date) to authenticated;

-- ---------- read-only data for the rules ----------
-- One client's records between two dates (at most 120 days), in one document. Only what the rules use:
-- no names of other people, no messages, no photos, no meal notes.
create function app.ai_client_bundle(client uuid, from_d date, to_d date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cp public.client_profiles; w public.workspaces;
begin
  select * into cp from public.client_profiles where id = client;
  select * into w from public.workspaces where id = cp.workspace_id;
  return jsonb_build_object(
    'client', jsonb_build_object('id', cp.id, 'goal', cp.goal, 'joined', (cp.created_at at time zone w.time_zone)::date,
                                 'archived', cp.archived_at is not null, 'time_zone', w.time_zone, 'units', w.units),
    'today', app.local_today(cp.workspace_id),
    'metrics', coalesce((select jsonb_agg(jsonb_build_object('key', s.metric_key, 'enabled', s.enabled)) from public.client_metric_settings s where s.client_id = client), '[]'),
    'observations', coalesce((select jsonb_agg(jsonb_build_object('key', o.metric_key, 'date', o.local_date, 'value', o.value, 'id', o.id) order by o.local_date)
                              from public.metric_observations o where o.client_id = client and o.local_date between from_d and to_d), '[]'),
    'targets', coalesce((select jsonb_agg(jsonb_build_object('key', t.metric_key, 'target', t.target, 'from', t.starts_on, 'to', t.ends_on))
                         from public.client_targets t where t.client_id = client and t.starts_on <= to_d and (t.ends_on is null or t.ends_on >= from_d)), '[]'),
    'phases', coalesce((select jsonb_agg(jsonb_build_object('goal', p.goal, 'from', p.starts_on, 'to', p.ends_on, 'rate', p.planned_rate_pct, 'name', p.name) order by p.starts_on)
                        from public.client_phases p where p.client_id = client and p.starts_on <= to_d and (p.ends_on is null or p.ends_on >= from_d)), '[]'),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'version_id', a.version_id, 'programme_id', v.programme_id, 'programme', pr.name,
                                    'from', a.starts_on, 'to', a.ends_on) order by a.starts_on)
                             from public.programme_assignments a join public.programme_versions v on v.id = a.version_id join public.programmes pr on pr.id = v.programme_id
                             where a.client_id = client and a.starts_on <= to_d + 30 and (a.ends_on is null or a.ends_on >= from_d)), '[]'),
    'occurrences', coalesce((select jsonb_agg(jsonb_build_object('rule', o.rule_id, 'session', o.session_id, 'planned', o.original_date, 'date', o.local_date,
                                    'moved', o.moved, 'weekday', extract(isodow from o.local_date)::int) order by o.local_date)
                             from app.session_occurrences(client, from_d, to_d) o), '[]'),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('id', ps.id, 'name', ps.name, 'version_id', ps.version_id, 'position', ps.position,
                                 'exercises', (select coalesce(jsonb_agg(jsonb_build_object('exercise', x.exercise_id, 'sets', x.sets, 'rep_low', x.rep_low, 'rep_high', x.rep_high,
                                                 'kg', x.start_kg, 'effort_kind', x.effort_kind, 'effort', x.effort, 'alternatives', x.alternatives) order by x.position), '[]')
                                               from public.session_exercises x where x.session_id = ps.id)))
                          from public.programme_sessions ps
                          where ps.version_id in (select a.version_id from public.programme_assignments a where a.client_id = client)), '[]'),
    'workouts', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'session', l.session_id, 'version_id', l.version_id, 'date', l.local_date, 'completed_at', l.completed_at,
                                 'sets', (select coalesce(jsonb_agg(jsonb_build_object('exercise', s.exercise_id, 'n', s.set_number, 'kg', s.kg, 'reps', s.reps,
                                                 'warmup', s.warmup, 'substitute_for', s.substitute_for) order by s.exercise_id, s.set_number), '[]')
                                          from public.set_logs s where s.workout_id = l.id)) order by l.local_date, l.completed_at)
                          from public.workout_logs l where l.client_id = client and l.local_date between from_d and to_d), '[]'),
    'exercises', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'equipment', e.equipment))
                           from public.exercises e where e.id in (select x.exercise_id from public.session_exercises x join public.programme_sessions ps on ps.id = x.session_id
                                                                  where ps.version_id in (select a.version_id from public.programme_assignments a where a.client_id = client)
                                                                  union select s.exercise_id from public.set_logs s join public.workout_logs l on l.id = s.workout_id
                                                                  where l.client_id = client and l.local_date between from_d and to_d)), '[]'),
    'checkins', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'week', c.week_start, 'submitted_at', c.submitted_at,
                                 'reviewed_at', r.reviewed_at, 'draft', exists (select 1 from public.review_drafts d where d.checkin_id = c.id),
                                 'answers', (select coalesce(jsonb_agg(jsonb_build_object('q', a.question_key, 'option', a.option_key, 'options', a.option_keys, 'num', a.num_value)), '[]')
                                             from public.checkin_answers a where a.checkin_id = c.id)) order by c.week_start)
                          from public.weekly_checkins c left join public.checkin_reviews r on r.checkin_id = c.id
                          where c.client_id = client and c.week_start between from_d - 6 and to_d), '[]'),
    'questions', coalesce((select jsonb_agg(distinct jsonb_build_object('q', q.key, 'prompt', q.prompt, 'kind', q.kind))
                           from public.questionnaire_questions q where q.questionnaire_id in
                             (select c.questionnaire_id from public.weekly_checkins c where c.client_id = client and c.week_start between from_d - 6 and to_d)), '[]'),
    'skips', coalesce((select jsonb_agg(jsonb_build_object('week', k.week_start, 'status', k.status))
                       from public.checkin_skip_requests k where k.client_id = client and k.week_start between from_d - 6 and to_d), '[]'),
    'habits', coalesce((select jsonb_agg(jsonb_build_object('id', ha.id, 'name', h.name, 'from', ha.starts_on, 'to', ha.ends_on, 'per_week', ha.per_week,
                              'min', coalesce(ha.rule_min, h.rule_min), 'max', coalesce(ha.rule_max, h.rule_max),
                              'pauses', (select coalesce(jsonb_agg(jsonb_build_object('from', p.starts_on, 'to', p.ends_on)), '[]') from public.habit_pauses p where p.assignment_id = ha.id),
                              'entries', (select coalesce(jsonb_agg(jsonb_build_object('date', e.local_date, 'value', e.value) order by e.local_date), '[]')
                                          from public.habit_entries e where e.assignment_id = ha.id and e.local_date between from_d and to_d)))
                       from public.habit_assignments ha join public.habits h on h.id = ha.habit_id
                       where ha.client_id = client and ha.starts_on <= to_d and (ha.ends_on is null or ha.ends_on >= from_d)), '[]'),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('due', a.due_on, 'done', a.completed_at is not null))
                         from public.client_actions a where a.client_id = client and a.due_on between from_d and to_d), '[]'),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('status', c.status, 'last_sync', c.last_success_at, 'failures', c.failure_count))
                         from public.wearable_connections c where c.client_id = client and c.status <> 'disconnected'), '[]')
  );
end $$;
revoke all on function app.ai_client_bundle(uuid, date, date) from public, anon, authenticated;

create function public.ai_client_bundle(client uuid, from_d date, to_d date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cp public.client_profiles;
begin
  select * into cp from public.client_profiles where id = client;
  if cp.id is null or not coalesce(app.is_owner(cp.workspace_id), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not app.ai_on(cp.workspace_id) then raise exception 'ai_off' using errcode = 'P0001'; end if;
  if from_d is null or to_d is null or to_d < from_d or to_d - from_d > 120 then raise exception 'range_invalid' using errcode = 'P0001'; end if;
  return app.ai_client_bundle(client, from_d, to_d);
end $$;
revoke all on function public.ai_client_bundle(uuid, date, date) from public;
grant execute on function public.ai_client_bundle(uuid, date, date) to authenticated;

-- The authorised roster in one read: for each client the owner can see, the planned sessions and logged workouts
-- in the window, the check-in waiting for a reply, the current programme and its end date.
create function public.ai_roster_facts(ws uuid, from_d date, to_d date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(app.is_owner(ws), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not app.ai_on(ws) then raise exception 'ai_off' using errcode = 'P0001'; end if;
  if from_d is null or to_d is null or to_d < from_d or to_d - from_d > 62 then raise exception 'range_invalid' using errcode = 'P0001'; end if;
  return jsonb_build_object('today', app.local_today(ws), 'clients', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', cp.id, 'name', cp.display_name, 'archived', cp.archived_at is not null,
      'joined', (cp.created_at at time zone w.time_zone)::date,
      'planned', (select coalesce(jsonb_agg(jsonb_build_object('session', o.session_id, 'date', o.local_date, 'planned', o.original_date)), '[]')
                  from app.session_occurrences(cp.id, from_d, to_d) o),
      'workouts', (select coalesce(jsonb_agg(jsonb_build_object('session', l.session_id, 'date', l.local_date)), '[]')
                   from public.workout_logs l where l.client_id = cp.id and l.local_date between from_d - 3 and to_d + 3),
      'waiting', (select jsonb_build_object('id', c.id, 'week', c.week_start, 'submitted_at', c.submitted_at)
                  from public.weekly_checkins c where c.client_id = cp.id and not exists (select 1 from public.checkin_reviews r where r.checkin_id = c.id)
                  order by c.submitted_at limit 1),
      'programme', (select jsonb_build_object('name', pr.name, 'from', a.starts_on, 'to', a.ends_on)
                    from public.programme_assignments a join public.programme_versions v on v.id = a.version_id join public.programmes pr on pr.id = v.programme_id
                    where a.client_id = cp.id and a.starts_on <= app.local_today(ws) and (a.ends_on is null or a.ends_on >= app.local_today(ws))
                    order by a.starts_on desc limit 1)
    ) order by cp.display_name)
    from public.client_profiles cp join public.workspaces w on w.id = cp.workspace_id
    where cp.workspace_id = ws), '[]'));
end $$;
revoke all on function public.ai_roster_facts(uuid, date, date) from public;
grant execute on function public.ai_roster_facts(uuid, date, date) to authenticated;

-- ---------- scheduled job (token) ----------
-- Clients whose summary for the period that has just closed is missing, in workspaces with assistance on.
-- The period is the previous Monday to Sunday in the workspace's time zone.
create function public.job_ai_due(token text, max_rows integer default 200)
returns table (workspace_id uuid, client_id uuid, period_start date, period_end date, rule_version integer, summary_words integer,
               adherence_drop_pts integer, adherence_min_opps integer, plateau_min_exposures integer, plateau_min_days integer, quiet_days integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select cp.workspace_id, cp.id, ws_week.start, ws_week.start + 6, s.rule_version, s.summary_words::int, s.adherence_drop_pts::int,
         s.adherence_min_opps::int, s.plateau_min_exposures::int, s.plateau_min_days::int, s.quiet_days::int
  from public.ai_settings s
  join public.workspaces w on w.id = s.workspace_id and w.status = 'active'
  cross join lateral (select (date_trunc('week', app.local_today(w.id)) - interval '7 days')::date as start) ws_week
  join public.client_profiles cp on cp.workspace_id = s.workspace_id and cp.archived_at is null
    and (cp.created_at at time zone w.time_zone)::date <= ws_week.start + 6
  where s.enabled
    and not exists (select 1 from public.ai_summaries x where x.workspace_id = cp.workspace_id and x.client_id = cp.id and x.period_start = ws_week.start)
  order by cp.workspace_id, cp.id
  limit least(greatest(max_rows, 1), 500);
end $$;
revoke all on function public.job_ai_due(text, integer) from public;
grant execute on function public.job_ai_due(text, integer) to anon, authenticated;

create function public.job_ai_bundle(token text, client uuid, from_d date, to_d date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cp public.client_profiles;
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into cp from public.client_profiles where id = client;
  if cp.id is null or not app.ai_on(cp.workspace_id) then raise exception 'ai_off' using errcode = 'P0001'; end if;
  if from_d is null or to_d is null or to_d < from_d or to_d - from_d > 120 then raise exception 'range_invalid' using errcode = 'P0001'; end if;
  return app.ai_client_bundle(client, from_d, to_d);
end $$;
revoke all on function public.job_ai_bundle(text, uuid, date, date) from public;
grant execute on function public.job_ai_bundle(text, uuid, date, date) to anon, authenticated;

create function public.job_ai_save(token text, ws uuid, client uuid, p_start date, p_end date, p_body text, p_facts jsonb, p_coverage text,
  p_source text, p_model text, p_rule_version integer, p_hash text, kinds text[], signals jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare r integer;
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not app.ai_on(ws) then raise exception 'ai_off' using errcode = 'P0001'; end if;
  r := app.save_ai_summary(ws, client, p_start, p_end, p_body, p_facts, p_coverage, p_source, p_model, p_rule_version, p_hash, null);
  if kinds is not null then perform app.sync_ai_signals(ws, client, kinds, signals, p_rule_version); end if;
  return r;
end $$;
revoke all on function public.job_ai_save(text, uuid, uuid, date, date, text, jsonb, text, text, text, integer, text, text[], jsonb) from public;
grant execute on function public.job_ai_save(text, uuid, uuid, date, date, text, jsonb, text, text, text, integer, text, text[], jsonb) to anon, authenticated;

-- The nightly job's provider calls count against the same daily cap as the coach's own, and are recorded the same way.
create function public.job_ai_take_call(token text, ws uuid, cap integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not app.ai_on(ws) then return false; end if;
  return app.ai_take_call(ws, least(greatest(cap, 1), 2000));
end $$;
revoke all on function public.job_ai_take_call(text, uuid, integer) from public;
grant execute on function public.job_ai_take_call(text, uuid, integer) to anon, authenticated;

-- ---------- the reply with a personal note ----------
-- Saves the coach's personal note on the draft. Same revision rule as save_review_draft, so two tabs can't
-- overwrite each other, and Send checks the revision the coach saw.
create function public.save_review_note(checkin uuid, expected_revision integer, p_note text)
returns integer language plpgsql security definer set search_path = '' as $$
declare c public.weekly_checkins; me uuid; d public.review_drafts; v text := nullif(btrim(p_note), '');
begin
  c := app.review_owner(checkin);
  me := app.membership_id(c.workspace_id, array['owner']::public.member_role[]);
  perform app.rate_limit('draft:' || me, 600, 3600);
  if exists (select 1 from public.checkin_reviews r where r.checkin_id = c.id) then raise exception 'already_reviewed' using errcode = 'P0001'; end if;
  if char_length(v) > 1200 then raise exception 'value_out_of_range' using errcode = 'P0001'; end if;
  select * into d from public.review_drafts where checkin_id = c.id for update;
  if d.checkin_id is null then
    if expected_revision is not null then raise exception 'draft_conflict' using errcode = 'P0001'; end if;
    begin
      insert into public.review_drafts (checkin_id, workspace_id, note, updated_by) values (c.id, c.workspace_id, v, me);
    exception when unique_violation then raise exception 'draft_conflict' using errcode = 'P0001';
    end;
    return 1;
  end if;
  if expected_revision is distinct from d.revision then raise exception 'draft_conflict' using errcode = 'P0001'; end if;
  update public.review_drafts set note = v, revision = d.revision + 1, updated_at = now(), updated_by = me where checkin_id = c.id;
  return d.revision + 1;
end $$;
revoke all on function public.save_review_note(uuid, integer, text) from public;
grant execute on function public.save_review_note(uuid, integer, text) to authenticated;

-- Sends the saved draft once, with its personal note. The same as send_review, except that a reply may be the note
-- alone (no template messages). The same send_key again returns 'already_sent'.
create function public.send_review_with_note(checkin uuid, send_key uuid, expected_revision integer)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.weekly_checkins; me uuid; d public.review_drafts; prior uuid; client_mid uuid; n integer;
begin
  c := app.review_owner(checkin);
  me := app.membership_id(c.workspace_id, array['owner']::public.member_role[]);
  if send_key is null then raise exception 'send_key_missing' using errcode = 'P0001'; end if;
  select * into d from public.review_drafts where checkin_id = c.id for update;
  select r.send_key into prior from public.checkin_reviews r where r.checkin_id = c.id;
  if found then
    if prior = send_review_with_note.send_key then return 'already_sent'; end if;
    raise exception 'already_reviewed' using errcode = 'P0001';
  end if;
  if d.checkin_id is null or d.revision is distinct from expected_revision then raise exception 'draft_conflict' using errcode = 'P0001'; end if;
  n := coalesce(array_length(d.template_ids, 1), 0);
  if (n = 0 and d.note is null)
     or (select count(*) from public.feedback_templates f where f.id = any (d.template_ids) and f.active) <> n then
    raise exception 'templates_invalid' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(d.actions) a where (a ->> 'due_on')::date < app.local_today(c.workspace_id)) then
    raise exception 'action_date_past' using errcode = 'P0001';
  end if;
  insert into public.checkin_reviews (checkin_id, workspace_id, reviewer_id, send_key, note) values (c.id, c.workspace_id, me, send_review_with_note.send_key, d.note);
  insert into public.checkin_review_items (workspace_id, checkin_id, position, template_id, body_snapshot)
  select c.workspace_id, c.id, t.ord, f.id, f.body from unnest(d.template_ids) with ordinality as t (id, ord) join public.feedback_templates f on f.id = t.id;
  insert into public.client_actions (workspace_id, client_id, checkin_id, template_id, body_snapshot, due_on)
  select c.workspace_id, c.client_id, c.id, t.id, t.body, (a ->> 'due_on')::date
  from jsonb_array_elements(d.actions) a join public.action_templates t on t.id = (a ->> 'template_id')::uuid;
  if d.steps_target is not null then perform public.set_target(c.client_id, 'steps', d.steps_target, app.local_today(c.workspace_id)); end if;
  delete from public.review_drafts where checkin_id = c.id;
  select cp.membership_id into client_mid from public.client_profiles cp where cp.id = c.client_id;
  insert into public.notifications (workspace_id, recipient_id, kind) values (c.workspace_id, client_mid, 'feedback_sent');
  if d.note is not null then
    insert into public.ai_events (workspace_id, actor, kind, client_id) values (c.workspace_id, me, 'reply_sent_with_note', c.client_id);
  end if;
  return 'sent';
end $$;
revoke all on function public.send_review_with_note(uuid, uuid, integer) from public;
grant execute on function public.send_review_with_note(uuid, uuid, integer) to authenticated;

-- ---------- export: the client's own notes ----------
alter function app.client_export(uuid) rename to client_export_v13;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v13(client) || jsonb_build_object(
    'feedback_notes', coalesce((select jsonb_agg(jsonb_build_object('week', c.week_start, 'note', r.note, 'sent_at', r.reviewed_at) order by c.week_start)
                                from public.checkin_reviews r join public.weekly_checkins c on c.id = r.checkin_id
                                where c.client_id = client and r.note is not null), '[]'))
$$;
revoke all on function app.client_export_v13(uuid), app.client_export(uuid) from public, anon, authenticated;
