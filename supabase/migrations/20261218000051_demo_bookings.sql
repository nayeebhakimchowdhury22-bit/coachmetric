-- Demo bookings from the public website (Nayeeb, 23 Dec): a visitor leaves their name, email and when suits them,
-- picks a 15 minute time, and both they and the founder get an email with a diary entry.
--   * which times are offered is worked out by the app (lib/demo/slots.ts); this only makes sure a time is taken once
--   * nobody can read or write these tables through the API: the app proves itself with the email job's token
--   * limits stop the public form being used to send emails to strangers or to use up the day's email allowance
-- Safe to run before or after the matching app version: until both are in place the page says bookings aren't open.

create table public.demo_bookings (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null unique,
  guest_name text not null check (char_length(guest_name) between 1 and 60),
  guest_email text not null check (char_length(guest_email) between 3 and 254),
  best_time text not null check (best_time in ('morning', 'afternoon', 'evening', 'any')),
  time_zone text not null check (char_length(time_zone) between 1 and 64),
  source_digest text check (char_length(source_digest) <= 64), -- keyed hash of the network address, cleared after two days
  created_at timestamptz not null default now()
);
create table public.demo_emails (
  booking_id uuid not null references public.demo_bookings (id) on delete cascade,
  recipient text not null check (recipient in ('guest', 'host')),
  status text not null default 'queued' check (status in ('queued', 'sending', 'accepted', 'failed', 'dead', 'cancelled')),
  attempts smallint not null default 0,
  next_attempt_at timestamptz not null default now(),
  provider_message_id text check (char_length(provider_message_id) <= 100),
  last_error text check (char_length(last_error) <= 40), -- a status code or short reason, never content
  updated_at timestamptz not null default now(),
  primary key (booking_id, recipient)
);
create index demo_emails_due on public.demo_emails (next_attempt_at) where status in ('queued', 'failed', 'sending');
alter table public.demo_bookings enable row level security;
alter table public.demo_emails enable row level security;
revoke all on public.demo_bookings, public.demo_emails from public, anon, authenticated;

-- Times already taken. Times only, no people.
create function public.demo_taken(token text)
returns setof timestamptz language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select b.starts_at from public.demo_bookings b where b.starts_at > now();
end $$;

-- 'booked', 'taken' (someone else has that time), 'enough' (this address already has two coming up) or 'busy' (a limit).
create function public.book_demo(token text, starts timestamptz, guest_name text, guest_email text, best_time text, time_zone text, source text)
returns text language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare b uuid; mail text := lower(btrim(book_demo.guest_email));
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  if starts is null or starts <= now() or starts > now() + interval '60 days'
     or extract(epoch from starts)::bigint % 900 <> 0 then
    raise exception 'invalid' using errcode = '22023';
  end if;
  -- One at a time, so the limits hold when requests arrive together.
  perform pg_advisory_xact_lock(hashtext('book_demo'));
  -- The same person pressing the button twice.
  if exists (select 1 from public.demo_bookings d where d.starts_at = starts and d.guest_email = mail) then return 'booked'; end if;
  if exists (select 1 from public.demo_bookings d where d.starts_at = starts) then return 'taken'; end if;
  if (select count(*) from public.demo_bookings d where d.guest_email = mail and d.starts_at > now()) >= 2 then return 'enough'; end if;
  if (select count(*) from public.demo_bookings d where d.source_digest = source and d.created_at > now() - interval '1 day') >= 5
     or (select count(*) from public.demo_bookings d where d.created_at > now() - interval '1 day') >= 25 then return 'busy'; end if;
  insert into public.demo_bookings (starts_at, guest_name, guest_email, best_time, time_zone, source_digest)
    values (starts, btrim(book_demo.guest_name), mail, book_demo.best_time, book_demo.time_zone, source) returning id into b;
  insert into public.demo_emails (booking_id, recipient) values (b, 'guest'), (b, 'host');
  return 'booked';
end $$;

-- Hands the every-minute job what is due. Also keeps the promise in the privacy notice: bookings go after 12 months.
create function public.job_claim_demo_emails(token text, max_rows integer default 20)
returns table (booking_id uuid, recipient text, attempts smallint, starts_at timestamptz, guest_name text, guest_email text, best_time text, time_zone text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.demo_bookings where starts_at < now() - interval '12 months';
  update public.demo_bookings set source_digest = null where source_digest is not null and created_at < now() - interval '2 days';
  update public.demo_emails e set status = 'cancelled', updated_at = now() from public.demo_bookings b
    where b.id = e.booking_id and e.status in ('queued', 'failed') and b.starts_at <= now();
  return query
  with due as (
    select e.booking_id, e.recipient from public.demo_emails e
    where (e.status in ('queued', 'failed') and e.next_attempt_at <= now())
       or (e.status = 'sending' and e.updated_at < now() - interval '15 minutes')
    order by e.next_attempt_at limit least(greatest(coalesce(max_rows, 20), 1), 100)
    for update skip locked
  ), sending as (
    update public.demo_emails e set status = 'sending', attempts = e.attempts + 1, updated_at = now()
      from due where e.booking_id = due.booking_id and e.recipient = due.recipient
      returning e.booking_id, e.recipient, e.attempts
  )
  select s.booking_id, s.recipient, s.attempts, b.starts_at, b.guest_name, b.guest_email, b.best_time, b.time_zone
    from sending s join public.demo_bookings b on b.id = s.booking_id;
end $$;

create function public.job_report_demo_email(token text, booking uuid, who text, accepted boolean, provider_id text default null, error_code text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.demo_emails e set
    status = case when accepted then 'accepted' when e.attempts >= 6 then 'dead' else 'failed' end,
    provider_message_id = case when accepted then left(provider_id, 100) end,
    last_error = case when accepted then null else left(coalesce(error_code, 'error'), 40) end,
    -- 2, 4, 8, 16, 32 minutes: a demo can be the same day, so tries are closer together than for reminders.
    next_attempt_at = now() + interval '1 minute' * power(2, e.attempts), updated_at = now()
  where e.booking_id = booking and e.recipient = who and e.status = 'sending';
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.demo_taken(text)', 'public.book_demo(text, timestamptz, text, text, text, text, text)',
    'public.job_claim_demo_emails(text, integer)', 'public.job_report_demo_email(text, uuid, text, boolean, text, text)'] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
