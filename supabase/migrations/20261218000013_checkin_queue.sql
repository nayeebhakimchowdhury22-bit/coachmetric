-- CM07 check-in queue (alignment spec, phase 1).
--   * a client can ask to skip a week's check-in, with a reason from a fixed list (no free text)
--   * the coach approves or declines; an approved skip takes the week off the "missing" list
-- Queue filters are read-only views over existing tables and need no schema.

create table public.checkin_skip_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  week_start date not null check (extract(isodow from week_start) = 1),
  reason text not null check (reason in ('travel', 'illness', 'holiday', 'busy', 'other')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid,
  unique (client_id, week_start),
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade,
  foreign key (workspace_id, decided_by) references public.memberships (workspace_id, id)
);
create index checkin_skip_requests_pending on public.checkin_skip_requests (workspace_id, requested_at) where status = 'pending';
alter table public.checkin_skip_requests enable row level security;
revoke all on public.checkin_skip_requests from anon, authenticated;
grant select on public.checkin_skip_requests to authenticated;
create policy owner_or_self_read on public.checkin_skip_requests for select to authenticated
  using ((select app.is_owner(workspace_id)) or client_id = (select app.my_client(workspace_id)));

-- The client asks to skip last week's check-in (still open) or this week's (not yet open).
-- Asking again for the same week after a decline or withdrawal reopens the request.
create function public.request_checkin_skip(ws uuid, week date, reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid; this_week date; rid uuid; prior public.checkin_skip_requests;
begin
  me := app.my_active_client(ws);
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('skip:' || me, 10, 86400);
  this_week := app.local_today(ws) - (extract(isodow from app.local_today(ws))::int - 1);
  if week is null or week not in (this_week, this_week - 7) then
    raise exception 'week_out_of_window' using errcode = 'P0001';
  end if;
  if reason is null or reason not in ('travel', 'illness', 'holiday', 'busy', 'other') then
    raise exception 'skip_reason_invalid' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.weekly_checkins k where k.client_id = me and k.week_start = week) then
    raise exception 'already_submitted' using errcode = 'P0001';
  end if;
  select * into prior from public.checkin_skip_requests s where s.client_id = me and s.week_start = week for update;
  if prior.id is not null then
    if prior.status in ('pending', 'approved') then raise exception 'skip_already_requested' using errcode = 'P0001'; end if;
    update public.checkin_skip_requests
       set reason = request_checkin_skip.reason, status = 'pending', requested_at = now(), decided_at = null, decided_by = null
     where id = prior.id;
    return prior.id;
  end if;
  insert into public.checkin_skip_requests (workspace_id, client_id, week_start, reason)
    values (ws, me, week, request_checkin_skip.reason) returning id into rid;
  return rid;
end $$;
revoke all on function public.request_checkin_skip(uuid, date, text) from public;
grant execute on function public.request_checkin_skip(uuid, date, text) to authenticated;

-- The client takes back a pending request.
create function public.withdraw_checkin_skip(request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.checkin_skip_requests;
begin
  select * into r from public.checkin_skip_requests where id = request for update;
  if r.id is null or r.client_id is distinct from app.my_active_client(r.workspace_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if r.status <> 'pending' then raise exception 'request_closed' using errcode = 'P0001'; end if;
  update public.checkin_skip_requests set status = 'withdrawn', decided_at = now() where id = r.id;
end $$;
revoke all on function public.withdraw_checkin_skip(uuid) from public;
grant execute on function public.withdraw_checkin_skip(uuid) to authenticated;

-- The coach approves or declines a pending request.
create function public.decide_checkin_skip(request uuid, approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.checkin_skip_requests; me uuid;
begin
  select * into r from public.checkin_skip_requests where id = request for update;
  me := case when r.id is null then null else app.membership_id(r.workspace_id, array['owner']::public.member_role[]) end;
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status <> 'pending' or approve is null then raise exception 'request_closed' using errcode = 'P0001'; end if;
  update public.checkin_skip_requests
     set status = case when approve then 'approved' else 'declined' end, decided_at = now(), decided_by = me
   where id = r.id;
end $$;
revoke all on function public.decide_checkin_skip(uuid, boolean) from public;
grant execute on function public.decide_checkin_skip(uuid, boolean) to authenticated;

-- ---------- export includes skip requests ----------
create or replace function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_base(client) || jsonb_build_object(
    'actions', coalesce((select jsonb_agg(jsonb_build_object('action', a.body_snapshot, 'due_on', a.due_on,
                 'completed_at', a.completed_at, 'set_at', a.created_at) order by a.due_on, a.created_at)
                 from public.client_actions a where a.client_id = client), '[]'),
    'skip_requests', coalesce((select jsonb_agg(jsonb_build_object('week_start', s.week_start, 'reason', s.reason,
                 'status', s.status, 'requested_at', s.requested_at, 'decided_at', s.decided_at) order by s.week_start)
                 from public.checkin_skip_requests s where s.client_id = client), '[]'))
$$;
