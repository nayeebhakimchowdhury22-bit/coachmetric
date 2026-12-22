-- The authenticator app is no longer used (Nayeeb, 22 Dec). Coaches, clients and platform admins sign in with their
-- email and password; the emailed code still proves the address at set-up and before a password change.

-- Every owner and admin rule asks this function, so changing its answer removes the requirement everywhere at once.
-- Who may see what is unchanged: each rule still checks membership, role and status. Kept as the single place to bring
-- a second step back.
create or replace function app.has_second_factor() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
$$;

-- Supabase will not change the password of an account that still has an authenticator set up until its code is
-- entered, so the existing set-ups go too.
delete from auth.mfa_factors;
