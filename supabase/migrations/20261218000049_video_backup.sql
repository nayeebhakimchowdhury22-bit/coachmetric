-- Nightly copy of coach video replies to a private Vercel Blob store (lib/app/video-backup.ts). Supabase's database
-- backups leave out Storage files, so the retention job copies each finished video once. It needs the list of
-- finished videos; like the purge list, only the job token can read it, and it returns storage paths only.
create function public.job_video_backup_list(token text)
returns setof text language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.job_token_ok(token) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select v.object_path from public.checkin_videos v where v.status = 'ready' order by v.created_at, v.object_path;
end $$;
revoke all on function public.job_video_backup_list(text) from public;
grant execute on function public.job_video_backup_list(text) to anon, authenticated;
