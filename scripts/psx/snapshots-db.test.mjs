/**
 * Daily snapshots (supabase/migrations/20261108170000_daily_snapshots.sql) on PGlite:
 * own rows only, change markers, the work list, held-only price capture.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDb, asUser } from '../db/harness.mjs';

let db;
const U = randomUUID();
const V = randomUUID();
const one = async (sql, p) => (await db.query(sql, p)).rows[0];
const all = async (sql, p) => (await db.query(sql, p)).rows;

before(async () => {
  db = await createDb({ seed: (d) => d.query(`insert into auth.users (id, email) values ($1, 'u@test'), ($2, 'v@test')`, [U, V]) });
  await db.exec('grant select, insert, update, delete on public.stock_transactions to authenticated');
});

test('each user reads only their own snapshots and cannot write any', async () => {
  for (const [uid, value] of [[U, 100], [V, 999]]) {
    await db.query(`insert into public.portfolio_snapshots (user_id, snap_date, funds_value, engine_version) values ($1, '2026-11-06', $2, 'test')`, [uid, value]);
    await db.query(`insert into public.holding_snapshots (user_id, snap_date, asset_type, asset_key, value) values ($1, '2026-11-06', 'psx', 'FFC', $2)`, [uid, value]);
  }
  const mine = await asUser(db, U, () => all(`select funds_value::float8 v from public.portfolio_snapshots`));
  assert.deepEqual(mine.map((r) => r.v), [100]);
  assert.equal((await asUser(db, U, () => one(`select count(*)::int n from public.holding_snapshots`))).n, 1);
  await assert.rejects(asUser(db, U, () => db.query(`insert into public.portfolio_snapshots (user_id, snap_date, engine_version) values ($1, '2026-11-07', 'x')`, [U])), /permission denied/);
});

test('a back-dated trade marks the user for recompute from its date; the work list starts there', async () => {
  const add = (date, type, qty) => asUser(db, U, () => db.query(
    `insert into public.stock_transactions (user_id, symbol, company_name, price, quantity, type, date) values ($1, 'FFC', 'Fauji', 300, $2, $3, $4)`, [U, qty, type, date]));
  await add('2026-10-01', 'buy', 100);
  assert.equal((await one(`select from_date::text d from snapshot_private.dirty where user_id = $1`, [U])).d, '2026-10-01');
  await add('2026-03-15', 'buy', 10);                // earlier date: the marker moves back
  await add('2026-10-20', 'sell', 20);               // later date: the marker stays at the earliest
  assert.equal((await one(`select from_date::text d from snapshot_private.dirty where user_id = $1`, [U])).d, '2026-03-15');
  const w = await one(`select from_date::text d from public.snapshot_work($1)`, [U]);
  assert.equal(w.d, '2026-03-15');
  await db.query(`select public.snapshot_done($1, now())`, [U]);
  assert.equal((await one(`select count(*)::int n from snapshot_private.dirty where user_id = $1`, [U])).n, 0);
  // With no pending change, the next run starts 3 days before the last snapshot (late prices).
  assert.equal((await one(`select from_date::text d from public.snapshot_work($1)`, [U])).d, '2026-11-03');
});

test('the service functions are not callable by signed-in users', async () => {
  await assert.rejects(asUser(db, U, () => db.query(`select * from public.snapshot_work(null)`)), /permission denied/);
  await assert.rejects(asUser(db, U, () => db.query(`select public.snapshot_verify_cron_secret('x')`)), /permission denied/);
});

test('price capture keeps only stocks someone holds', async () => {
  // U holds 90 FFC (bought 110, sold 20). Nobody holds OGDC.
  const held = await all(`select symbol from market_private.held_symbols()`);
  assert.deepEqual(held.map((r) => r.symbol), ['FFC']);
  const id = (await one(`insert into market_private.snapshot_requests (request_id, feed) values (777, 'psx') returning request_id`)).request_id;
  const board = { freshness: { data_as_of: '2026-11-06T16:00:00+05:00' }, data: [{ symbol: 'FFC', current: '450.5' }, { symbol: 'OGDC', current: '210' }] };
  await db.query(`insert into net._http_response (id, status_code, content) values ($1, 200, $2)`, [id, JSON.stringify(board)]);
  await db.query(`select market_private.ingest_snapshots()`);
  const rows = await all(`select symbol, close::float8 c from public.psx_price_history order by symbol`);
  assert.deepEqual(rows, [{ symbol: 'FFC', c: 450.5 }]);
});

test('snapshots run once a night, after prices (20261115120000)', async () => {
  const jobs = (await all(`select jobname, schedule from cron.job where jobname like 'portfolio-snapshot-%' order by jobname`));
  assert.deepEqual(jobs.map((j) => [j.jobname, j.schedule]), [['portfolio-snapshot-after-prices', '45 21 * * *']]);
});

test('snapshot_save writes only what changed and removes holdings sold since (20261211120000)', async () => {
  const W = randomUUID();
  await db.query(`insert into auth.users (id, email) values ($1, 'w@test')`, [W]);
  const day = (d, v) => ({ snap_date: d, funds_value: v, funds_cost: 100, funds_unrealized: v - 100, stocks_value: 0, stocks_cost: 0,
    stocks_unrealized: 0, savings: 0, net_worth: v, funds_realized_day: 0, stocks_realized_day: 0, realized_day: 0, tax_day: 0,
    stocks_flow_day: 0, stocks_dividend_day: 0, stocks_return_day: null });
  const hold = (d, k, v) => ({ snap_date: d, asset_type: 'mf', asset_key: k, name: k, units: 10, cost: 100, price: v / 10,
    price_date: d, value: v, unrealized: v - 100, realized_day: 0, tax_day: 0 });
  const save = (days, holdings, from = '2026-12-01', to = null) => db.query(
    `select public.snapshot_save($1, $2, $3, $4::jsonb, $5::jsonb, 'v1') r`,
    [W, from, to, JSON.stringify(days), JSON.stringify(holdings)]).then((x) => x.rows[0].r);
  const stamp = async () => (await all(`select snap_date::text d, computed_at from public.portfolio_snapshots where user_id = $1 order by 1`, [W]));

  // First run: everything is new.
  assert.deepEqual(await save([day('2026-12-01', 110), day('2026-12-02', 120)],
    [hold('2026-12-01', 'A', 110), hold('2026-12-02', 'A', 120), hold('2026-12-02', 'B', 50)]), { removed: 0, holdings: 3, days: 2 });
  const before = await stamp();

  // Same figures again: nothing is written, computed_at stays.
  assert.deepEqual(await save([day('2026-12-01', 110), day('2026-12-02', 120)],
    [hold('2026-12-01', 'A', 110), hold('2026-12-02', 'A', 120), hold('2026-12-02', 'B', 50)]), { removed: 0, holdings: 0, days: 0 });
  assert.deepEqual(await stamp(), before);

  // 2 Dec's price changed and B was sold: one holding updated, B removed, one day updated.
  assert.deepEqual(await save([day('2026-12-01', 110), day('2026-12-02', 125)],
    [hold('2026-12-01', 'A', 110), hold('2026-12-02', 'A', 125)]), { removed: 1, holdings: 1, days: 1 });
  const rows = await all(`select snap_date::text d, asset_key k, value::float8 v from public.holding_snapshots where user_id = $1 order by 1, 2`, [W]);
  assert.deepEqual(rows, [{ d: '2026-12-01', k: 'A', v: 110 }, { d: '2026-12-02', k: 'A', v: 125 }]);
  const after = await stamp();
  assert.equal(after[0].computed_at.getTime(), before[0].computed_at.getTime());

  // A closed window touches nothing outside it.
  assert.deepEqual(await save([], [], '2026-12-01', '2026-12-01'), { removed: 1, holdings: 0, days: 0 });
  assert.equal((await one(`select count(*)::int n from public.holding_snapshots where user_id = $1 and snap_date = '2026-12-02'`, [W])).n, 1);

  // Service role only.
  await assert.rejects(asUser(db, W, () => db.query(`select public.snapshot_save($1, '2026-12-01', null, '[]', '[]', 'x')`, [W])), /permission denied/);
});
