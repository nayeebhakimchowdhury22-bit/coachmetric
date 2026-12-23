// Nightly copy of coach video replies (Supabase Storage, bucket checkin-videos) to a private Vercel Blob store.
// Supabase's daily database backups do not include Storage files, so this is the only second copy of them.
// Progress and meal photos live inside the database and are already covered by its backups.
//
// Runs from the retention job and needs both SUPABASE_SECRET_KEY (to read Storage and the video list) and
// BLOB_READ_WRITE_TOKEN (the store). Without either it does nothing. Copies are kept under BACKUP_PREFIX with
// the same object path; a copy is removed when the original is purged (erasure or retention), so the backup
// never outlives the data.

export const BACKUP_PREFIX = 'checkin-videos/'
// Enough for a normal night inside the job's time limit; anything left over is copied the next night.
export const BACKUP_BATCH = 25

export const backupPath = (objectPath: string) => BACKUP_PREFIX + objectPath

// Which ready videos have no copy yet, oldest first as given, at most `limit` of them.
export function missingCopies(ready: string[], copied: Iterable<string>, limit = BACKUP_BATCH): string[] {
  const have = new Set(copied)
  const out: string[] = []
  for (const p of ready) {
    if (out.length >= limit) break
    if (!have.has(backupPath(p)) && !out.includes(p)) out.push(p)
  }
  return out
}

export type BackupDeps = {
  readyPaths: () => Promise<string[]>
  listCopies: () => Promise<string[]>
  download: (objectPath: string) => Promise<{ body: Blob; type: string } | null>
  upload: (blobPath: string, body: Blob, type: string) => Promise<void>
}

// Copies what is missing. Returns counts only (no paths, which contain workspace and client ids).
export async function backupVideos(deps: BackupDeps, limit = BACKUP_BATCH): Promise<{ copied: number; failed: number; pending: number }> {
  const [ready, copies] = await Promise.all([deps.readyPaths(), deps.listCopies()])
  const todo = missingCopies(ready, copies, Number.MAX_SAFE_INTEGER)
  let copied = 0
  let failed = 0
  for (const p of todo.slice(0, limit)) {
    try {
      const file = await deps.download(p)
      if (!file) {
        failed++
        continue
      }
      await deps.upload(backupPath(p), file.body, file.type)
      copied++
    } catch {
      failed++
    }
  }
  return { copied, failed, pending: Math.max(0, todo.length - limit) }
}
