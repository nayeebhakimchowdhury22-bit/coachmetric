// The documents a coach attached to the intake, fetched for the email job. Each has a link token the client's own
// session made; the address is always this project's own Storage, never something read from the database.
import { INTAKE_BUCKET, INTAKE_TOTAL_BYTES } from '../app/intake-files.ts'
import type { IntakeFile } from './activity.ts'

// All of them, or null if any can't be had (a half-attached email would look finished).
export async function fetchAttachments(files: IntakeFile[], storage: string | undefined, fetchImpl: typeof fetch = fetch) {
  if (!storage || !files.length || files.some((f) => !f.token || !/^[0-9a-f-]+\/[0-9a-f-]+$/.test(f.path)) || files.reduce((n, f) => n + f.size, 0) > INTAKE_TOTAL_BYTES) return null
  const base = storage.replace(/\/+$/, '')
  try {
    return await Promise.all(files.map(async (f) => {
      const res = await fetchImpl(`${base}/storage/v1/object/sign/${INTAKE_BUCKET}/${f.path}?token=${encodeURIComponent(f.token!)}`, { signal: AbortSignal.timeout(10_000) })
      const body = res.ok ? Buffer.from(await res.arrayBuffer()) : null
      if (!body || body.length !== Number(f.size)) throw new Error('document missing')
      return { filename: f.name, content: body.toString('base64'), content_type: f.mime }
    }))
  } catch {
    console.error('intake documents not fetched')
    return null
  }
}
