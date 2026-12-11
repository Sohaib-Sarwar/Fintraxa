/** portfolio-snapshot Edge Function logic, against a fake database client. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { snapshotUser, run, todayPkt, saveWindows } from '../../supabase/functions/portfolio-snapshot/handler.js';

const U = '11111111-1111-1111-1111-111111111111';
const TABLES = {
  mf_ledger_entries: [{ id: 'e1', account_id: 'a1', fund_id: 'f1', unit_class: null, entry_type: 'purchase', trade_date: '2026-11-01', price_date: '2026-11-01', seq: 1, unit_delta: '100', gross_amount: '1000', net_amount: '1000', nav: '10', cash_direction: 'in' }],
  mf_ledger_components: [],
  mf_funds: [{ id: 'f1', name: 'Test Fund', amc_id: 'amc', mufap_slug: 'test-fund' }],
  mf_amcs: [{ id: 'amc', code: 'x', name: 'X' }],
  stock_transactions: [],
  income_expense_transactions: [],
  stock_dividends: [],
  mf_nav_history: [{ fund_id: 'f1', nav_date: '2026-11-02', price: '11', price_kind: 'nav', source: 'mufap' }],
  psx_price_history: [],
};

/** A tiny stand-in for supabase-js that records what was asked of it. */
function fakeDb() {
  const log = [];
  const writes = { insert: [], upsert: [], delete: [] };
  const builder = (table) => {
    const q = { table, filters: [] };
    const api = {
      select: () => api, order: () => api,
      eq: (c, v) => { q.filters.push(['eq', c, v]); return api; },
      in: (c, v) => { q.filters.push(['in', c, v]); return api; },
      or: (v) => { q.filters.push(['or', v]); return api; },
      gte: (c, v) => { q.filters.push(['gte', c, v]); return Promise.resolve({ error: null }); },
      range: () => { log.push(q); return Promise.resolve({ data: TABLES[table] ?? [], error: null }); },
      delete: () => { writes.delete.push(q); return api; },
      insert: (rows) => { writes.insert.push({ table, rows }); return Promise.resolve({ error: null }); },
      upsert: (rows, o) => { writes.upsert.push({ table, rows, o }); return Promise.resolve({ error: null }); },
    };
    return api;
  };
  const rpcs = [];
  return {
    log, writes, rpcs,
    from: builder,
    rpc: (name, args) => {
      rpcs.push([name, args]);
      if (name === 'snapshot_work') return Promise.resolve({ data: [{ user_id: U, from_date: '2026-11-01', started_at: 'T0' }], error: null });
      if (name === 'snapshot_save') return Promise.resolve({ data: { removed: 0, holdings: args.p_holdings.length, days: args.p_days.length }, error: null });
      return Promise.resolve({ data: null, error: null });
    },
  };
}

test('one user: reads only that user\'s rows (and public NAVs), saves the recomputed days via snapshot_save', async () => {
  const db = fakeDb();
  const r = await snapshotUser(db, U, '2026-11-01', '2026-11-03');
  assert.deepEqual([r.from, r.to, r.days], ['2026-11-01', '2026-11-03', 3]);
  for (const t of ['mf_ledger_entries', 'stock_transactions', 'income_expense_transactions', 'stock_dividends', 'mf_ledger_components']) {
    assert.ok(db.log.find((q) => q.table === t).filters.some(([k, c, v]) => k === 'eq' && c === 'user_id' && v === U), `${t} filtered by user`);
  }
  const navQ = db.log.find((q) => q.table === 'mf_nav_history');
  assert.ok(navQ.filters.some(([k, v]) => k === 'or' && v === `user_id.is.null,user_id.eq.${U}`), 'never another user\'s statement NAVs');
  // No table writes from the function: one snapshot_save call, which writes only what changed.
  assert.deepEqual([db.writes.delete.length, db.writes.insert.length, db.writes.upsert.length], [0, 0, 0]);
  const saves = db.rpcs.filter(([n]) => n === 'snapshot_save').map(([, a]) => a);
  assert.equal(saves.length, 1);
  assert.deepEqual([saves[0].p_user, saves[0].p_from, saves[0].p_to], [U, '2026-11-01', null]);
  assert.ok(saves[0].p_version);
  assert.deepEqual(saves[0].p_holdings.map((h) => [h.snap_date, h.value, h.unrealized]), [
    ['2026-11-01', 1000, 0], ['2026-11-02', 1100, 100], ['2026-11-03', 1100, 100],
  ]);
  assert.deepEqual(saves[0].p_days.map((d) => [d.snap_date, d.funds_value, d.net_worth]), [['2026-11-01', 1000, 1000], ['2026-11-02', 1100, 1100], ['2026-11-03', 1100, 1100]]);
  assert.deepEqual(r.written, { removed: 0, holdings: 3, days: 3 });
});

test('run: asks the database who needs work, and marks each user done only after it succeeds', async () => {
  const db = fakeDb();
  const results = await run(db);
  assert.equal(results.length, 1);
  // The statements' 4-dp unit balances are read for that user only, between the work list and done.
  assert.deepEqual(db.rpcs.map(([n]) => n), ['snapshot_work', 'mf_unit_checkpoints', 'snapshot_save', 'snapshot_done']);
  assert.deepEqual(db.rpcs[1][1], { p_user: U });
  assert.deepEqual(db.rpcs[3][1], { p_user: U, p_started: 'T0' });
});

test('saveWindows: whole days, at most the limit per call, no gaps, last window open-ended', () => {
  const h = (d, k) => ({ snap_date: d, asset_type: 'psx', asset_key: k });
  const days = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-05'].map((d) => ({ snap_date: d }));
  const holdings = [h('2026-11-01', 'A'), h('2026-11-01', 'B'), h('2026-11-02', 'A'), h('2026-11-02', 'B'), h('2026-11-03', 'A'), h('2026-11-05', 'A')];
  const w = saveWindows(days, holdings, '2026-11-01', 3);
  assert.deepEqual(w.map((x) => [x.from, x.to, x.days.length, x.holdings.length]), [
    ['2026-11-01', '2026-11-01', 1, 2],
    ['2026-11-02', '2026-11-04', 2, 3],   // 4 Nov has no rows but sits inside, so stale rows there go too
    ['2026-11-05', null, 1, 1],
  ]);
  // Nothing recomputed: one open window, so every old holding from `from` on is cleared.
  assert.deepEqual(saveWindows([], [], '2026-11-01'), [{ from: '2026-11-01', to: null, days: [], holdings: [] }]);
  // A day bigger than the limit still goes whole, alone.
  assert.deepEqual(saveWindows([], [h('2026-11-01', 'A'), h('2026-11-01', 'B'), h('2026-11-01', 'C')], '2026-11-01', 2).map((x) => x.holdings.length), [3]);
});

test('today is the Pakistan date', () => {
  assert.equal(todayPkt(Date.parse('2026-11-08T19:30:00Z')), '2026-11-09'); // 00:30 PKT
  assert.equal(todayPkt(Date.parse('2026-11-08T18:30:00Z')), '2026-11-08'); // 23:30 PKT
});

test('the function\'s engine copies are identical to the app\'s engines', () => {
  execFileSync(process.execPath, ['scripts/sync-snapshot-engine.mjs', '--check'], { stdio: 'pipe' });
});
