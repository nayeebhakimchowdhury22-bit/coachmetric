// Demo bookings from the website (migration 0051), against a real, disposable Postgres. Invented people only.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 8 })
const su = async (sql, p) => (await pool.query(sql, p)).rows
const TOKEN = 'job-token-for-tests-only-0123456789abcdef'
async function anon(sql, p) {
  const c = await pool.connect()
  try { await c.query('begin'); await c.query('set local role anon'); const r = await c.query(sql, p); await c.query('commit'); return r.rows }
  catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
const at = (n) => new Date((Math.floor(Date.now() / 900e3) + 100 + n) * 900e3).toISOString()
const book = async (n, email, source = email, token = TOKEN) => (await anon("select public.book_demo($1,$2,'Test Person',$3,'any','Europe/London',$4) r", [token, typeof n === 'number' ? at(n) : n, email, source]))[0].r
const claim = () => anon('select * from public.job_claim_demo_emails($1)', [TOKEN])
const report = (b, who, ok) => anon('select public.job_report_demo_email($1,$2,$3,$4,$5,$6)', [TOKEN, b, who, ok, ok ? 'p' : null, ok ? null : '500'])
const clear = () => su('delete from public.demo_bookings')

before(async () => { await su("insert into public.job_tokens (name, digest) values ('email_job', sha256(convert_to($1, 'UTF8'))) on conflict (name) do update set digest = excluded.digest", [TOKEN]); await clear() })
after(async () => { await clear(); await pool.end() })

test('the tables are closed and every function needs the token', async () => {
  for (const t of ['demo_bookings', 'demo_emails']) await assert.rejects(anon(`select * from public.${t}`), /permission denied/)
  await assert.rejects(book(1, 'a@example.com', 'x', 'w'.repeat(40)), /forbidden/)
  await assert.rejects(anon('select public.demo_taken($1)', ['w'.repeat(40)]), /forbidden/)
  await assert.rejects(anon('select * from public.job_claim_demo_emails($1)', ['w'.repeat(40)]), /forbidden/)
})
test('eight people going for one time: one gets it, and pressing twice is fine', async () => {
  const r = await Promise.all(Array.from({ length: 8 }, (_, i) => book(1, `p${i}@example.com`)))
  assert.deepEqual(r.sort(), ['booked', ...Array(7).fill('taken')])
  const [{ guest_email }] = await su('select guest_email from public.demo_bookings')
  assert.equal(await book(1, guest_email.toUpperCase()), 'booked')
  assert.equal((await su('select 1 from public.demo_emails')).length, 2)
  assert.deepEqual((await anon('select public.demo_taken($1) t', [TOKEN])).map((x) => x.t.toISOString()), [at(1)])
  await clear()
})
test('limits: two coming up per address, five a day from one place, 25 a day in all', async () => {
  assert.deepEqual([await book(1, 'a@example.com'), await book(2, 'a@example.com'), await book(3, 'a@example.com')], ['booked', 'booked', 'enough'])
  for (let i = 0; i < 5; i++) assert.equal(await book(10 + i, `s${i}@example.com`, 'same'), 'booked')
  assert.equal(await book(20, 's9@example.com', 'same'), 'busy')
  for (let i = 0; i < 18; i++) assert.equal(await book(30 + i, `m${i}@example.com`), 'booked')
  assert.equal(await book(60, 'last@example.com'), 'busy')
  await clear()
})
test('refuses the past, odd minutes and far away', async () => {
  for (const s of ['2020-01-06T10:00:00Z', new Date(+new Date(at(1)) + 60e3).toISOString(), at(96 * 70)]) await assert.rejects(book(s, 'a@example.com'), /invalid/)
})
test('emails: each handed out once, retried after a failure, given up after six, dropped once the demo has passed', async () => {
  await book(1, 'a@example.com')
  const got = await claim()
  assert.deepEqual(got.map((g) => g.recipient).sort(), ['guest', 'host'])
  assert.equal(got[0].guest_email, 'a@example.com')
  assert.equal((await claim()).length, 0)
  const b = got[0].booking_id
  await report(b, 'guest', true); await report(b, 'host', false)
  assert.equal((await claim()).length, 0) // waits first
  for (let i = 2; i <= 6; i++) {
    await su('update public.demo_emails set next_attempt_at = now()')
    assert.deepEqual((await claim()).map((g) => [g.recipient, g.attempts]), [['host', i]])
    await report(b, 'host', false)
  }
  await su('update public.demo_emails set next_attempt_at = now()')
  assert.equal((await claim()).length, 0)
  assert.deepEqual((await su('select recipient, status from public.demo_emails order by 1')), [{ recipient: 'guest', status: 'accepted' }, { recipient: 'host', status: 'dead' }])
  await clear()
  await book(1, 'a@example.com')
  await su("update public.demo_bookings set starts_at = now() - interval '1 minute', created_at = now() - interval '3 days'")
  assert.equal((await claim()).length, 0)
  assert.deepEqual((await su('select distinct status from public.demo_emails')), [{ status: 'cancelled' }])
  assert.equal((await su('select source_digest from public.demo_bookings'))[0].source_digest, null)
  await su("update public.demo_bookings set starts_at = now() - interval '13 months'")
  await claim()
  assert.equal((await su('select 1 from public.demo_bookings')).length, 0)
})
