-- CoachMetric rate limits (P11). Fixed windows counted in the database, so every app instance shares them.
--   * invitations: 30 an hour per business (resends included)
--   * data requests: 10 a day per person
--   * data downloads: 30 an hour per person
--   * erasures: 10 an hour per business
-- Sign-in codes are limited by Supabase Auth itself (Authentication > Rate Limits).
-- Additive only.

create table public.rate_counters (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, window_start)
);
alter table public.rate_counters enable row level security;
revoke all on public.rate_counters from anon, authenticated;

create function app.rate_limit(key text, max_hits integer, window_seconds integer)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare cur timestamptz := to_timestamp(floor(extract(epoch from now()) / window_seconds) * window_seconds);
        n integer;
begin
  delete from public.rate_counters where bucket = key and window_start < cur;
  insert into public.rate_counters as c (bucket, window_start, hits) values (key, cur, 1)
    on conflict (bucket, window_start) do update set hits = c.hits + 1
    returning c.hits into n;
  if n > max_hits then raise exception 'rate_limited' using errcode = 'P0001'; end if;
end $$;
revoke all on function app.rate_limit(text, integer, integer) from public, anon, authenticated;

create function app.limit_invitations()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.rate_limit('invite:' || new.workspace_id, 30, 3600);
  return new;
end $$;
create trigger invitations_rate before insert on public.invitations
  for each row execute function app.limit_invitations();

create function app.limit_requests()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.rate_limit('request:' || coalesce(new.requested_by::text, 'none'), 10, 86400);
  return new;
end $$;
create trigger rights_requests_rate before insert on public.rights_requests
  for each row execute function app.limit_requests();

create or replace function public.export_my_data(ws uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c uuid := app.my_client(ws);
begin
  if c is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('export:' || auth.uid(), 30, 3600);
  perform app.write_audit(ws, 'export_self', 'client_profiles', c::text);
  return app.client_export(c);
end $$;

create or replace function public.export_client_data(client uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  select workspace_id into ws from public.client_profiles where id = client;
  if ws is null or not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('export:' || auth.uid(), 30, 3600);
  perform app.write_audit(ws, 'export_owner', 'client_profiles', client::text);
  return app.client_export(client);
end $$;

create function app.limit_erasures()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Re-applying the ledger after a restore and the retention job are not limited.
  if exists (select 1 from public.deletion_ledger d where d.client_id = new.client_id) then return new; end if;
  if new.reason <> 'retention' then perform app.rate_limit('erase:' || new.workspace_id, 10, 3600); end if;
  return new;
end $$;
create trigger deletion_ledger_rate before insert on public.deletion_ledger
  for each row execute function app.limit_erasures();
