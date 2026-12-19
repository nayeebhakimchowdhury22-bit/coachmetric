-- CM17 coach noticeboard (alignment spec, phase 3).
--   * a coach writes posts (updates), guides (reusable text with an optional video link), events (date, time,
--     time zone, and a place or an online link) and polls (2 to 6 options)
--   * each item is a draft, published or archived; only published items reach clients
--   * the audience is Everyone (every active client, including clients who join later) or chosen clients,
--     stored as explicit client ids
--   * visibility is checked on every read (row-level security) and every response (the functions below);
--     archived clients and clients taken off the list see nothing, even from an old link
--   * an event takes one answer per client (going or can't make it) and a poll one vote per client; answering
--     again changes the answer in place, so it is never counted twice
--   * named answers are readable by the workspace owner only; clients get counts, never names
--   * publishing sends an in-app alert to the clients who can see the item (once per item and client)
-- PDF files in guides are not built (file uploads wait for the privacy review). Clients answer with fixed choices
-- only (no free text).

create table public.board_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('post', 'guide', 'event', 'poll')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null default '' check (char_length(body) <= 4000),
  link_url text check (char_length(link_url) <= 500 and link_url ~ '^https://[^[:space:]<>"]+$'),
  starts_at timestamptz,
  ends_at timestamptz,
  time_zone text,
  place text check (char_length(btrim(place)) between 1 and 120),
  audience text not null default 'everyone' check (audience in ('everyone', 'selected')),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  pinned boolean not null default false,
  published_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, created_by) references public.memberships (workspace_id, id),
  -- Only events have a time and a place; an event always has a start, a time zone, and a place or a link.
  check (kind = 'event' or (starts_at is null and ends_at is null and time_zone is null and place is null)),
  check (kind <> 'event' or (starts_at is not null and time_zone is not null and (place is not null or link_url is not null))),
  check (ends_at is null or ends_at > starts_at),
  check (status <> 'published' or published_at is not null)
);
create index board_items_feed on public.board_items (workspace_id, status, published_at desc);

create table public.board_recipients (
  item_id uuid not null,
  workspace_id uuid not null,
  client_id uuid not null,
  primary key (item_id, client_id),
  foreign key (workspace_id, item_id) references public.board_items (workspace_id, id) on delete cascade,
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create index board_recipients_client on public.board_recipients (client_id);

create table public.board_poll_options (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.board_items (id) on delete cascade,
  position smallint not null check (position between 1 and 6),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  unique (item_id, position),
  unique (item_id, id)
);

create table public.board_votes (
  item_id uuid not null,
  workspace_id uuid not null,
  client_id uuid not null,
  option_id uuid not null,
  updated_at timestamptz not null default now(),
  primary key (item_id, client_id),
  foreign key (workspace_id, item_id) references public.board_items (workspace_id, id) on delete cascade,
  foreign key (item_id, option_id) references public.board_poll_options (item_id, id) on delete cascade,
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create index board_votes_client on public.board_votes (client_id);

create table public.board_rsvps (
  item_id uuid not null,
  workspace_id uuid not null,
  client_id uuid not null,
  response text not null check (response in ('going', 'not_going')),
  updated_at timestamptz not null default now(),
  primary key (item_id, client_id),
  foreign key (workspace_id, item_id) references public.board_items (workspace_id, id) on delete cascade,
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade
);
create index board_rsvps_client on public.board_rsvps (client_id);

-- Whether the caller, as an active client of the workspace, is in an item's audience. Archived clients never are.
-- Everyone means every active client at the moment of reading, so a client who joins later is included.
create function app.board_open_to_me(ws uuid, item uuid, audience text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select audience = 'everyone'
                       or exists (select 1 from public.board_recipients r where r.item_id = item and r.client_id = me.c)
                   from (select app.my_active_client(ws) c) me where me.c is not null), false)
$$;
revoke all on function app.board_open_to_me(uuid, uuid, text) from public, anon;
grant execute on function app.board_open_to_me(uuid, uuid, text) to authenticated;

alter table public.board_items enable row level security;
alter table public.board_recipients enable row level security;
alter table public.board_poll_options enable row level security;
alter table public.board_votes enable row level security;
alter table public.board_rsvps enable row level security;
revoke all on public.board_items, public.board_recipients, public.board_poll_options, public.board_votes, public.board_rsvps from anon, authenticated;
grant select on public.board_items, public.board_recipients, public.board_poll_options, public.board_votes, public.board_rsvps to authenticated;
create policy owner_or_audience on public.board_items for select to authenticated
  using ((select app.is_owner(workspace_id)) or (status = 'published' and app.board_open_to_me(workspace_id, id, audience)));
-- Who an item was sent to is the coach's business only.
create policy owner_read on public.board_recipients for select to authenticated
  using ((select app.is_owner(workspace_id)));
create policy via_item on public.board_poll_options for select to authenticated
  using (exists (select 1 from public.board_items i where i.id = item_id));
-- Named answers: the owner sees everyone's, a client only their own.
create policy owner_or_self_read on public.board_votes for select to authenticated
  using ((select app.is_owner(workspace_id)) or client_id = (select app.my_client(workspace_id)));
create policy owner_or_self_read on public.board_rsvps for select to authenticated
  using ((select app.is_owner(workspace_id)) or client_id = (select app.my_client(workspace_id)));
create trigger audit after insert or update or delete on public.board_items for each row execute function app.audit_trigger();

-- ---------- alerts ----------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'checkin_submitted', 'skip_requested', 'rights_requested', 'client_joined', 'intake_completed',
  'feedback_sent', 'programme_assigned', 'board_posted', 'reminder'));

