-- Video check-in replies. After reviewing a check-in, the coach records a short video (their camera, or their
-- screen with their voice) or picks a clip, and it goes out with the reply. Additive only.
--   * one video per check-in reply, up to 50 MB and 10 minutes, MP4 or WebM
--   * the file lives in a private Storage bucket, never in a public address: the browser uploads it straight to
--     Storage with a one-off upload link the coach's own session asks for, and every viewing asks this database
--     first (public.checkin_video_path) and then gets a link that lasts two minutes
--   * the workspace owner (with their second factor) can see their videos; the client sees one only once the
--     reply it belongs to has been sent; nobody else, ever
--   * erasing a client, a check-in or a workspace removes the rows here; the files are queued in
--     public.video_purge and removed through the Storage API (by the owner's session or the daily job), because
--     Storage files cannot be deleted from SQL
--   * the client's data download lists their videos (week, length, when sent and first watched)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('checkin-videos', 'checkin-videos', false, 52428800, array['video/mp4', 'video/webm'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table public.checkin_videos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  checkin_id uuid not null unique,
  recorded_by uuid references public.memberships (id) on delete set null,
  object_path text not null unique,
  mime text not null check (mime in ('video/mp4', 'video/webm')),
  size_bytes bigint not null check (size_bytes between 1000 and 52428800),
  duration_s integer not null check (duration_s between 1 and 600),
  kind text not null check (kind in ('camera', 'screen', 'upload')),
  status text not null default 'uploading' check (status in ('uploading', 'ready')),
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  viewed_at timestamptz,
  foreign key (workspace_id, client_id) references public.client_profiles (workspace_id, id) on delete cascade,
  foreign key (workspace_id, checkin_id) references public.weekly_checkins (workspace_id, id) on delete cascade
);
create index checkin_videos_client on public.checkin_videos (workspace_id, client_id);
alter table public.checkin_videos enable row level security;
revoke all on public.checkin_videos from public, anon, authenticated;
grant select (id, workspace_id, client_id, checkin_id, mime, size_bytes, duration_s, kind, status, created_at, ready_at, viewed_at)
  on public.checkin_videos to authenticated;
-- The owner sees every video in their workspace (drafts included); the client only a finished one on a sent reply.
create policy owner_or_sent_read on public.checkin_videos for select to authenticated using (
  workspace_id in (select app.owned_workspaces())
  or (status = 'ready'
      and (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r)
      and exists (select 1 from public.checkin_reviews cr where cr.checkin_id = checkin_videos.checkin_id)));

-- Files waiting to be removed from Storage. Nobody reads this table directly.
create table public.video_purge (
  object_path text primary key,
  workspace_id uuid not null,
  queued_at timestamptz not null default now()
);
create index video_purge_ws on public.video_purge (workspace_id);
alter table public.video_purge enable row level security;
revoke all on public.video_purge from public, anon, authenticated;

create function app.queue_video_purge() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.video_purge (object_path, workspace_id) values (old.object_path, old.workspace_id) on conflict do nothing;
  return old;
end $$;
revoke all on function app.queue_video_purge() from public, anon, authenticated;
create trigger checkin_videos_purge after delete on public.checkin_videos for each row execute function app.queue_video_purge();

-- ---------- who may touch a file in the bucket ----------
-- Upload: only to the exact address of a video the owner started in the last two hours and hasn't finished.
create function app.video_upload_allowed(path text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.checkin_videos v
                  where v.object_path = path and v.status = 'uploading' and v.created_at > now() - interval '2 hours'
                    and app.is_owner(v.workspace_id))
$$;
-- Read: the owner; the client once the reply is sent; and the owner again for a file queued for removal (so it can be deleted).
create function app.video_read_allowed(path text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.checkin_videos v
                  where v.object_path = path
                    and (app.is_owner(v.workspace_id)
                         or (v.status = 'ready' and v.client_id = app.my_client(v.workspace_id)
                             and exists (select 1 from public.checkin_reviews r where r.checkin_id = v.checkin_id))))
      or exists (select 1 from public.video_purge q where q.object_path = path and app.is_owner(q.workspace_id))
$$;
-- Delete: the owner, for their own videos and for files queued for removal.
create function app.video_delete_allowed(path text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.checkin_videos v where v.object_path = path and app.is_owner(v.workspace_id))
      or exists (select 1 from public.video_purge q where q.object_path = path and app.is_owner(q.workspace_id))
$$;
revoke all on function app.video_upload_allowed(text), app.video_read_allowed(text), app.video_delete_allowed(text) from public, anon;
grant execute on function app.video_upload_allowed(text), app.video_read_allowed(text), app.video_delete_allowed(text) to authenticated;

create policy checkin_videos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'checkin-videos' and app.video_upload_allowed(name));
create policy checkin_videos_select on storage.objects for select to authenticated
  using (bucket_id = 'checkin-videos' and app.video_read_allowed(name));
create policy checkin_videos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'checkin-videos' and app.video_delete_allowed(name));

