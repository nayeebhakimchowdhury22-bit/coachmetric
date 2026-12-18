-- CoachMetric spreadsheet import, first batch (P08): a client list (name and email) only.
--   * Off unless the founder switches app_controls.imports on. Owner only, with MFA.
--   * No health data, no history, no invitations: imported people become "planned clients" on the
--     Invite page, and the coach invites each one when ready (the usual consent flow then applies).
--   * Stage -> preview with a reason per row -> cancel (no writes) or commit with the exact count.
--   * Commit is one transaction, locked per business, and safe to repeat. Staged rows expire after
--     24 hours and are deleted at commit or cancel; only counts are kept.
--   * Never merges by name. An email already in the business is reported, not changed.
--   * Undo removes the planned clients from that import that are still planned; anyone already
--     invited or removed since is left alone.
-- Additive only.

create table public.import_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id),
  created_by uuid not null,
  status text not null default 'staged' check (status in ('staged', 'cancelled', 'committed', 'reversed', 'expired')),
  file_bytes integer not null check (file_bytes between 0 and 102400),
  input_rows integer not null check (input_rows between 0 and 200),
  valid_rows integer not null default 0,
  accepted_rows integer,
  removed_on_undo integer,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  committed_at timestamptz,
  unique (workspace_id, id),
  foreign key (workspace_id, created_by) references public.memberships (workspace_id, id)
);
create index import_jobs_ws on public.import_jobs (workspace_id, created_at desc);

create table public.import_rows (
  job_id uuid not null,
  workspace_id uuid not null,
  row_no integer not null check (row_no between 1 and 200),
  display_name text,
  email text,
  outcome text not null check (outcome in ('ok', 'name_missing', 'name_too_long', 'email_invalid', 'duplicate_in_file',
    'already_client', 'already_invited', 'already_planned', 'over_capacity')),
  primary key (job_id, row_no),
  foreign key (workspace_id, job_id) references public.import_jobs (workspace_id, id) on delete cascade
);

create table public.planned_clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id),
  display_name text not null check (char_length(display_name) between 1 and 80),
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  import_job_id uuid,
  created_at timestamptz not null default now(),
  unique (workspace_id, email),
  foreign key (workspace_id, import_job_id) references public.import_jobs (workspace_id, id)
);

do $$ begin
  execute 'alter table public.import_jobs enable row level security';
  execute 'alter table public.import_rows enable row level security';
  execute 'alter table public.planned_clients enable row level security';
  execute 'revoke all on public.import_jobs, public.import_rows, public.planned_clients from anon, authenticated';
end $$;
grant select on public.import_jobs, public.import_rows, public.planned_clients to authenticated;
create policy owner_read on public.import_jobs for select to authenticated using ((select app.is_owner(workspace_id)));
create policy owner_read on public.import_rows for select to authenticated using ((select app.is_owner(workspace_id)));
create policy owner_read on public.planned_clients for select to authenticated using ((select app.is_owner(workspace_id)));

-- Inviting a planned client (by any route) takes them off the planned list.
create function app.planned_to_invited()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.planned_clients where workspace_id = new.workspace_id and email = new.email;
  return new;
end $$;
create trigger planned_to_invited after insert on public.invitations
  for each row execute function app.planned_to_invited();

-- Why a row can't be imported (or 'ok'), against the database as it is now.
create function app.import_row_outcome(ws uuid, name text, mail text)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when name is null or char_length(trim(name)) = 0 then 'name_missing'
    when char_length(trim(name)) > 80 then 'name_too_long'
    when mail is null or mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(mail) > 254 then 'email_invalid'
    when exists (select 1 from public.memberships m join auth.users u on u.id = m.user_id
                 where m.workspace_id = ws and m.status <> 'removed' and lower(u.email) = mail) then 'already_client'
    when exists (select 1 from public.invitations i where i.workspace_id = ws and i.email = mail
                 and i.consumed_at is null and i.revoked_at is null and i.expires_at > now()) then 'already_invited'
    when exists (select 1 from public.planned_clients p where p.workspace_id = ws and p.email = mail) then 'already_planned'
    else 'ok'
  end
