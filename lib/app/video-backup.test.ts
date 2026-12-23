import { test } from 'node:test'
import assert from 'node:assert/strict'
import { backupPath, backupVideos, missingCopies, BACKUP_PREFIX } from './video-backup.ts'

const A = 'ws-1/client-1/a.mp4'
const B = 'ws-1/client-2/b.webm'
const C = 'ws-2/client-3/c.mp4'

test('copies live under their own prefix with the same object path', () => {
  assert.equal(backupPath(A), BACKUP_PREFIX + A)
})

test('missingCopies skips videos already copied and keeps order', () => {
  assert.deepEqual(missingCopies([A, B, C], [backupPath(B)]), [A, C])
  assert.deepEqual(missingCopies([A, B, C], [backupPath(A), backupPath(B), backupPath(C)]), [])
  assert.deepEqual(missingCopies([A, B, C], [], 2), [A, B])
  assert.deepEqual(missingCopies([A, A], []), [A])
})

function fakeDeps(ready: string[], copies: string[], broken: string[] = []) {
  const uploaded: string[] = []
  return {
    uploaded,
    deps: {
      readyPaths: async () => ready,
      listCopies: async () => copies,
      download: async (p: string) => (broken.includes(p) ? null : { body: new Blob(['x']), type: 'video/mp4' }),
      upload: async (path: string) => {
        if (path.endsWith('boom.mp4')) throw new Error('store down')
        uploaded.push(path)
      },
    },
  }
}

test('backupVideos copies only what is missing', async () => {
  const f = fakeDeps([A, B, C], [backupPath(A)])
  assert.deepEqual(await backupVideos(f.deps), { copied: 2, failed: 0, pending: 0 })
  assert.deepEqual(f.uploaded, [backupPath(B), backupPath(C)])
})

test('backupVideos counts failures and carries the rest to the next night', async () => {
  const boom = 'ws-3/client-4/boom.mp4'
  const f = fakeDeps([A, B, boom, C], [], [B])
  assert.deepEqual(await backupVideos(f.deps, 3), { copied: 1, failed: 2, pending: 1 })
  assert.deepEqual(f.uploaded, [backupPath(A)])
})
