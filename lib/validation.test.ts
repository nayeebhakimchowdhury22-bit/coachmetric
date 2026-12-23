import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emailSchema, codeSchema, passwordSchema, tokenFromHash, friendlyError } from './validation.ts'

test('emails are trimmed and lower-cased', () => {
  assert.equal(emailSchema.parse('  Jo.Park@Example.COM '), 'jo.park@example.com')
  assert.equal(emailSchema.safeParse('not-an-email').success, false)
})

test('codes must be six digits', () => {
  assert.equal(codeSchema.safeParse('123456').success, true)
  assert.equal(codeSchema.safeParse('12345').success, false)
  assert.equal(codeSchema.safeParse('12a456').success, false)
  // Supabase can be set to send 6 to 10 digits; staging sends 8.
  assert.equal(codeSchema.safeParse('12345678').success, true)
  assert.equal(codeSchema.safeParse('12345678901').success, false)
})

test('passwords need length, not symbols, and the obvious ones are refused', () => {
  const ok = (p: string) => passwordSchema.safeParse(p).success
  assert.equal(ok('kettle river lamp'), true)
  assert.equal(ok('  spaces kept  '), true)
  assert.equal(ok('short1!'), false)
  assert.equal(ok('Password123!'), false)
  assert.equal(ok('coachmetric2026'), false)
  assert.equal(ok('Coachmetric12345!'), false)
  assert.equal(ok('1234567890'), false)
  assert.equal(ok('aaaaaaaaaaaa'), false)
  // A well-known word is fine once something of its own is added, and the refusal says what to change.
  assert.equal(ok('coachmetric839274'), true)
  assert.equal(ok('welcome tangerine'), true)
  assert.match(passwordSchema.safeParse('Coachmetric12345!').error!.issues[0].message, /coachmetric.*Add another word/)
  assert.equal(ok('é'.repeat(20) + 'abcdefgh' + 'é'.repeat(20)), false) // over 72 bytes
})

test('invitation tokens come only from a well-formed fragment', () => {
  const t = 'a'.repeat(64)
  assert.equal(tokenFromHash('#' + t), t)
  assert.equal(tokenFromHash('#' + t + 'x'), null)
  assert.equal(tokenFromHash('#<script>'), null)
  assert.equal(tokenFromHash(''), null)
})

test('database errors become plain messages and unknown ones reveal nothing', () => {
  assert.match(friendlyError('ERROR: invitation_invalid'), /not valid/)
  assert.equal(friendlyError('duplicate key value violates unique constraint "x"'), 'Something went wrong. Please try again.')
  assert.match(friendlyError('Could not find the function public.save_x(a, b) in the schema cache'), /Refresh the page/)
})
