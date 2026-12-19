-- Direct messages between a coach and each client (CM16).
--   * one conversation per client; off until the coach turns it on for that client (in bulk or one by one)
--   * when it is on, either side can write: plain text up to 2,000 characters (web links are shown as links)
--   * every send checks again that messaging is on, the client is active and the person is who they say
--   * turning it off or pausing the client stops new messages straight away; what was already written stays
--     readable to both sides
--   * read position per side, so each side sees unread counts; the coach's hours and usual reply time are
--     shown at the top of the client's conversation
--   * a new message raises one in-app alert until the other side reads the conversation (no email, no push)
--   * the client's data download includes their messages; erasing the client removes them
-- No outside chat service is involved.

alter table public.workspaces
  add column message_hours text check (message_hours is null or char_length(message_hours) between 1 and 120),
  add column reply_hours integer check (reply_hours is null or reply_hours between 1 and 168);

create table public.message_threads (
  client_id uuid primary key references public.client_profiles (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  enabled boolean not null default false,
  coach_read_at timestamptz,
  client_read_at timestamptz,
  last_message_at timestamptz,
  changed_at timestamptz not null default now()
);
create index message_threads_ws on public.message_threads (workspace_id, last_message_at desc nulls last);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null references public.message_threads (client_id) on delete cascade,
  from_coach boolean not null,
  sender_id uuid not null,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index messages_thread on public.messages (client_id, created_at desc);

alter table public.message_threads enable row level security;
alter table public.messages enable row level security;
revoke all on public.message_threads, public.messages from public, anon, authenticated;
grant select on public.message_threads, public.messages to authenticated;
create policy owner_or_self_read on public.message_threads for select to authenticated using (
  workspace_id in (select app.owned_workspaces())
  or (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r));
create policy owner_or_self_read on public.messages for select to authenticated using (
  workspace_id in (select app.owned_workspaces())
  or (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r));

-- ---------- alerts ----------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'checkin_submitted', 'skip_requested', 'rights_requested', 'client_joined', 'intake_completed',
  'feedback_sent', 'programme_assigned', 'board_posted', 'reminder', 'message_received'));