-- Alerts every client who can see a published item and has not had an alert for it yet.
create function app.board_alert(item uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.board_items; c record;
begin
  select * into i from public.board_items where id = item;
  if i.id is null or i.status <> 'published' then return; end if;
  for c in select cp.id, cp.membership_id from public.client_profiles cp
            where cp.workspace_id = i.workspace_id and cp.archived_at is null
              and (i.audience = 'everyone' or exists (select 1 from public.board_recipients r where r.item_id = i.id and r.client_id = cp.id)) loop
    perform app.notify(i.workspace_id, c.membership_id, 'board_posted', 'board:' || i.id, c.id, i.id);
  end loop;
end $$;
revoke all on function app.board_alert(uuid) from public, anon, authenticated;

create or replace function public.set_alert_mute(ws uuid, p_kind text, muted boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  select * into m from public.memberships where id = app.membership_id(ws, array['owner', 'client']::public.member_role[]);
  if m.id is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if muted is null or not (
       (m.role = 'owner' and p_kind in ('checkin_submitted', 'skip_requested', 'rights_requested', 'client_joined', 'intake_completed'))
    or (m.role = 'client' and p_kind in ('feedback_sent', 'programme_assigned', 'board_posted'))) then
    raise exception 'alert_kind_invalid' using errcode = 'P0001';
  end if;
  if muted then
    insert into public.notification_mutes (membership_id, kind) values (m.id, p_kind) on conflict do nothing;
  else
    delete from public.notification_mutes where membership_id = m.id and kind = p_kind;
  end if;
end $$;

-- ---------- coach functions ----------
-- Creates (item null) or changes an item. New items start as drafts. The kind is fixed once created.
-- Event times are given as local wall-clock times in the event's own time zone.
-- recipients: the chosen clients when audience is 'selected' (active clients of this workspace, 1 to 500).
-- options: the poll's choices in order (2 to 6); they cannot change once anyone has voted.
create function public.save_board_item(ws uuid, item uuid, kind text, title text, body text, link_url text,
  starts_local timestamp, ends_local timestamp, time_zone text, place text, audience text, recipients uuid[], options text[], pinned boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  mid uuid := app.membership_id(ws, array['owner']::public.member_role[]);
  cur public.board_items; iid uuid; s timestamptz; e timestamptz; tz text; pl text; lnk text; opts text[]; old text[]; people uuid[];
begin
  if mid is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('board:' || mid, 200, 3600);
  if kind is null or kind not in ('post', 'guide', 'event', 'poll') or audience is null or audience not in ('everyone', 'selected') then
    raise exception 'board_fields_invalid' using errcode = 'P0001';
  end if;
  if title is null or char_length(btrim(title)) not between 1 and 120 then raise exception 'board_title_invalid' using errcode = 'P0001'; end if;
  if char_length(coalesce(body, '')) > 4000 then raise exception 'board_body_too_long' using errcode = 'P0001'; end if;
  lnk := nullif(btrim(link_url), '');
  if lnk is not null and (char_length(lnk) > 500 or lnk !~ '^https://[^[:space:]<>"]+$') then raise exception 'board_link_invalid' using errcode = 'P0001'; end if;

  if kind = 'event' then
    tz := nullif(btrim(time_zone), '');
    pl := nullif(btrim(place), '');
    if tz is null or not exists (select 1 from pg_catalog.pg_timezone_names n where n.name = tz) then raise exception 'board_time_zone_invalid' using errcode = 'P0001'; end if;
    if starts_local is null then raise exception 'board_event_time_missing' using errcode = 'P0001'; end if;
    if pl is null and lnk is null then raise exception 'board_event_place_missing' using errcode = 'P0001'; end if;
    if char_length(pl) > 120 then raise exception 'board_fields_invalid' using errcode = 'P0001'; end if;
    s := starts_local at time zone tz;
    e := ends_local at time zone tz;
    if e is not null and e <= s then raise exception 'board_event_end_invalid' using errcode = 'P0001'; end if;
  end if;

  if kind = 'poll' then
    select coalesce(array_agg(btrim(o) order by n), '{}') into opts from unnest(options) with ordinality u(o, n) where nullif(btrim(o), '') is not null;
    if cardinality(opts) not between 2 and 6 or exists (select 1 from unnest(opts) o where char_length(o) > 80)
       or (select count(distinct lower(o)) from unnest(opts) o) <> cardinality(opts) then
      raise exception 'board_poll_options_invalid' using errcode = 'P0001';
    end if;
  elsif cardinality(options) > 0 then
    raise exception 'board_fields_invalid' using errcode = 'P0001';
  end if;

  if audience = 'selected' then
    select coalesce(array_agg(distinct r), '{}') into people from unnest(recipients) r where r is not null;
    if cardinality(people) not between 1 and 500 then raise exception 'board_recipients_invalid' using errcode = 'P0001'; end if;
    if (select count(*) from public.client_profiles cp where cp.workspace_id = ws and cp.archived_at is null and cp.id = any (people)) <> cardinality(people) then
      raise exception 'board_recipients_invalid' using errcode = 'P0001';
    end if;
  elsif cardinality(recipients) > 0 then
    raise exception 'board_recipients_invalid' using errcode = 'P0001';
  end if;

  if item is null then
    insert into public.board_items (workspace_id, kind, title, body, link_url, starts_at, ends_at, time_zone, place, audience, pinned, created_by)
      values (ws, kind, btrim(title), coalesce(body, ''), lnk, s, e, tz, pl, audience, coalesce(pinned, false), mid)
      returning id into iid;
  else
    select * into cur from public.board_items b where b.id = item and b.workspace_id = ws for update;
    if cur.id is null then raise exception 'board_not_found' using errcode = 'P0001'; end if;
    if cur.kind <> save_board_item.kind then raise exception 'board_kind_locked' using errcode = 'P0001'; end if;
    if cur.status = 'archived' then raise exception 'board_archived' using errcode = 'P0001'; end if;
    update public.board_items b set title = btrim(save_board_item.title), body = coalesce(save_board_item.body, ''), link_url = lnk,
      starts_at = s, ends_at = e, time_zone = tz, place = pl, audience = save_board_item.audience, pinned = coalesce(save_board_item.pinned, false),
      updated_at = now()
     where b.id = cur.id;
    iid := cur.id;
  end if;

  if kind = 'poll' then
    select coalesce(array_agg(o.label order by o.position), '{}') into old from public.board_poll_options o where o.item_id = iid;
    if old is distinct from opts then
      if exists (select 1 from public.board_votes v where v.item_id = iid) then raise exception 'board_poll_locked' using errcode = 'P0001'; end if;
      delete from public.board_poll_options o where o.item_id = iid;
      insert into public.board_poll_options (item_id, position, label) select iid, n, o from unnest(opts) with ordinality u(o, n);
    end if;
  end if;

  delete from public.board_recipients r where r.item_id = iid and (audience = 'everyone' or r.client_id <> all (people));
  if audience = 'selected' then
    insert into public.board_recipients (item_id, workspace_id, client_id) select iid, ws, p from unnest(people) p on conflict do nothing;
  end if;
  perform app.board_alert(iid); -- a published item reaches anyone newly added
  return iid;
end $$;
revoke all on function public.save_board_item(uuid, uuid, text, text, text, text, timestamp, timestamp, text, text, text, uuid[], text[], boolean) from public;
grant execute on function public.save_board_item(uuid, uuid, text, text, text, text, timestamp, timestamp, text, text, text, uuid[], text[], boolean) to authenticated;

-- publish (a draft or an archived item), archive (hides it from clients; answers are kept), restore (archived
-- back to draft), delete (a draft that was never published).
create function public.set_board_status(ws uuid, item uuid, action text)
returns void language plpgsql security definer set search_path = '' as $$
declare mid uuid := app.membership_id(ws, array['owner']::public.member_role[]); cur public.board_items;
begin
  if mid is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('board:' || mid, 200, 3600);
  select * into cur from public.board_items b where b.id = item and b.workspace_id = ws for update;
  if cur.id is null then raise exception 'board_not_found' using errcode = 'P0001'; end if;
  if action = 'publish' then
    if cur.kind = 'poll' and (select count(*) from public.board_poll_options o where o.item_id = cur.id) < 2 then
      raise exception 'board_poll_options_invalid' using errcode = 'P0001';
    end if;
    update public.board_items set status = 'published', published_at = coalesce(published_at, now()), updated_at = now() where id = cur.id;
    perform app.board_alert(cur.id);
  elsif action = 'archive' then
    update public.board_items set status = 'archived', pinned = false, updated_at = now() where id = cur.id;
  elsif action = 'restore' then
    if cur.status <> 'archived' then raise exception 'board_fields_invalid' using errcode = 'P0001'; end if;
    update public.board_items set status = 'draft', updated_at = now() where id = cur.id;
  elsif action = 'delete' then
    if cur.published_at is not null then raise exception 'board_published_before' using errcode = 'P0001'; end if;
    delete from public.board_items where id = cur.id;
  else
    raise exception 'board_fields_invalid' using errcode = 'P0001';
  end if;
end $$;
revoke all on function public.set_board_status(uuid, uuid, text) from public;
grant execute on function public.set_board_status(uuid, uuid, text) to authenticated;

-- ---------- answers ----------
-- One vote per client and poll; voting again moves the vote.
create function public.board_vote(ws uuid, item uuid, choice uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); i public.board_items;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into i from public.board_items b where b.id = item and b.workspace_id = ws;
  if i.id is null or i.status <> 'published' or i.kind <> 'poll' or not app.board_open_to_me(ws, i.id, i.audience) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.board_poll_options o where o.id = choice and o.item_id = i.id) then
    raise exception 'board_option_invalid' using errcode = 'P0001';
  end if;
  perform app.rate_limit('boardanswer:' || me, 120, 3600);
  insert into public.board_votes (item_id, workspace_id, client_id, option_id) values (i.id, ws, me, choice)
    on conflict (item_id, client_id) do update set option_id = excluded.option_id, updated_at = now();
end $$;
revoke all on function public.board_vote(uuid, uuid, uuid) from public;
grant execute on function public.board_vote(uuid, uuid, uuid) to authenticated;

-- One answer per client and event, until the event starts; answering again changes it.
create function public.board_rsvp(ws uuid, item uuid, response text)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.my_active_client(ws); i public.board_items;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into i from public.board_items b where b.id = item and b.workspace_id = ws;
  if i.id is null or i.status <> 'published' or i.kind <> 'event' or not app.board_open_to_me(ws, i.id, i.audience) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if response is null or response not in ('going', 'not_going') then raise exception 'board_fields_invalid' using errcode = 'P0001'; end if;
  if now() >= i.starts_at then raise exception 'board_event_started' using errcode = 'P0001'; end if;
  perform app.rate_limit('boardanswer:' || me, 120, 3600);
  insert into public.board_rsvps (item_id, workspace_id, client_id, response) values (i.id, ws, me, response)
    on conflict (item_id, client_id) do update set response = excluded.response, updated_at = now();
end $$;
revoke all on function public.board_rsvp(uuid, uuid, text) from public;
grant execute on function public.board_rsvp(uuid, uuid, text) to authenticated;

-- Answer counts for items the caller can see: per poll option id, or 'going' / 'not_going' for events.
-- Counts only, never who answered.
create function public.board_counts(ws uuid, items uuid[])
returns table (item_id uuid, answer text, n integer) language sql stable security definer set search_path = '' as $$
  with seen as (
    select b.id from public.board_items b
     where b.workspace_id = ws and b.id = any (items) and cardinality(items) <= 200
       and (app.is_owner(ws) or (b.status = 'published' and app.board_open_to_me(ws, b.id, b.audience)))
  )
  select v.item_id, v.option_id::text, count(*)::integer from public.board_votes v join seen on seen.id = v.item_id group by 1, 2
  union all
  select r.item_id, r.response, count(*)::integer from public.board_rsvps r join seen on seen.id = r.item_id group by 1, 2
$$;
revoke all on function public.board_counts(uuid, uuid[]) from public;
grant execute on function public.board_counts(uuid, uuid[]) to authenticated;

-- ---------- export ----------
alter function app.client_export(uuid) rename to client_export_v9;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v9(client) || jsonb_build_object(
    'board_votes', coalesce((select jsonb_agg(jsonb_build_object('poll', b.title, 'choice', o.label, 'answered_at', v.updated_at) order by v.updated_at)
               from public.board_votes v join public.board_items b on b.id = v.item_id join public.board_poll_options o on o.id = v.option_id
              where v.client_id = client), '[]'),
    'board_event_answers', coalesce((select jsonb_agg(jsonb_build_object('event', b.title, 'starts_at', b.starts_at, 'answer', r.response, 'answered_at', r.updated_at) order by r.updated_at)
               from public.board_rsvps r join public.board_items b on b.id = r.item_id
              where r.client_id = client), '[]'))
$$;
revoke all on function app.client_export(uuid) from public, anon, authenticated;
