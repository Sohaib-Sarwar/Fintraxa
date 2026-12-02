/**
 * Xyro's daily allowance (supabase/migrations/20261202120000_ai_usage.sql) on PGlite: the function takes one call at a
 * time up to the limit, users read only their own usage and cannot write it or call the counter.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDb, asUser, asService } from '../db/harness.mjs';

let db;
const U = randomUUID();
const V = randomUUID();
const one = async (sql, p) => (await db.query(sql, p)).rows[0];

before(async () => {
  db = await createDb({ seed: (d) => d.query(`insert into auth.users (id, email) values ($1, 'u@test'), ($2, 'v@test')`, [U, V]) });
});

test('calls are counted per user and action up to the limit; past it nothing is counted', async () => {
  const take = (uid, action, limit) => asService(db, () => one('select public.ai_usage_take($1, $2, $3) as n', [uid, action, limit]));
  assert.equal((await take(U, 'chat', 2)).n, 1);
  assert.equal((await take(U, 'chat', 2)).n, 2);
  assert.equal((await take(U, 'chat', 2)).n, null);
  assert.equal((await take(U, 'scan', 2)).n, 1); // a separate allowance
  assert.equal((await take(V, 'chat', 2)).n, 1); // another user
  assert.equal((await one(`select calls from public.ai_usage where user_id = $1 and action = 'chat'`, [U])).calls, 2);
  await assert.rejects(take(U, 'shopping', 5), /check/);
});

test('users read only their own usage and can neither write it nor take calls themselves', async () => {
  const mine = await asUser(db, U, () => db.query('select action, calls from public.ai_usage order by action'));
  assert.deepEqual(mine.rows.map((r) => r.action), ['chat', 'scan']);
  await assert.rejects(asUser(db, U, () => db.query(`update public.ai_usage set calls = 0 where user_id = $1`, [U])), /permission denied/);
  await assert.rejects(asUser(db, U, () => db.query('select public.ai_usage_take($1, $2, $3)', [U, 'chat', 999])), /permission denied/);
});

test('rows older than 30 days are cleared when a new day starts', async () => {
  await db.query(`insert into public.ai_usage (user_id, day, action, calls) values ($1, current_date - 60, 'news', 3)`, [V]);
  await asService(db, () => db.query('select public.ai_usage_take($1, $2, $3)', [V, 'news', 5]));
  assert.equal((await one(`select count(*)::int n from public.ai_usage where user_id = $1 and action = 'news'`, [V])).n, 1);
});
