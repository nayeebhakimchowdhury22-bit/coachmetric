import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alertLink, alertText, kindsFor, splitAlerts, type AlertRow } from './alerts.ts'

const ws = '11111111-1111-4111-8111-111111111111'
const row = (id: string, created_at: string, read_at: string | null = null, kind = 'checkin_submitted'): AlertRow =>
  ({ id, kind, created_at, read_at, client_id: 'c1', subject_id: 's1' })

test('unread alerts come first, newest first, then read ones newest first', () => {
  const { unread, earlier } = splitAlerts([row('b', '2026-12-18T10:00:00Z'), row('a', '2026-12-17T10:00:00Z'),
    row('c', '2026-12-16T10:00:00Z', '2026-12-18T00:00:00Z'), row('d', '2026-12-18T09:00:00Z', '2026-12-18T11:00:00Z')])
  assert.deepEqual(unread.map((r) => r.id), ['b', 'a'])
  assert.deepEqual(earlier.map((r) => r.id), ['d', 'c'])
})

test('each alert opens the record it is about', () => {
  assert.equal(alertLink(ws, { kind: 'checkin_submitted', client_id: 'c1', subject_id: 's1' }), `/coach/${ws}/review/s1`)
  assert.equal(alertLink(ws, { kind: 'checkin_submitted', client_id: null, subject_id: null }), `/coach/${ws}/checkins`)
  assert.equal(alertLink(ws, { kind: 'skip_requested', client_id: 'c1', subject_id: 's1' }), `/coach/${ws}/checkins?view=skips`)
  assert.equal(alertLink(ws, { kind: 'intake_completed', client_id: 'c1', subject_id: 's1' }), `/coach/${ws}/clients/c1#intake`)
  assert.equal(alertLink(ws, { kind: 'feedback_sent', client_id: 'c1', subject_id: 's1' }), `/c/${ws}/checkin`)
  assert.equal(alertLink(ws, { kind: 'programme_assigned', client_id: 'c1', subject_id: 's1' }), `/c/${ws}/train`)
  assert.equal(alertLink(ws, { kind: 'board_posted', client_id: 'c1', subject_id: 's1' }), `/c/${ws}/board/s1`)
})

test('text names the client for coaches and never for clients', () => {
  assert.equal(alertText('checkin_submitted', 'Uma Test', '2026-12-07'), 'Uma Test sent their check-in for the week of 7 December')
  assert.equal(alertText('client_joined', null), 'A client accepted your invitation')
  assert.equal(alertText('feedback_sent', 'Uma Test', '2026-12-07'), 'Your coach sent feedback on your check-in for the week of 7 December')
  assert.deepEqual(kindsFor('client'), ['feedback_sent', 'form_sent', 'programme_assigned', 'board_posted', 'message_received'])
  assert.equal(alertText('form_sent', null, undefined, 'Injury form'), 'Your coach sent you a form: Injury form')
  assert.equal(alertLink(ws, { kind: 'form_sent', client_id: 'c1', subject_id: 'r1' }), `/c/${ws}/forms/r1`)
  assert.equal(alertLink(ws, { kind: 'form_answered', client_id: 'c1', subject_id: 'r1' }), `/coach/${ws}/clients/c1?tab=checkins#forms`)
  assert.equal(alertText('board_posted', null, undefined, 'Park session'), 'New on the board: Park session')
  assert.equal(alertText('board_posted', null), 'Your coach posted on the board')
  assert.equal(kindsFor('coach').length, 7)
  assert.equal(alertText('message_received', 'Uma Test'), 'Uma Test sent you a message')
  assert.equal(alertText('message_received', null), 'Your coach sent you a message')
  assert.equal(alertLink('w', { kind: 'message_received', client_id: 'c', subject_id: 'm' }, 'coach'), '/coach/w/messages/c')
  assert.equal(alertLink('w', { kind: 'message_received', client_id: 'c', subject_id: 'm' }, 'client'), '/c/w/messages')
})