create or replace function public.set_alert_mute(ws uuid, p_kind text, muted boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  select * into m from public.memberships where id = app.membership_id(ws, array['owner', 'client']::public.member_role[]);
  if m.id is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if muted is null or not (
       (m.role = 'owner' and p_kind in ('checkin_submitted', 'skip_requested', 'rights_requested', 'client_joined', 'intake_completed', 'message_received'))
    or (m.role = 'client' and p_kind in ('feedback_sent', 'programme_assigned', 'board_posted', 'message_received'))) then
    raise exception 'alert_kind_invalid' using errcode = 'P0001';
  end if;
  if muted then
    insert into public.notification_mutes (membership_id, kind) values (m.id, p_kind) on conflict do nothing;
  else
    delete from public.notification_mutes where membership_id = m.id and kind = p_kind;
  end if;
end $$;

-- ---------- coach settings ----------
-- Turns messaging on or off for some clients (active clients of this workspace, 1 to 500 at a time).
create function public.set_messaging(ws uuid, clients uuid[], p_on boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_on is null or clients is null or cardinality(clients) not between 1 and 500
     or exists (select 1 from unnest(clients) c where not exists (
       select 1 from public.client_profiles cp where cp.id = c and cp.workspace_id = ws and (cp.archived_at is null or not p_on))) then
    raise exception 'messaging_clients_invalid' using errcode = 'P0001';
  end if;
  insert into public.message_threads (client_id, workspace_id, enabled, changed_at)
    select c, ws, p_on, now() from unnest(clients) c
  on conflict (client_id) do update set enabled = excluded.enabled, changed_at = now()
    where public.message_threads.enabled is distinct from excluded.enabled;
  get diagnostics n = row_count;
  perform app.write_audit(ws, case when p_on then 'messaging_on' else 'messaging_off' end, 'workspace', ws::text);
  return n;
end $$;
revoke all on function public.set_messaging(uuid, uuid[], boolean) from public, anon;
grant execute on function public.set_messaging(uuid, uuid[], boolean) to authenticated;

create function public.save_message_settings(ws uuid, p_hours text, p_reply_hours integer)
returns void language plpgsql security definer set search_path = '' as $$
declare h text := nullif(btrim(coalesce(p_hours, '')), '');
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if (h is not null and char_length(h) > 120) or (p_reply_hours is not null and p_reply_hours not between 1 and 168) then
    raise exception 'message_settings_invalid' using errcode = 'P0001';
  end if;
  update public.workspaces set message_hours = h, reply_hours = p_reply_hours, updated_at = now() where id = ws;
end $$;
revoke all on function public.save_message_settings(uuid, text, integer) from public, anon;
grant execute on function public.save_message_settings(uuid, text, integer) to authenticated;

-- ---------- sending and reading ----------
-- The coach writes to `client`; a client writes to their own conversation (client is ignored for them).
create function public.send_message(ws uuid, client uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  owner_mid uuid := app.membership_id(ws, array['owner']::public.member_role[]);
  me_client uuid := app.my_active_client(ws);
  target uuid; t public.message_threads; cp public.client_profiles; b text := btrim(coalesce(p_body, '')); mid uuid; recipient uuid;
begin
  if owner_mid is not null then target := client;
  elsif me_client is not null then target := me_client;
  else raise exception 'forbidden' using errcode = '42501'; end if;
  select * into cp from public.client_profiles where id = target and workspace_id = ws;
  if cp.id is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into t from public.message_threads where client_id = target for update;
  if t.client_id is null or not t.enabled or cp.archived_at is not null then raise exception 'messaging_off' using errcode = 'P0001'; end if;
  if char_length(b) not between 1 and 2000 then raise exception 'message_invalid' using errcode = 'P0001'; end if;
  perform app.rate_limit('msg:' || coalesce(owner_mid, cp.membership_id), 120, 3600);
  insert into public.messages (workspace_id, client_id, from_coach, sender_id, body)
    values (ws, target, owner_mid is not null, auth.uid(), b) returning id into mid;
  update public.message_threads set last_message_at = now(),
    coach_read_at = case when owner_mid is not null then now() else coach_read_at end,
    client_read_at = case when owner_mid is null then now() else client_read_at end
    where client_id = target;
  -- One alert per unread stretch: none if the other side already has an unread message alert for this conversation.
  recipient := case when owner_mid is not null then cp.membership_id else app.owner_membership(ws) end;
  if not exists (select 1 from public.notifications n where n.recipient_id = recipient and n.kind = 'message_received'
                   and n.client_id = target and n.read_at is null) then
    perform app.notify(ws, recipient, 'message_received', 'msg:' || mid, target, mid);
  end if;
  return mid;
end $$;
revoke all on function public.send_message(uuid, uuid, text) from public, anon;
grant execute on function public.send_message(uuid, uuid, text) to authenticated;

-- Marks the conversation read for the caller's side, and its message alerts with it.
create function public.read_messages(ws uuid, client uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare owner_mid uuid := app.membership_id(ws, array['owner']::public.member_role[]);
        me uuid := app.my_client(ws); target uuid; recipient uuid;
begin
  if owner_mid is not null then target := client; recipient := owner_mid;
  elsif me is not null then target := me; recipient := app.membership_id(ws, array['client']::public.member_role[]);
  else raise exception 'forbidden' using errcode = '42501'; end if;
  if owner_mid is not null then
    update public.message_threads set coach_read_at = now() where client_id = target and workspace_id = ws;
  else
    update public.message_threads set client_read_at = now() where client_id = target and workspace_id = ws;
  end if;
  update public.notifications set read_at = now()
   where recipient_id = recipient and kind = 'message_received' and client_id = target and read_at is null;
end $$;
revoke all on function public.read_messages(uuid, uuid) from public, anon;
grant execute on function public.read_messages(uuid, uuid) to authenticated;

-- ---------- export ----------
alter function app.client_export(uuid) rename to client_export_v11;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v11(client) || jsonb_build_object(
    'messages', coalesce((select jsonb_agg(jsonb_build_object('from', case when m.from_coach then 'coach' else 'you' end, 'sent_at', m.created_at, 'text', m.body)
               order by m.created_at) from public.messages m where m.client_id = client), '[]'))
$$;
revoke all on function app.client_export(uuid) from public, anon, authenticated;