$$;
revoke all on function app.import_row_outcome(uuid, text, text) from public, anon, authenticated;

-- Places left for planned clients: plan places minus active clients, open invitations and planned clients.
create function app.places_left(ws uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select p.client_places from public.workspace_subscriptions s join public.plans p on p.code = s.plan
                   where s.workspace_id = ws and s.status in ('trialing', 'active')), 0)
       - (select count(*) from public.client_profiles where workspace_id = ws and archived_at is null)::int
       - (select count(*) from public.invitations where workspace_id = ws and consumed_at is null
            and revoked_at is null and expires_at > now())::int
       - (select count(*) from public.planned_clients where workspace_id = ws)::int
$$;
revoke all on function app.places_left(uuid) from public, anon, authenticated;

-- rows: [{"name": text, "email": text}] in file order, already parsed from CSV by the app.
create function public.import_stage(ws uuid, rows jsonb, file_bytes integer)
returns uuid language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare me uuid := app.membership_id(ws, array['owner']::public.member_role[]);
        job uuid; r jsonb; i int := 0; nm text; em text; outc text; room int; ok_n int := 0;
        seen text[] := '{}';
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if not app.control_on('imports') then raise exception 'paused' using errcode = 'P0001'; end if;
  if rows is null or jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) = 0 then raise exception 'import_empty' using errcode = 'P0001'; end if;
  if jsonb_array_length(rows) > 200 then raise exception 'import_too_many_rows' using errcode = 'P0001'; end if;
  if file_bytes is null or file_bytes > 102400 then raise exception 'import_too_large' using errcode = 'P0001'; end if;
  perform app.rate_limit('import:' || ws, 20, 3600);
  -- Expire old staged jobs for this business, removing their rows.
  update public.import_jobs set status = 'expired' where workspace_id = ws and status = 'staged' and expires_at < now();
  delete from public.import_rows ir using public.import_jobs j
    where j.id = ir.job_id and j.workspace_id = ws and j.status <> 'staged';

  insert into public.import_jobs (workspace_id, created_by, file_bytes, input_rows)
    values (ws, me, import_stage.file_bytes, jsonb_array_length(rows)) returning id into job;
  room := app.places_left(ws);
  for r in select value from jsonb_array_elements(rows) loop
    i := i + 1;
    nm := nullif(trim(r ->> 'name'), '');
    em := lower(trim(coalesce(r ->> 'email', '')));
    outc := app.import_row_outcome(ws, nm, em);
    if outc = 'ok' and em = any (seen) then outc := 'duplicate_in_file'; end if;
    if outc = 'ok' and ok_n >= room then outc := 'over_capacity'; end if;
    if outc = 'ok' then ok_n := ok_n + 1; seen := seen || em; end if;
    insert into public.import_rows (job_id, workspace_id, row_no, display_name, email, outcome)
      values (job, ws, i, left(nm, 120), left(em, 254), outc);
  end loop;
  update public.import_jobs set valid_rows = ok_n where id = job;
  perform app.write_audit(ws, 'import_stage', 'import_jobs', job::text);
  return job;
end $$;
revoke all on function public.import_stage(uuid, jsonb, integer) from public;
grant execute on function public.import_stage(uuid, jsonb, integer) to authenticated;

