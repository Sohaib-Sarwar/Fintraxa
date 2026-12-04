/**
 * market_refresh_save (migration 20261204120000) on PGlite: a saved price reaches every holder (their snapshots are
 * marked to recompute from that day), a fund price seen again records when (last_seen_at; imported_at stays the first
 * sighting), and nothing outside the holdings is stored. Fake prices only.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDb, asService, asUser } from '../db/harness.mjs';

let db; let fundId;
const A = randomUUID(); const B = randomUUID(); const C = randomUUID();
const one = async (sql, p) => (await db.query(sql, p)).rows[0];
const all = async (sql, p) => (await db.query(sql, p)).rows;
const save = (user, psx, funds) => asService(db, () => one('select public.market_refresh_save($1, $2::jsonb, $3::jsonb) as r', [user, JSON.stringify(psx), JSON.stringify(funds)])).then((x) => x.r);
const dirty = async () => Object.fromEntries((await all('select user_id, from_date::text d from snapshot_private.dirty')).map((r) => [r.user_id, r.d]));

before(async () => {
  db = await createDb({ seed: (d) => d.query(`insert into auth.users (id, email) values ($1, 'a@test'), ($2, 'b@test'), ($3, 'c@test')`, [A, B, C]) });
  const amc = await one(`select id from public.mf_amcs where code = 'meezan'`);
  fundId = (await one(`insert into public.mf_funds (amc_id, name, mufap_slug) values ($1, 'Refresh Test Fund', 'refresh-test-fund') returning id`, [amc.id])).id;
  // A and B hold FFC; C sold out; A holds the fund.
  await db.query(`insert into public.stock_transactions (user_id, symbol, company_name, price, quantity, type, date) values
    ($1, 'FFC', 'FFC', 400, 5, 'buy', '2026-10-01'), ($2, 'FFC', 'FFC', 410, 2, 'buy', '2026-10-02'),
    ($3, 'FFC', 'FFC', 400, 1, 'buy', '2026-10-01'), ($3, 'FFC', 'FFC', 420, 1, 'sell', '2026-10-05')`, [A, B, C]);
  const acc = await one(`insert into public.mf_accounts (user_id, amc_id, account_ref_hash, account_ref_masked) values ($1, $2, 'manual', 'manual') returning id`, [A, amc.id]);
  await db.query(`insert into public.mf_ledger_entries (user_id, account_id, fund_id, entry_type, trade_date, unit_delta, gross_amount, net_amount, nav, cash_direction, origin)
    values ($1, $2, $3, 'purchase', '2026-10-01', 100, 5400, 5400, 54, 'investor_pays', 'manual')`, [A, acc.id, fundId]);
  await db.query('delete from snapshot_private.dirty');
});

test("one user's refresh marks every current holder to recompute from the price's day", async () => {
  const r = await save(B, [{ symbol: 'ffc', day: '2026-12-04', close: 579.46, change: 2.73, change_pct: 0.4734000000001 }], []);
  assert.equal(r.psx_saved, 1);
  const d = await dirty();
  assert.equal(d[A], '2026-12-04', 'A holds FFC too: their stored figures follow the new close');
  assert.equal(d[B], '2026-12-04');
  assert.equal(d[C], undefined, 'sold out: nothing to recompute');
  assert.equal((await one(`select change_pct::text p from public.psx_price_history where symbol = 'FFC' and price_date = '2026-12-04'`)).p, '0.4734', 'float noise trimmed');
});

test('the same close again marks nobody; a corrected close does', async () => {
  await db.query('delete from snapshot_private.dirty');
  await save(B, [{ symbol: 'FFC', day: '2026-12-04', close: 579.46 }], []);
  assert.deepEqual(await dirty(), {});
  await save(B, [{ symbol: 'FFC', day: '2026-12-04', close: 580 }], []);
  assert.equal((await dirty())[A], '2026-12-04');
});

test('a fund price seen again records when; imported_at stays the first sighting; holders are marked once', async () => {
  await db.query('delete from snapshot_private.dirty');
  const row = { fund_id: fundId, nav_date: '2026-12-04', price: 54.2, kind: 'repurchase', source: 'amc', slug: 'https://example.test/prices' };
  const r1 = await save(A, [], [row]);
  assert.deepEqual([r1.funds_saved, r1.funds_seen_again], [1, 0]);
  assert.equal((await dirty())[A], '2026-12-04');
  const first = await one(`select imported_at, last_seen_at from public.mf_nav_history where fund_id = $1 and nav_date = '2026-12-04'`, [fundId]);
  await db.query(`update public.mf_nav_history set imported_at = imported_at - interval '1 hour', last_seen_at = last_seen_at - interval '1 hour' where fund_id = $1`, [fundId]);

  await db.query('delete from snapshot_private.dirty');
  const r2 = await save(A, [], [row]);
  assert.deepEqual([r2.funds_saved, r2.funds_seen_again], [0, 1]);
  const again = await all(`select imported_at, last_seen_at from public.mf_nav_history where fund_id = $1 and nav_date = '2026-12-04'`, [fundId]);
  assert.equal(again.length, 1, 'no second row for the same observation');
  assert.ok(again[0].last_seen_at > again[0].imported_at, 'last seen now, first seen an hour ago');
  assert.ok(first.imported_at instanceof Date);
  assert.deepEqual(await dirty(), {}, 'nothing new: nobody to recompute');
});

test('prices for what nobody holds are not stored; clients still cannot call it or edit the history', async () => {
  const r = await save(null, [{ symbol: 'ZZZ', day: '2026-12-04', close: 10 }], [{ fund_id: randomUUID(), nav_date: '2026-12-04', price: 10, kind: 'nav', source: 'amc' }]);
  assert.deepEqual([r.psx_saved, r.funds_saved], [0, 0]);
  await assert.rejects(asUser(db, A, () => db.query(`select public.market_refresh_save($1, '[]'::jsonb, '[]'::jsonb)`, [A])), /permission denied/);
  await assert.rejects(asService(db, () => db.query(`update public.mf_nav_history set price = 1 where fund_id = $1`, [fundId])), /append-only|permission denied/);
});
