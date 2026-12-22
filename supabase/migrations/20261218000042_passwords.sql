-- Email and password sign-in (Nayeeb, 22 Dec).
-- The emailed code is now used once, when an account is set up (and again only to reset a forgotten password).
-- Supabase Auth keeps the password itself, hashed, in auth.users; nothing here reads or copies it.

-- Supabase gives every account created through an emailed code a random password nobody knows, and a password can
-- also be sent to its sign-up endpoint before the address is proven. Neither was chosen by the owner of the inbox,
-- so both are dropped at the moment the address is confirmed. After that, "has a password" means the person chose one.
create function app.drop_unproven_password() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.encrypted_password := null;
  return new;
end $$;
revoke all on function app.drop_unproven_password() from public, anon, authenticated;

create trigger drop_unproven_password before update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function app.drop_unproven_password();

-- Until this migration CoachMetric never offered a password, so any value already there is one of those random ones.
update auth.users set encrypted_password = null where encrypted_password is not null;

-- Whether the caller has chosen a password. For routing only: it decides whether to show "Create your password".
create function public.has_password() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u where u.id = auth.uid() and coalesce(u.encrypted_password, '') <> '')
$$;
revoke all on function public.has_password() from public, anon;
grant execute on function public.has_password() to authenticated;