create function public.import_cancel(job uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare j public.import_jobs;
begin
  select * into j from public.import_jobs where id = job for update;
  if j.id is null or not app.is_owner(j.workspace_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if j.status <> 'staged' then raise exception 'import_not_staged' using errcode = 'P0001'; end if;
  delete from public.import_rows where job_id = job;
  update public.import_jobs set status = 'cancelled' where id = job;
end $$;
revoke all on function public.import_cancel(uuid) from public;
grant execute on function public.import_cancel(uuid) to authenticated;

-- expected: the number of people the owner confirmed on screen. Anything else changes nothing.
create function public.import_commit(job uuid, expected integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare j public.import_jobs; r record; n int := 0;
begin
  select * into j from public.import_jobs where id = job;
  if j.id is null or not app.is_owner(j.workspace_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not app.control_on('imports') then raise exception 'paused' using errcode = 'P0001'; end if;
  -- One import at a time per business.
  perform 1 from public.workspaces where id = j.workspace_id for update;
  select * into j from public.import_jobs where id = job for update;
  if j.status = 'committed' then
    return jsonb_build_object('job', j.id, 'input', j.input_rows, 'accepted', j.accepted_rows,
      'rejected', j.input_rows - j.accepted_rows, 'planned_total', (select count(*) from public.planned_clients where workspace_id = j.workspace_id), 'repeat', true);
  end if;
  if j.status <> 'staged' or j.expires_at < now() then raise exception 'import_not_staged' using errcode = 'P0001'; end if;
  if expected is distinct from j.valid_rows then raise exception 'import_count_mismatch' using errcode = 'P0001'; end if;
  if j.valid_rows = 0 then raise exception 'import_empty' using errcode = 'P0001'; end if;
  -- Check again against the business as it is now (another import or an invite may have happened).
  if exists (select 1 from public.import_rows ir where ir.job_id = job and ir.outcome = 'ok'
             and app.import_row_outcome(j.workspace_id, ir.display_name, ir.email) <> 'ok')
     or app.places_left(j.workspace_id) < j.valid_rows then
    raise exception 'import_changed' using errcode = 'P0001';
  end if;
  for r in select display_name, email from public.import_rows where job_id = job and outcome = 'ok' order by row_no loop
    insert into public.planned_clients (workspace_id, display_name, email, import_job_id)
      values (j.workspace_id, r.display_name, r.email, job);
    n := n + 1;
  end loop;
  delete from public.import_rows where job_id = job;
  update public.import_jobs set status = 'committed', accepted_rows = n, committed_at = now() where id = job;
  perform app.write_audit(j.workspace_id, 'import_commit', 'import_jobs', job::text);
  return jsonb_build_object('job', job, 'input', j.input_rows, 'accepted', n, 'rejected', j.input_rows - n,
    'planned_total', (select count(*) from public.planned_clients where workspace_id = j.workspace_id), 'repeat', false);
end $$;
revoke all on function public.import_commit(uuid, integer) from public;
grant execute on function public.import_commit(uuid, integer) to authenticated;

create function public.import_undo(job uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare j public.import_jobs; n int;
begin
  select * into j from public.import_jobs where id = job for update;
  if j.id is null or not app.is_owner(j.workspace_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if j.status <> 'committed' then raise exception 'import_not_committed' using errcode = 'P0001'; end if;
  delete from public.planned_clients where import_job_id = job;
  get diagnostics n = row_count;
  update public.import_jobs set status = 'reversed', removed_on_undo = n where id = job;
  perform app.write_audit(j.workspace_id, 'import_undo', 'import_jobs', job::text);
  return n;
end $$;
revoke all on function public.import_undo(uuid) from public;
grant execute on function public.import_undo(uuid) to authenticated;

create function public.remove_planned_client(planned uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  select workspace_id into ws from public.planned_clients where id = planned;
  if ws is null or not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.planned_clients where id = planned;
end $$;
revoke all on function public.remove_planned_client(uuid) from public;
grant execute on function public.remove_planned_client(uuid) to authenticated;

-- The app asks this to decide whether to show the import page. Reveals one switch, nothing else.
create function public.imports_on()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.control_on('imports')
$$;
revoke all on function public.imports_on() from public;
grant execute on function public.imports_on() to authenticated;
