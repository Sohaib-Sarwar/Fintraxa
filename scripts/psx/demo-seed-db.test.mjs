/**
 * The demo account seed (supabase/seed/demo_account.sql) still runs against the current schema, fills an empty
 * account with made-up data, and refuses an account that already has data. PGlite, no network.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createDb } from '../db/harness.mjs';

let db;
const U = randomUUID();
const seed = (uid) => readFileSync(new URL('../../supabase/seed/demo_account.sql', import.meta.url), 'utf8').replaceAll('{{DEMO_USER_ID}}', uid);
const one = async (sql, p) => (await db.query(sql, p)).rows[0];

before(async () => {
  db = await createDb({ seed: (d) => d.query(`insert into auth.users (id, email) values ($1, 'demo@test')`, [U]) });
});

test('the seed fills an empty demo account: transactions, trades, dividends, funds; snapshots marked', async () => {
  await db.exec(seed(U));
  const n = async (table) => (await one(`select count(*)::int n from public.${table} where user_id = $1`, [U])).n;
  assert.ok(await n('income_expense_transactions') > 60);
  assert.equal(await n('stock_transactions'), 9);
  assert.equal(await n('stock_dividends'), 5);
  assert.equal(await n('mf_ledger_entries'), 2);
  assert.equal(await n('savings_accounts'), 1);
  assert.equal((await one(`select filer_status from public.profiles where user_id = $1`, [U])).filer_status, 'filer');
  assert.equal((await one(`select from_date::text d from snapshot_private.dirty where user_id = $1`, [U])).d, '2026-03-01');
  // Shares held: banks are most of the money on purpose.
  const held = await one(`select sum(case when type = 'buy' then quantity else -quantity end)::int q from public.stock_transactions where user_id = $1 and symbol = 'OGDC'`, [U]);
  assert.equal(held.q, 300);
});

test('the seed refuses an account that already has data', async () => {
  await assert.rejects(db.exec(seed(U)), /already has data/);
});
