-- Messages are on from the start for clients who join from now on (CM16 change, asked for by the founder 30 Dec 2026).
--   * a conversation that is switched on is created with the client; the coach can still switch it off per client or for everyone
--   * clients who joined before this keep whatever setting they have: nothing existing is changed
-- Rollback: drop trigger client_messages_on on public.client_profiles; drop function app.client_messages_on();

create function app.client_messages_on()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.message_threads (client_id, workspace_id, enabled) values (new.id, new.workspace_id, true)
  on conflict (client_id) do nothing;
  return null;
end $$;
revoke all on function app.client_messages_on() from public, anon, authenticated;

create trigger client_messages_on after insert on public.client_profiles
  for each row execute function app.client_messages_on();
