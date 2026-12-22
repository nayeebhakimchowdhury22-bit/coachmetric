// Passwords (migration 0042): only a password chosen after the address is proven counts. Invented addresses only.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4 })
const su = async (sql, p) => (await pool.query(sql, p)).rows
async function as(user, sql) {
  const c = await pool.connect()
  try {
    await c.query('begin')
    await c.query(`set local role ${user ? 'authenticated' : 'anon'}`)
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(user ? { sub: user, aal: 'aal1' } : {})])
    return (await c.query(sql)).rows
  } finally { await c.query('rollback'); c.release() }
}
const add = async (email, password, confirmed) => (await su(
  'insert into auth.users (id, email, encrypted_password, email_confirmed_at) values (gen_random_uuid(), $1, $2, case when $3 then now() end) returning id', [email, password, confirmed]))[0].id
const has = async (id) => (await as(id, 'select public.has_password() h'))[0].h
after(() => pool.end())

test('a password set before the address is proven is dropped when it is confirmed', async () => {
  const id = await add('pw-early@example.com', 'set-by-a-stranger', false)
  await su('update auth.users set email_confirmed_at = now() where id = $1', [id])
  assert.equal((await su('select encrypted_password p from auth.users where id = $1', [id]))[0].p, null)
  assert.equal(await has(id), false)
})

test('a password chosen after that is kept, and later updates leave it alone', async () => {
  const id = await add('pw-later@example.com', null, true)
  assert.equal(await has(id), false)
  await su("update auth.users set encrypted_password = 'chosen' where id = $1", [id])
  assert.equal(await has(id), true)
  await su('update auth.users set email_confirmed_at = now() where id = $1', [id])
  assert.equal(await has(id), true)
})

test('an empty password counts as none', async () => {
  assert.equal(await has(await add('pw-empty@example.com', '', true)), false)
})

test('people learn only about themselves, and signed-out visitors nothing', async () => {
  const mine = await add('pw-mine@example.com', null, true)
  await add('pw-other@example.com', 'chosen', true)
  assert.equal(await has(mine), false)
  await assert.rejects(as(null, 'select public.has_password()'), /permission denied/)
})
