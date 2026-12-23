import { createClient } from '@supabase/supabase-js'
import { env } from '@/lib/env'
import { tokenMatches } from '@/lib/email/job'
import { VIDEO_BUCKET } from '@/lib/app/video'
import { list, put, del } from '@vercel/blob'
import { backupPath, backupVideos, BACKUP_PREFIX } from '@/lib/app/video-backup'

// Daily retention run (Vercel Cron, see vercel.json), authenticated like the email job.
// The database only deletes when the founder has switched app_controls.retention_delete on;
// until then every run is a report of what would be due ("paused"). Counts only, no personal data.
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function GET(request: Request) {
  const e = env()
  const auth = request.headers.get('authorization')
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null
  if (!e.CRON_SECRET) return Response.json({ error: 'not_configured' }, { status: 503 })
  if (!tokenMatches(token, e.CRON_SECRET)) return Response.json({ error: 'unauthorised' }, { status: 401 })
  const db = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await db.rpc('job_retention', { token: e.CRON_SECRET, apply: true })
  if (error) {
    console.error('retention job failed', { code: error.code })
    return Response.json({ error: 'job_failed' }, { status: 500 })
  }
  // Reply-video files whose details were erased (or whose workspace has gone) are removed from Storage. That
  // needs the server key, which this job only uses for Storage; without it the owners' own sessions do it.
  let videos: number | null = null
  let backup: { copied: number; failed: number; pending: number } | null = null
  if (e.SUPABASE_SECRET_KEY) {
    const store = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
    const blobToken = e.BLOB_READ_WRITE_TOKEN
    const { data: paths } = await db.rpc('job_video_purge_list', { token: e.CRON_SECRET })
    if (Array.isArray(paths) && paths.length) {
      await store.storage.from(VIDEO_BUCKET).remove(paths as string[])
      // The backup copy goes with the original, so an erased video is gone from both places.
      if (blobToken) {
        try {
          await del((paths as string[]).map(backupPath), { token: blobToken })
        } catch {
          console.error('video backup: removing copies failed')
        }
      }
      const done = await db.rpc('job_video_purge_done', { token: e.CRON_SECRET, paths })
      videos = (done.data as number | null) ?? 0
    } else videos = 0

    // Nightly copy of finished video replies to the private Blob store (Storage is not in Supabase's backups).
    if (blobToken) {
      try {
        backup = await backupVideos({
          readyPaths: async () => {
            const { data: rows, error: err } = await db.rpc('job_video_backup_list', { token: e.CRON_SECRET })
            if (err) throw new Error('video list failed')
            return (rows as string[] | null) ?? []
          },
          listCopies: async () => {
            const out: string[] = []
            let cursor: string | undefined
            do {
              const page = await list({ prefix: BACKUP_PREFIX, cursor, limit: 1000, token: blobToken })
              out.push(...page.blobs.map((b) => b.pathname))
              cursor = page.hasMore ? page.cursor : undefined
            } while (cursor)
            return out
          },
          download: async (p) => {
            const { data: file } = await store.storage.from(VIDEO_BUCKET).download(p)
            return file ? { body: file, type: file.type || 'application/octet-stream' } : null
          },
          upload: async (path, body, type) => {
            await put(path, body, { access: 'private', token: blobToken, contentType: type, addRandomSuffix: false, allowOverwrite: true })
          },
        })
      } catch {
        console.error('video backup failed')
        backup = { copied: 0, failed: -1, pending: -1 }
      }
    }
  }
  console.info('retention job', data, { video_files_removed: videos, video_backup: backup })
  return Response.json({ ...(data as object), video_files_removed: videos, video_backup: backup }, { headers: { 'Cache-Control': 'no-store' } })
}
