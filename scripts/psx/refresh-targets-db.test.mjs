/**
 * market_refresh_targets (migration 20261205090000) on PGlite: Refresh fetches NAVs for the funds with units on hand
 * now, worked out from the ledger at every call — a fund bought later is included with no setup, one redeemed to zero
 * drops out, positions are per account and unit class. PSX: symbols with shares held. Fake funds and users only.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDb, asService, asUser } from '../db/harness.mjs';

let db; let amcId; const fund = {}; const acc = {};
const A = randomUUID(); const B = randomUUID();
const one = async (sql, p) => (await db.query(sql, p)).rows[0];
const targets = (user) => asService(db, () => one('select public.market_refresh_targets($1) as t', [user])).then((x) => x.t);
const fundNames = async (user) => (await targets(user)).funds.map((f) => f.name);
const entry = (user, account, fundId, type, date, units, unitClass = '') => db.query(
  `insert into public.mf_ledger_entries (user_id, account_id, fund_id, entry_type, trade_date, unit_delta, unit_class, gross_amount, net_amount, nav, cash_direction, origin)
   values ($1, $2, $3, $4, $5, $6::numeric, $7, abs($6::numeric) * 10, abs($6::numeric) * 10, 10, $8, 'manual')`,
  [user, account, fundId, type, date, units, unitClass, units > 0 ? 'investor_pays' : 'investor_receives']);

before(async () => {
  db = await createDb({ seed: (d) => d.query(`insert into auth.users (id, email) values ($1, 'a@test'), ($2, 'b@test')`, [A, B]) });
  amcId = (await one(`select id from public.mf_amcs where code = 'meezan'`)).id;
  for (const n of ['Held', 'Sold', 'Split', 'Dust', 'Later']) {
    fund[n] = (await one(`insert into public.mf_funds (amc_id, name, mufap_slug) values ($1, $2, $3) returning id`, [amcId, `T ${n}`, `t-${n.toLowerCase()}`])).id;
  }
  for (const [k, u, ref] of [['a1', A, 'a'.repeat(64)], ['a2', A, 'b'.repeat(64)], ['b1', B, 'c'.repeat(64)]]) {
    acc[k] = (await one(`insert into public.mf_accounts (user_id, amc_id, account_ref_hash, account_ref_masked) values ($1, $2, $3, $3) returning id`, [u, amcId, ref])).id;
  }
  await entry(A, acc.a1, fund.Held, 'purchase', '2026-10-01', 100);
  await entry(A, acc.a1, fund.Sold, 'purchase', '2026-10-01', 100);
  await entry(A, acc.a1, fund.Sold, 'redemption', '2026-11-01', -100);
  // Split: sold out in one account, still held in another (and a sale in one class does not cancel the other class).
  await entry(A, acc.a1, fund.Split, 'purchase', '2026-10-01', 50);
  await entry(A, acc.a2, fund.Split, 'purchase', '2026-10-01', 30);
  await entry(A, acc.a1, fund.Split, 'redemption', '2026-11-01', -50);
  await entry(A, acc.a1, fund.Dust, 'purchase', '2026-10-01', 20);
  await entry(A, acc.a1, fund.Dust, 'redemption', '2026-11-01', -19.995);
  await entry(B, acc.b1, fund.Sold, 'purchase', '2026-10-01', 7);
  await db.query(`insert into public.stock_transactions (user_id, symbol, company_name, price, quantity, type, date) values
    ($1, 'FFC', 'FFC', 400, 5, 'buy', '2026-10-01'), ($1, 'hbl', 'HBL', 200, 3, 'buy', '2026-10-01'), ($1, 'HBL', 'HBL', 210, 3, 'sell', '2026-10-05'),
    ($2, 'OGDC', 'OGDC', 200, 1, 'buy', '2026-10-01')`, [A, B]);
});

test("a user's funds = units on hand now: redeemed and dust excluded, a position in another account kept", async () => {
  assert.deepEqual(await fundNames(A), ['T Held', 'T Split']);
  const t = await targets(A);
  assert.deepEqual(Object.keys(t.funds[0]).sort(), ['amc_code', 'amc_name', 'category', 'id', 'name', 'slug']);
  assert.equal(t.funds[0].amc_code, 'meezan');
});

test('PSX is unchanged: symbols with shares held, upper-cased, per user', async () => {
  assert.deepEqual((await targets(A)).psx, ['FFC']);
  assert.deepEqual((await targets(B)).psx, ['OGDC']);
});

test("another user's units never count for this user; the nightly run (null) lists each held fund once", async () => {
  assert.deepEqual(await fundNames(B), ['T Sold']);
  assert.deepEqual(await fundNames(null), ['T Held', 'T Sold', 'T Split']);
  assert.deepEqual((await targets(null)).psx, ['FFC', 'OGDC']);
});

test('a fund bought later is in the next refresh with no setup; buying back a redeemed fund brings it back', async () => {
  await entry(A, acc.a1, fund.Later, 'purchase', '2026-12-05', 12.5);
  await entry(A, acc.a2, fund.Sold, 'purchase', '2026-12-05', 3);
  assert.deepEqual(await fundNames(A), ['T Held', 'T Later', 'T Sold', 'T Split']);
  await entry(A, acc.a1, fund.Later, 'redemption', '2026-12-06', -12.5);
  assert.deepEqual(await fundNames(A), ['T Held', 'T Sold', 'T Split']);
});

test('units in another unit class are their own position', async () => {
  await entry(B, acc.b1, fund.Dust, 'purchase', '2026-12-01', 5, 'Growth');
  await entry(B, acc.b1, fund.Dust, 'redemption', '2026-12-02', -5, '');
  assert.deepEqual(await fundNames(B), ['T Dust', 'T Sold'], 'Growth class still holds 5 units');
});

test('nothing held: empty lists; clients cannot call it', async () => {
  assert.deepEqual(await targets(randomUUID()), { psx: [], funds: [] });
  await assert.rejects(asUser(db, A, () => db.query('select public.market_refresh_targets($1)', [A])), /permission denied/);
});
