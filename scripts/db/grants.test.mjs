/**
 * Function grants on PGlite (all migrations):
 * is_admin() is not callable signed out (20261211130000), yet the admin RLS policies that call it still work.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDb, as, asUser } from './harness.mjs';

let db;
const USER = randomUUID();
const ADMIN = randomUUID();
const one = async (sql, p) => (await db.query(sql, p)).rows[0];
const asAnon = (fn) => as(db, 'anon', { role: 'anon' }, fn);

before(async () => {
  db = await createDb({ seed: (d) => d.query(`insert into auth.users (id, email) values ($1, 'user@test'), ($2, 'admin@test')`, [USER, ADMIN]) });
  for (const [id, role] of [[USER, 'user'], [ADMIN, 'admin']]) {
    await db.query(`insert into public.user_profiles (id, role) values ($1, $2) on conflict (id) do update set role = excluded.role`, [id, role]);
  }
  await db.query(`insert into public.categories (user_id, name, type) values ($1, 'Salary', 'income')`, [USER]);
  await db.exec('grant select on public.categories to anon, authenticated');
});

test('is_admin() cannot be called signed out', async () => {
  await assert.rejects(asAnon(() => db.query('select public.is_admin()')), /permission denied/);
});

test('is_admin() answers for the signed-in caller only', async () => {
  assert.equal((await asUser(db, USER, () => one('select public.is_admin() a'))).a, false);
  assert.equal((await asUser(db, ADMIN, () => one('select public.is_admin() a'))).a, true);
});

test('admin policies still work, and signed-out reads get no rows instead of an error', async () => {
  const count = `select count(*)::int n from public.categories`;
  assert.equal((await asUser(db, ADMIN, () => one(count))).n, 1, 'an admin sees other users’ rows through admin_select_all');
  assert.equal((await asUser(db, USER, () => one(count))).n, 1, 'a user sees their own row');
  assert.equal((await asAnon(() => one(count))).n, 0, 'signed out: no rows, no "permission denied for function is_admin"');
});
