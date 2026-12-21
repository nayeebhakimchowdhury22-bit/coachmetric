# Video check-in replies

After reviewing a client's check-in, the coach can record a short video and send it with the reply (or on its own).

## What the coach can do

On the reply panel (review page, and the quick-reply panels on Today, Clients and Check-ins), under **Video message**:

- **Record with camera**: preview, start, pause and resume, stop at any time (stops on its own at 5 minutes).
- **Record your screen** (computers only): talk over the client's numbers. Optionally the coach's camera shows in a
  floating picture-in-picture bubble, which the screen recording picks up. The browser's own "Stop sharing" ends it.
- **Choose a video**: an MP4 or WebM file up to 50 MB and 10 minutes (iPhone MOV files are refused; record in the app instead).

Every take plays back first; nothing leaves the browser until **Use this video**. Then it uploads (with progress) and
shows as *Ready to send*. Sending with a video needs no messages. After sending, the reply shows the video and when
the client first watched it.

## What the client sees

Nothing until the reply is sent. Then Home says *Your coach sent you a video* and the check-in history plays it with
the reply. Their data download lists their videos (week, length, sent and first watched).

## How it is kept private

- Files live in the private Storage bucket `checkin-videos` (50 MB limit, MP4/WebM only), at
  `{workspace}/{check-in}/{video}.{mp4|webm}`. There is no public address.
- The browser uploads straight to Storage with a one-off signed upload link that the coach's own session asks for;
  the bucket's insert rule only accepts the exact address of a video that owner started in the last two hours.
  The video never passes through the app server.
- Watching goes through `/checkin-video/{ws}/{id}`, which asks the database (`checkin_video_path`) on every request,
  then redirects to a link that lasts two minutes. Responses are `no-store`.
- Readers: the workspace owner (with their second factor), and the client only once the reply is sent. Enforced on
  `public.checkin_videos` and on `storage.objects`.
- Camera, microphone and screen capture are allowed for this site on `/coach/*` pages only; client pages keep them off.
- Storage files cannot be deleted from SQL. Removing, replacing or erasing (client, check-in or workspace) queues the
  file in `public.video_purge`; the owner's session empties the queue (after removing or finishing a video, after
  erasing a client, and after opening Check-ins). The daily retention job also empties it when `SUPABASE_SECRET_KEY`
  is set (used only for Storage there). An entry is cleared only once Storage no longer has the file.

## Database

Migration `20261218000038_checkin_videos.sql` (paste file 31): bucket, `checkin_videos`, `video_purge`, three bucket
rules, `begin_checkin_video`, `finish_checkin_video`, `remove_checkin_video`, `checkin_video_path`,
`video_purge_list/done`, `job_video_purge_list/done`, `send_review_with_video`, and `client_export` now wraps
`client_export_v14`. The existing `send_review` and `send_review_with_note` are unchanged.

Rollback (only with no videos worth keeping; empty the bucket in the dashboard first):

```sql
drop function if exists public.send_review_with_video(uuid, uuid, integer, boolean);
drop function if exists public.job_video_purge_done(text, text[]), public.job_video_purge_list(text),
  public.video_purge_done(uuid, text[]), public.video_purge_list(uuid), public.checkin_video_path(uuid, uuid),
  public.remove_checkin_video(uuid), public.finish_checkin_video(uuid), public.begin_checkin_video(uuid, text, bigint, integer, text);
drop policy if exists checkin_videos_insert on storage.objects;
drop policy if exists checkin_videos_select on storage.objects;
drop policy if exists checkin_videos_delete on storage.objects;
drop function if exists app.video_upload_allowed(text), app.video_read_allowed(text), app.video_delete_allowed(text);
drop function app.client_export(uuid);
alter function app.client_export_v14(uuid) rename to client_export;
drop table if exists public.checkin_videos, public.video_purge;
drop function if exists app.queue_video_purge();
-- then delete the empty bucket 'checkin-videos' in the dashboard (Storage)
```

## Tests

- `supabase/tests/videos.test.mjs` (8): access rules, upload address, finishing checks, send rules, removal queue,
  erasure, export, job token.
- `lib/app/video.test.ts` (5) and `lib/csp.test.ts` (media-src).
- `supabase/tests/e2e/run-videos.mjs` (31) in Chromium with a fake camera: record, upload, send alone, client home and
  playback, first-watch, phone layouts, other client/coach/signed-out refused, file upload and removal, send guards.
  `stub-auth.mjs` now stands in for Storage too (signed upload/download links, byte ranges, removal, under the same
  row-level rules).
