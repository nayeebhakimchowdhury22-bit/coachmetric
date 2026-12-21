import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseType, clock, fileProblem, pickRecorderType, signedUploadUrl, sizeText } from './video.ts'

test('pickRecorderType prefers MP4 and falls back to WebM', () => {
  assert.equal(pickRecorderType(() => true), 'video/mp4;codecs=avc1.42E01E,mp4a.40.2')
  assert.equal(pickRecorderType((t) => t.startsWith('video/webm')), 'video/webm;codecs=vp9,opus')
  assert.equal(pickRecorderType(() => false), null)
})

test('baseType keeps only MP4 and WebM', () => {
  assert.equal(baseType('video/webm;codecs=vp9,opus'), 'video/webm')
  assert.equal(baseType('VIDEO/MP4'), 'video/mp4')
  assert.equal(baseType('video/quicktime'), null)
  assert.equal(baseType(''), null)
  assert.equal(baseType(undefined), null)
})

test('clock and sizeText', () => {
  assert.equal(clock(0), '0:00')
  assert.equal(clock(65.4), '1:05')
  assert.equal(clock(300), '5:00')
  assert.equal(sizeText(2_500_000), '2.4 MB')
  assert.equal(sizeText(2048), '2 KB')
})

test('fileProblem', () => {
  assert.equal(fileProblem({ type: 'video/mp4', size: 5e6 }, 60), null)
  assert.match(fileProblem({ type: 'video/quicktime', size: 5e6 }, 60)!, /MP4 or WebM/)
  assert.match(fileProblem({ type: 'video/mp4', size: 60 * 1024 * 1024 }, 60)!, /60\.0 MB/)
  assert.match(fileProblem({ type: 'video/mp4', size: 10 }, 60)!, /empty/)
  assert.match(fileProblem({ type: 'video/webm', size: 5e6 }, 700)!, /10 minutes/)
  assert.equal(fileProblem({ type: 'video/webm', size: 5e6 }, null), null)
})

test('signedUploadUrl', () => {
  assert.equal(signedUploadUrl('https://ref.supabase.co/', 'a/b/c.mp4', 't k'),
    'https://ref.supabase.co/storage/v1/object/upload/sign/checkin-videos/a/b/c.mp4?token=t%20k')
})