-- ---------- coach functions ----------
-- Starts a video for a check-in that has no reply yet. Any earlier video on the same reply is replaced (its
-- file is queued for removal). Returns the new video's id and the address the browser uploads to.
create function public.begin_checkin_video(checkin uuid, p_mime text, p_size bigint, p_duration integer, p_kind text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.weekly_checkins; me uuid; vid uuid := gen_random_uuid(); path text;
begin
  c := app.review_owner(checkin);
  me := app.membership_id(c.workspace_id, array['owner']::public.member_role[]);
  perform app.rate_limit('video:' || me, 40, 3600);
  if exists (select 1 from public.checkin_reviews r where r.checkin_id = c.id) then
    raise exception 'already_reviewed' using errcode = 'P0001';
  end if;
  if p_mime not in ('video/mp4', 'video/webm') or p_size is null or p_size not between 1000 and 52428800
     or p_duration is null or p_duration not between 1 and 600 or p_kind not in ('camera', 'screen', 'upload') then
    raise exception 'video_invalid' using errcode = 'P0001';
  end if;
  delete from public.checkin_videos where checkin_id = c.id;
  path := c.workspace_id || '/' || c.id || '/' || vid || case when p_mime = 'video/mp4' then '.mp4' else '.webm' end;
  insert into public.checkin_videos (id, workspace_id, client_id, checkin_id, recorded_by, object_path, mime, size_bytes, duration_s, kind)
    values (vid, c.workspace_id, c.client_id, c.id, me, path, p_mime, p_size, p_duration, p_kind);
  return jsonb_build_object('id', vid, 'path', path);
end $$;
revoke all on function public.begin_checkin_video(uuid, text, bigint, integer, text) from public, anon;
grant execute on function public.begin_checkin_video(uuid, text, bigint, integer, text) to authenticated;

-- Marks a video ready once its file is really in the bucket, with the right type and a size within the limit.
create function public.finish_checkin_video(video uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.checkin_videos; o record; sz bigint;
begin
  select * into v from public.checkin_videos where id = video;
  if v.id is null or not app.is_owner(v.workspace_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v.status = 'uploading' then
    select metadata into o from storage.objects where bucket_id = 'checkin-videos' and name = v.object_path;
    if not found then raise exception 'video_missing' using errcode = 'P0001'; end if;
    sz := nullif(o.metadata ->> 'size', '')::bigint;
    if sz is null or sz not between 1000 and 52428800 or split_part(coalesce(o.metadata ->> 'mimetype', ''), ';', 1) <> v.mime then
      raise exception 'video_invalid' using errcode = 'P0001';
    end if;
    update public.checkin_videos set status = 'ready', ready_at = now(), size_bytes = sz where id = v.id returning * into v;
  end if;
  return jsonb_build_object('id', v.id, 'duration_s', v.duration_s, 'size_bytes', v.size_bytes, 'mime', v.mime, 'kind', v.kind);
end $$;
revoke all on function public.finish_checkin_video(uuid) from public, anon;
grant execute on function public.finish_checkin_video(uuid) to authenticated;

-- The owner removes a video (before or after sending). Returns the file's address so it can be deleted now;
-- it is queued for removal either way.
create function public.remove_checkin_video(video uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v public.checkin_videos;
begin
  select * into v from public.checkin_videos where id = video;
  if v.id is null or not app.is_owner(v.workspace_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.checkin_videos where id = v.id;
  return v.object_path;
end $$;
revoke all on function public.remove_checkin_video(uuid) from public, anon;
grant execute on function public.remove_checkin_video(uuid) to authenticated;

-- The file address of one video, for the owner or for the client once the reply is sent (anyone else gets
-- nothing). The client's first viewing is recorded so the coach can see it was watched.
create function public.checkin_video_path(ws uuid, video uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v public.checkin_videos; me uuid := app.my_client(ws);
begin
  select * into v from public.checkin_videos where id = video and workspace_id = ws and status = 'ready';
  if v.id is null then return null; end if;
  if app.is_owner(ws) then return v.object_path; end if;
  if me is null or v.client_id <> me or not exists (select 1 from public.checkin_reviews r where r.checkin_id = v.checkin_id) then
    return null;
  end if;
  if v.viewed_at is null then update public.checkin_videos set viewed_at = now() where id = v.id; end if;
  return v.object_path;
end $$;
revoke all on function public.checkin_video_path(uuid, uuid) from public, anon;
grant execute on function public.checkin_video_path(uuid, uuid) to authenticated;

-- Files queued for removal in the owner's workspace, and confirming them gone. Confirming only clears an entry
-- whose file is no longer in the bucket, so nothing is forgotten before Storage has removed it.
create function public.video_purge_list(ws uuid)
returns setof text language sql stable security definer set search_path = '' as $$
  select q.object_path from public.video_purge q where q.workspace_id = ws and app.is_owner(ws) order by q.queued_at limit 200
$$;
create function public.video_purge_done(ws uuid, paths text[])
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not app.is_owner(ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.video_purge q where q.workspace_id = ws and q.object_path = any (paths)
     and not exists (select 1 from storage.objects o where o.bucket_id = 'checkin-videos' and o.name = q.object_path);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.video_purge_list(uuid), public.video_purge_done(uuid, text[]) from public, anon;
grant execute on function public.video_purge_list(uuid), public.video_purge_done(uuid, text[]) to authenticated;

-- The same for the daily job (which removes the files with the server key when one is configured), for files
-- whose workspace has no owner left to do it.
create function public.job_video_purge_list(token text)
returns setof text language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select q.object_path from public.video_purge q order by q.queued_at limit 1000;
end $$;
create function public.job_video_purge_done(token text, paths text[])
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.video_purge q where q.object_path = any (paths)
     and not exists (select 1 from storage.objects o where o.bucket_id = 'checkin-videos' and o.name = q.object_path);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.job_video_purge_list(text), public.job_video_purge_done(text, text[]) from public;
grant execute on function public.job_video_purge_list(text), public.job_video_purge_done(text, text[]) to anon, authenticated;

-- ---------- sending a reply with a video ----------
-- Like send_review (and send_review_with_note when with_note is true), except that a finished video counts as
-- the reply's content, so a video alone can be sent. A video still uploading stops the send.
create function public.send_review_with_video(checkin uuid, send_key uuid, expected_revision integer, with_note boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.weekly_checkins; me uuid; d public.review_drafts; prior uuid; client_mid uuid; n integer; note text; vstatus text;
begin
  c := app.review_owner(checkin);
  me := app.membership_id(c.workspace_id, array['owner']::public.member_role[]);
  if send_key is null then raise exception 'send_key_missing' using errcode = 'P0001'; end if;
  select * into d from public.review_drafts where checkin_id = c.id for update;
  select r.send_key into prior from public.checkin_reviews r where r.checkin_id = c.id;
  if found then
    if prior = send_review_with_video.send_key then return 'already_sent'; end if;
    raise exception 'already_reviewed' using errcode = 'P0001';
  end if;
  if d.checkin_id is null or d.revision is distinct from expected_revision then raise exception 'draft_conflict' using errcode = 'P0001'; end if;
  select v.status into vstatus from public.checkin_videos v where v.checkin_id = c.id;
  if vstatus is distinct from 'ready' then raise exception 'video_not_ready' using errcode = 'P0001'; end if;
  note := case when with_note then d.note end;
  n := coalesce(array_length(d.template_ids, 1), 0);
  if (select count(*) from public.feedback_templates f where f.id = any (d.template_ids) and f.active) <> n then
    raise exception 'templates_invalid' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(d.actions) a where (a ->> 'due_on')::date < app.local_today(c.workspace_id)) then
    raise exception 'action_date_past' using errcode = 'P0001';
  end if;
  insert into public.checkin_reviews (checkin_id, workspace_id, reviewer_id, send_key, note) values (c.id, c.workspace_id, me, send_review_with_video.send_key, note);
  insert into public.checkin_review_items (workspace_id, checkin_id, position, template_id, body_snapshot)
  select c.workspace_id, c.id, t.ord, f.id, f.body from unnest(d.template_ids) with ordinality as t (id, ord) join public.feedback_templates f on f.id = t.id;
  insert into public.client_actions (workspace_id, client_id, checkin_id, template_id, body_snapshot, due_on)
  select c.workspace_id, c.client_id, c.id, t.id, t.body, (a ->> 'due_on')::date
  from jsonb_array_elements(d.actions) a join public.action_templates t on t.id = (a ->> 'template_id')::uuid;
  if d.steps_target is not null then perform public.set_target(c.client_id, 'steps', d.steps_target, app.local_today(c.workspace_id)); end if;
  delete from public.review_drafts where checkin_id = c.id;
  select cp.membership_id into client_mid from public.client_profiles cp where cp.id = c.client_id;
  insert into public.notifications (workspace_id, recipient_id, kind) values (c.workspace_id, client_mid, 'feedback_sent');
  if note is not null then
    insert into public.ai_events (workspace_id, actor, kind, client_id) values (c.workspace_id, me, 'reply_sent_with_note', c.client_id);
  end if;
  return 'sent';
end $$;
revoke all on function public.send_review_with_video(uuid, uuid, integer, boolean) from public, anon;
grant execute on function public.send_review_with_video(uuid, uuid, integer, boolean) to authenticated;

-- ---------- export: the client's videos (details; the videos themselves play in the app) ----------
alter function app.client_export(uuid) rename to client_export_v14;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v14(client) || jsonb_build_object(
    'coach_videos', coalesce((select jsonb_agg(jsonb_build_object('week', c.week_start, 'length_seconds', v.duration_s, 'sent_at', r.reviewed_at,
                                                                  'first_watched_at', v.viewed_at) order by c.week_start)
                              from public.checkin_videos v
                              join public.weekly_checkins c on c.id = v.checkin_id
                              join public.checkin_reviews r on r.checkin_id = v.checkin_id
                              where v.client_id = client and v.status = 'ready'), '[]'))
$$;
revoke all on function app.client_export_v14(uuid), app.client_export(uuid) from public, anon, authenticated;
