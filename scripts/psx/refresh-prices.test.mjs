// Edge Function refresh-prices (supabase/functions/refresh-prices/handler.js), with a fake
// database and a fake market worker. Fake prices only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refresh, pickFund, pickNewest, MIN_GAP_MS, ABANDONED_MS, BATCH, retryManagers } from '../../supabase/functions/refresh-prices/handler.js';

/** Just enough of supabase-js: one table (market_refresh_runs) and two RPCs. */
function fakeAdmin({ targets, lastRun = null, tables = {}, recentAi = [] }) {
  const runs = []; const saved = []; const stuck = []; const filters = [];
  const table = (name) => {
    const q = { _op: 'select', _patch: null, _id: null, _name: name, _ai: false };
    Object.assign(q, {
      select: () => q, eq: (c, v) => { if (c === 'id') q._id = v; else if (!q._patch) filters.push([c, 'eq', v]); return q; },
      is: (c, v) => { if (!q._patch) filters.push([c, 'is', v]); return q; }, order: () => q,
      in: () => q, gte: () => q, lt: (c, v) => { q._stuck = v; return q; }, not: (c) => { if (String(c).startsWith('details->ai')) q._ai = true; return q; },
      limit: () => (tables[name] || q._ai ? Promise.resolve({ data: q._ai ? recentAi : tables[name] }) : q),
      maybeSingle: async () => ({ data: lastRun }),
      insert: (row) => { const r = { id: runs.length + 1, requested_at: new Date(0).toISOString(), status: 'running', ...row }; runs.push(r); q._row = r; return q; },
      update: (patch) => { q._patch = patch; return q; },
      single: async () => {
        if (q._patch) { const r = runs.find((x) => x.id === q._id); Object.assign(r, q._patch); return { data: r }; }
        return { data: q._row };
      },
      then: (res) => { if (q._stuck) { stuck.push({ before: q._stuck, patch: q._patch }); } else if (q._patch) { const r = runs.find((x) => x.id === q._id); Object.assign(r, q._patch); } res({ data: null }); },
    });
    return q;
  };
  const admin = {
    runs, saved, stuck, filters, targetArgs: [],
    from: (name) => table(name),
    rpc: async (name, args) => {
      if (name === 'market_refresh_targets') { admin.targetArgs.push(args); return { data: targets }; }
      if (name === 'market_refresh_save') { saved.push(args); return { data: { psx_saved: args.p_psx.length, funds_saved: args.p_funds.length } }; }
      return { error: new Error(`unknown rpc ${name}`) };
    },
  };
  return admin;
}

const targets = {
  psx: ['MEBL', 'FFC'],
  funds: [
    { id: 'f1', name: 'Al Ameen Islamic Cash Fund', category: 'Shariah Compliant Money Market', slug: 'al-ameen-islamic-cash-fund' },
    { id: 'f2', name: 'HBL Income Fund', category: 'Income', slug: 'hbl-income-fund' },
  ],
};

const UBL = 'UBL Fund Managers Limited';
const worker = ({ mufapBlocked = false, amc = [] } = {}) => async (body) => {
  if (body.source === 'amc') {
    return { status: amc.length ? 'ok' : 'unavailable', managers: [{ amc: UBL, id: 'ubl', status: 'ok', url: 'https://ubl.example/prices' }], unsupported: [], funds: amc };
  }
  if (body.source === 'psx') {
    return { quotes: [
      { symbol: 'MEBL', status: 'ok', price: 570.78, change: 20.53, change_pct: 3.73, as_of: '2026-11-10', as_of_text: 'Tue, Nov 10, 2026 3:49 PM' },
      { symbol: 'FFC', status: 'ok', price: 562.62, change: -3.12, change_pct: -0.55, as_of: '2026-11-10' },
    ] };
  }
  if (mufapBlocked) return { status: 'blocked', error: 'MUFAP refused the request (Cloudflare challenge).', ray: 'r1', funds: [] };
  if (body.tab === 1) {
    return { status: 'ok', funds: [
      { name: 'Al Ameen Islamic Cash Fund', category: 'Shariah Compliant Money Market', nav: 105.1014, validity_date: '2026-11-10' },
      { name: 'HBL Income Fund', category: 'Income', nav: 117.4659, validity_date: '2026-11-05' },
    ] };
  }
  return { status: 'ok', funds: [
    { name: 'Al Ameen Islamic Cash Fund', category: 'Shariah Compliant Money Market', nav: 105.1014, validity_date: '2026-11-10', repurchase_price: 105.1014 },
    { name: 'HBL Income Fund', category: 'Income', nav: 117.4684, validity_date: '2026-11-06', repurchase_price: 117.4684 },
  ] };
};

test('the newer of MUFAP\'s two tables wins; its repurchase price only counts for the same day', () => {
  // HBL Income Fund, 8 Nov 2026: tab=1 117.4659 @ 5 Nov, tab=3 117.4684 @ 6 Nov.
  assert.deepEqual(pickFund({ nav: 117.4659, validity_date: '2026-11-05' }, { nav: 117.4684, validity_date: '2026-11-06', repurchase_price: 117.4684 }),
    { nav_date: '2026-11-06', price: 117.4684, kind: 'repurchase', nav: 117.4684, source: 'mufap' });
  // tab=1 ahead: its NAV, and tab=3's older repurchase price is not used.
  assert.deepEqual(pickFund({ nav: 250.4, validity_date: '2026-11-09' }, { nav: 248.16, validity_date: '2026-11-04', repurchase_price: 250.44 }),
    { nav_date: '2026-11-09', price: 250.4, kind: 'nav', nav: 250.4, source: 'mufap' });
  assert.equal(pickFund(null, null), null);
});

test('a refresh fetches only the holdings, saves them, and reports each step', async () => {
  const admin = fakeAdmin({ targets });
  const events = [];
  const run = await refresh({ userId: 'u1', admin, quotes: worker(), emit: (e) => events.push(e) });
  assert.deepEqual(events.map((e) => e.type).filter((t) => t !== 'source'), ['start', 'holdings', 'saving', 'done']);
  assert.deepEqual(events.filter((e) => e.type === 'source').map((e) => e.source).sort(), ['mufap_tab1', 'mufap_tab3', 'psx']);
  const [saved] = admin.saved;
  assert.deepEqual(saved.p_psx.map((r) => [r.symbol, r.day, r.close]), [['MEBL', '2026-11-10', 570.78], ['FFC', '2026-11-10', 562.62]]);
  assert.deepEqual(saved.p_funds.map((r) => [r.fund_id, r.nav_date, r.price, r.kind]), [['f1', '2026-11-10', 105.1014, 'repurchase'], ['f2', '2026-11-06', 117.4684, 'repurchase']]);
  assert.equal(run.status, 'ok');
  assert.deepEqual([run.psx_requested, run.psx_updated, run.mufap_requested, run.mufap_updated], [2, 2, 2, 2]);
  assert.deepEqual(run.details.steps.map((s) => s.name).sort(), ['holdings', 'mufap_tab1', 'mufap_tab3', 'psx', 'save']);
});

test('MUFAP refusing is a partial run that says so; PSX is still saved', async () => {
  const admin = fakeAdmin({ targets });
  const run = await refresh({ userId: 'u1', admin, quotes: worker({ mufapBlocked: true }), emit: () => {} });
  assert.equal(run.status, 'partial');
  assert.equal(run.psx_updated, 2);
  assert.equal(run.mufap_updated, 0);
  assert.deepEqual([run.details.mufap.status, run.details.mufap.ray], ['blocked', 'r1']);
});

test('one refresh at a time per user', async () => {
  const recent = { id: 9, status: 'ok', requested_at: new Date(Date.now() - MIN_GAP_MS / 2).toISOString() };
  await assert.rejects(refresh({ userId: 'u1', admin: fakeAdmin({ targets, lastRun: recent }), quotes: worker(), emit: () => {} }), (e) => e.status === 429);
  const running = { id: 9, status: 'running', requested_at: new Date(Date.now() - 30_000).toISOString() };
  await assert.rejects(refresh({ userId: 'u1', admin: fakeAdmin({ targets, lastRun: running }), quotes: worker(), emit: () => {} }), /already running/);
});

test('a failing manager site is asked once more, only while its fund is behind', async () => {
  const now = Date.parse('2026-12-28T21:45:00Z'); // 29 Dec, 02:45 PKT
  const fund = (nav_date) => [{ amc: UBL, mufapName: 'Al Ameen Islamic Cash Fund', mufapCategory: 'Shariah Compliant Money Market', published: { nav_date } }];
  const failed = { status: 'unavailable', managers: [{ amc: UBL, status: 'unavailable', http: 522 }], funds: [] };
  let asked = 0;
  const up = async () => { asked += 1; return { status: 'ok', managers: [{ amc: UBL, status: 'ok' }], funds: [{ name: 'Al-Ameen Islamic Cash Fund', amc: UBL, validity_date: '2026-12-29', price: 106.57 }] }; };
  const r = await retryManagers(failed, fund('2026-12-28'), up, now);
  assert.deepEqual([asked, r.status, r.funds.length, r.managers.map((m) => [m.status, m.retried])], [1, 'ok', 1, [['ok', true]]]);
  await retryManagers(failed, fund('2026-12-29'), up, now);                                                  // already current
  await retryManagers({ ...failed, managers: [{ amc: UBL, status: 'blocked' }] }, fund('2026-12-28'), up, now); // a refusal
  assert.equal(asked, 1);
  assert.equal(await retryManagers(failed, fund('2026-12-28'), async () => { throw new Error('down'); }, now), failed, 'still down: unchanged');
  assert.equal(await retryManagers(null, [], up, now), null);
});

test('runs cut off by the platform are closed, not left running', async () => {
  const admin = fakeAdmin({ targets });
  const now = Date.now();
  await refresh({ userId: 'u1', admin, quotes: worker(), emit: () => {}, now: () => now });
  assert.equal(admin.stuck.length, 1);
  assert.equal(admin.stuck[0].patch.status, 'failed');
  assert.equal(now - Date.parse(admin.stuck[0].before), ABANDONED_MS);
  assert.equal(admin.runs[0].status, 'ok', 'the new run is untouched');
});

test('nothing held: nothing fetched, an empty run', async () => {
  let called = 0;
  const run = await refresh({ userId: 'u1', admin: fakeAdmin({ targets: { psx: [], funds: [] } }), quotes: async () => { called += 1; return {}; }, emit: () => {} });
  assert.equal(called, 0);
  assert.equal(run.status, 'ok');
});

test('a refreshed PSX price replaces the board only when it is newer', async () => {
  const { preferNewerPrices } = await import('../../src/lib/psx/livePrices.js');
  const live = { MEBL: { symbol: 'MEBL', current: 550.25, change: -4.77 }, FFC: { symbol: 'FFC', current: 562.62 } };
  const history = {
    MEBL: [{ date: '2026-11-06', close: '550.25' }, { date: '2026-11-10', close: '570.78', change: '20.53', change_pct: '3.73' }], // refreshed today
    FFC: [{ date: '2026-11-06', close: '562.62' }],                                                                             // same day as the board
  };
  const out = preferNewerPrices(live, history, '2026-11-06');
  assert.deepEqual([out.MEBL.current, out.MEBL.change_pct, out.MEBL.as_of, out.MEBL.refreshed], [570.78, 3.73, '2026-11-10', true]);
  assert.equal(out.FFC.current, 562.62, 'same date, times unknown: the board wins');
  assert.equal(out.FFC.refreshed, undefined);
  // Same session, the refresh fetched after the board was published: the later fetch wins (owner, 2026-12-04).
  const sameDay = { FFC: [{ date: '2026-11-06', close: '563.10', change_pct: '0.08', captured_at: '2026-11-06T16:30:00Z' }] };
  const later = preferNewerPrices(live, sameDay, '2026-11-06', '2026-11-06T13:53:00Z');
  assert.deepEqual([later.FFC.current, later.FFC.refreshed, later.FFC.fetched_at], [563.1, true, '2026-11-06T16:30:00Z']);
  const earlier = preferNewerPrices(live, { FFC: [{ ...sameDay.FFC[0], captured_at: '2026-11-06T10:00:00Z' }] }, '2026-11-06', '2026-11-06T13:53:00Z');
  assert.equal(earlier.FFC.current, 562.62, 'an intraday read older than the board loses to it');
  assert.equal(preferNewerPrices(live, { FFC: [{ date: '2026-11-05', close: '1', captured_at: '2026-11-07T00:00:00Z' }] }, '2026-11-06', '2026-11-06T13:53:00Z').FFC.current, 562.62, 'an older session never wins');
});

test('a fund is looked up by its MUFAP link, not by the name Fintraxa stores', async () => {
  // Stored with a statement's spelling; its slug points at MUFAP's row.
  const admin = fakeAdmin({ targets: { psx: [], funds: [{ id: 'f9', name: 'AL-AMEEN ISLAMIC CASH FUND (Class B)', category: null, slug: 'al-ameen-islamic-cash-fund' }] } });
  const asked = [];
  const quotes = async (body) => { asked.push(body); return worker()(body); };
  const index = new Map([['al-ameen-islamic-cash-fund', { fund_name: 'Al Ameen Islamic Cash Fund', category: 'Shariah Compliant Money Market' }]]);
  const run = await refresh({ userId: 'u1', admin, quotes, emit: () => {}, mufapIndex: async () => index });
  assert.deepEqual(asked[0].funds, [{ name: 'Al Ameen Islamic Cash Fund', category: 'Shariah Compliant Money Market' }]);
  assert.deepEqual(admin.saved[0].p_funds.map((r) => [r.fund_id, r.price]), [['f9', 105.1014]]);
  assert.equal(run.mufap_updated, 1);
});

// Al-Ameen Islamic Cash Fund, 10 Nov 2026: MUFAP's last row 105.0610 @ 7 Nov (refused since),
// UBL's own page 105.1289 @ 11 Nov.
const ublCash = { name: 'Al-Ameen Islamic Cash Fund', amc: UBL, validity_date: '2026-11-11', price: 105.1289, kind: 'repurchase', nav: 105.1289, source_url: 'https://ubl.example/prices' };
const ameen = { id: 'f1', name: 'Al Ameen Islamic Cash Fund', category: 'Shariah Compliant Money Market', slug: 'al-ameen-islamic-cash-fund' };
const ameenIndex = new Map([['al-ameen-islamic-cash-fund', { fund_name: 'Al Ameen Islamic Cash Fund', category: 'Shariah Compliant Money Market', amc: UBL }]]);

test('the newest of MUFAP and the fund manager wins; MUFAP wins a tie', () => {
  const mufap = { nav_date: '2026-11-07', price: 105.061, kind: 'repurchase', nav: 105.061, source: 'mufap' };
  assert.equal(pickNewest(mufap, ublCash).source, 'amc');
  assert.equal(pickNewest(mufap, ublCash).price, 105.1289);
  assert.equal(pickNewest({ ...mufap, nav_date: '2026-11-11' }, ublCash).source, 'mufap', 'same day: MUFAP');
  assert.equal(pickNewest(null, ublCash).nav_date, '2026-11-11', 'MUFAP silent: the manager');
  assert.equal(pickNewest(mufap, null), mufap);
  assert.equal(pickNewest(null, null), null);
});

test("MUFAP refusing no longer costs the fund its price: the manager's page is used", async () => {
  const admin = fakeAdmin({ targets: { psx: ['MEBL'], funds: [ameen] } });
  const asked = [];
  const quotes = async (body) => { asked.push(body); return worker({ mufapBlocked: true, amc: [ublCash] })(body); };
  const run = await refresh({ userId: 'u1', admin, quotes, mufapIndex: async () => ameenIndex });
  assert.deepEqual(asked.find((b) => b.source === 'amc').funds, [{ name: 'Al Ameen Islamic Cash Fund', amc: UBL }], "asked by MUFAP's name and manager");
  assert.deepEqual(admin.saved[0].p_funds, [{ fund_id: 'f1', nav_date: '2026-11-11', price: 105.1289, kind: 'repurchase', source: 'amc', slug: 'https://ubl.example/prices' }]);
  assert.equal(run.mufap_updated, 1);
  assert.equal(run.details.mufap.status, 'blocked', "MUFAP's refusal is still reported");
  assert.equal(run.details.amc.status, 'ok');
});

test('a fund whose manager is unknown is not sent to the manager source', async () => {
  const admin = fakeAdmin({ targets: { psx: [], funds: [ameen] } });
  const asked = [];
  await refresh({ userId: 'u1', admin, quotes: async (b) => { asked.push(b.source); return worker()(b); }, mufapIndex: async () => new Map() });
  assert.ok(!asked.includes('amc'));
});

test("the scheduled run covers everyone's holdings, in batches the worker accepts", async () => {
  const symbols = Array.from({ length: BATCH + 5 }, (_, i) => `S${i}`);
  const admin = fakeAdmin({ targets: { psx: symbols, funds: [] } });
  const batches = [];
  const quotes = async (body) => {
    batches.push(body.symbols.length);
    return { quotes: body.symbols.map((s) => ({ symbol: s, status: 'ok', price: 10, as_of: '2026-11-10' })) };
  };
  const run = await refresh({ userId: null, admin, quotes });
  assert.deepEqual(admin.targetArgs, [{ p_user: null }], "null = every user's holdings");
  assert.deepEqual(admin.filters, [['user_id', 'is', null]], 'its own one-at-a-time check');
  assert.equal(admin.runs[0].kind, 'scheduled');
  assert.deepEqual(batches.sort((a, b) => b - a), [BATCH, 5]);
  assert.equal(run.psx_updated, BATCH + 5);
});

// ── 2026-11-22: managers behind a bot challenge (MCB) via Gemini URL context; the published MUFAP file ──
import { acceptReads, parseReader, readManagersViaAi, readerPrompt } from '../../supabase/functions/refresh-prices/amcReader.js';
import { newerOf, publishedPick } from '../../supabase/functions/refresh-prices/handler.js';

test('the AI page reader keeps only a NAV two reads agree on, recent and plausible', () => {
  const names = ['MCB Cash Management Optimizer', 'Alhamra Cash Management Optimizer', 'MCB Pakistan Stock Market Fund'];
  const read = (rows) => ({ page_read: true, funds: rows.map(([fund, nav, date]) => ({ fund, nav, date })) });
  const a = read([[names[0], 106.9315, '2026-11-23'], [names[1], 104.8537, '2026-11-23'], [names[2], 160, '2026-11-20']]);
  const b = read([[names[0], 106.9315, '2026-11-23'], [names[1], 104.85, '2026-11-23'], [names[2], 160, '2026-11-20']]);
  const last = new Map([['mcbpakistanstockmarketfund', { price: 100, category: 'Equity' }]]);
  const ok = acceptReads(a, b, names, { today: '2026-11-22', last });
  assert.deepEqual(ok.map((r) => [r.name, r.price, r.validity_date]), [[names[0], 106.9315, '2026-11-23']], 'disagreeing reads and a 60% jump are dropped');
  assert.deepEqual(acceptReads(a, a, [names[0]], { today: '2026-12-20' }), [], 'a NAV dated weeks ago is not taken');
  assert.deepEqual(acceptReads({ ...a, page_read: false }, a, names, { today: '2026-11-22' }), [], 'nothing when the page was not read');
  assert.deepEqual(parseReader('```json\n{"page_read":true,"funds":[]}\n```'), { page_read: true, funds: [] });
  assert.equal(parseReader('no json here'), null);
  assert.match(readerPrompt('https://x.test/prices', ['A Fund']), /Do not use any other website/);
});

test('readManagersViaAi reads only the managers behind a challenge: a fresh and a stored copy, twice each; the newer wins', async () => {
  let calls = 0;
  const generate = async (prompt) => {
    calls += 1;
    // The fresh copy met the bot check (no prices); the stored copy has them.
    if (/\?fx=/.test(prompt)) return '{"page_read":true,"funds":[{"fund":"MCB Cash Management Optimizer","nav":null}]}';
    return '{"page_read":true,"funds":[{"fund":"MCB Cash Management Optimizer","nav":106.9315,"date":"2026-11-23"}]}';
  };
  const r = await readManagersViaAi([
    { name: 'MCB Cash Management Optimizer', amc: 'MCB Investment Management Limited' },
    { name: 'UBL Stock Advantage Fund', amc: 'UBL Fund Managers Limited' },
  ], { generate, today: '2026-11-22' });
  assert.equal(calls, 4);
  assert.deepEqual(r.funds.map((f) => [f.name, f.price, f.amc]), [['MCB Cash Management Optimizer', 106.9315, 'MCB Investment Management Limited']]);
  assert.deepEqual((await readManagersViaAi([{ name: 'X', amc: 'MCB Investment Management Limited' }], {})).funds, [], 'no key, no reading');
});

test('the published MUFAP file is a dated fallback; the newest price wins', () => {
  const pub = publishedPick({ nav: 106.841, repurchase_price: 106.841, validity_date: '2026-11-20' });
  assert.deepEqual(pub, { nav_date: '2026-11-20', price: 106.841, kind: 'repurchase', nav: 106.841, source: 'mufap' });
  assert.equal(publishedPick({ nav: 0, validity_date: '2026-11-20' }), null);
  assert.equal(newerOf(null, pub), pub);
  const live = { nav_date: '2026-11-21', price: 107 };
  assert.equal(newerOf(live, pub), live);
  assert.equal(pickNewest(newerOf(null, pub), { validity_date: '2026-11-23', price: 106.9315, kind: 'nav' }).source, 'amc');
});

test('price stamp: the day a price is for, when it was fetched (PKT) and where from', async () => {
  const { stockStamp, fundStamp, stampTime, fetchedShort } = await import('../../src/lib/market/priceStamp.js');
  assert.equal(stampTime('2026-11-20T15:01:10Z'), '20 Nov 2026, 8:01 pm PKT');
  assert.equal(stampTime('2026-11-21T19:30:00Z'), '22 Nov 2026, 12:30 am PKT');
  assert.equal(stampTime(null), null);
  assert.equal(fetchedShort('2026-11-22T05:00:00Z', Date.parse('2026-11-22T09:00:00Z')), 'fetched today 10:00 am');
  const s = stockStamp({ symbol: 'OGDC', price: 312.55, priceSource: 'live', priceRefreshed: true, priceDate: '2026-11-20', priceFetchedAt: '2026-11-20T15:01:10Z' });
  assert.deepEqual(s.rows, [['Price for', '20 Nov 2026'], ['Fetched', '20 Nov 2026, 8:01 pm PKT'], ['Source', 'PSX company page (price refresh)']]);
  assert.equal(stockStamp({ symbol: 'X', price: 10, priceSource: 'trade' }).rows[1][1], 'Not fetched: taken from your trade');
  const f = fundStamp({ value: 101.2345, date: '2026-11-21', source: 'amc', kind: 'repurchase', fetchedAt: null }, 'Fund');
  assert.deepEqual(f.rows[0], ['Repurchase price for', '21 Nov 2026']);
  assert.equal(f.rows[1][1], 'Time not recorded');
  assert.equal(stockStamp({ price: null }), null);
});

test('refresh summary: updated vs not updated, each with its reason', async () => {
  const { refreshSummary } = await import('../../src/lib/market/refreshSummary.js');
  const run = { finished_at: '2026-11-22T06:12:00Z', duration_ms: 9300, details: {
    psx: [{ symbol: 'AAA', status: 'ok', price: 10, as_of: '2026-11-20', as_of_text: 'PSX screener, 2026-11-20' }, { symbol: 'BBB', status: 'unavailable' }],
    funds: [{ name: 'F1', amc: 'M1', source: 'amc', price: 100, nav_date: '2026-11-21', kind: 'nav' }, { name: 'F2', amc: 'M2', status: 'not_found' }],
    amc: { managers: [{ amc: 'M1', status: 'ok', via: 'gemini_url_context' }, { amc: 'M2', status: 'unavailable' }], unsupported: [] } } };
  const s = refreshSummary(run);
  assert.equal(s.tone, 'partial');
  assert.equal(s.headline, 'Partly updated: 1 of 2 stocks and 1 of 2 funds.');
  assert.equal(s.updated[0].source, 'PSX screener (all stocks page)');
  assert.equal(s.updated[1].source, 'M1 website, via Google');
  assert.match(s.notUpdated[0].reason, /did not answer in time/);
  assert.match(s.notUpdated[1].reason, /M2’s website did not answer/);
  const all = refreshSummary({ details: { psx: [{ symbol: 'AAA', status: 'ok', price: 1, as_of: '2026-11-20' }], funds: [] } });
  assert.equal(all.tone, 'ok');
  assert.equal(all.headline, 'Prices updated: all 1 stock.');
});

import { aiFallback, acceptPsx, acceptFunds, expectedPsxDay, expectedNavDay, hostOf } from '../../supabase/functions/refresh-prices/aiFallback.js';

test('AI fallback: the day a price should be for (PKT, weekends skipped)', () => {
  const at = (iso) => Date.parse(iso);
  assert.equal(expectedPsxDay(at('2026-12-04T04:00:00Z')), '2026-12-03', 'Fri 09:00 PKT: before the open, Thursday');
  assert.equal(expectedPsxDay(at('2026-12-04T06:00:00Z')), '2026-12-04', 'Fri 11:00 PKT: today');
  assert.equal(expectedPsxDay(at('2026-12-06T06:00:00Z')), '2026-12-04', 'Sunday: Friday');
  assert.equal(expectedPsxDay(at('2026-12-07T02:00:00Z')), '2026-12-04', 'Mon 07:00 PKT: Friday');
  assert.equal(expectedNavDay(at('2026-12-04T15:00:00Z')), '2026-12-03', 'Fri 20:00 PKT: Thursday NAV');
  assert.equal(expectedNavDay(at('2026-12-04T17:00:00Z')), '2026-12-04', 'Fri 22:00 PKT: Friday NAV');
  assert.equal(expectedNavDay(at('2026-12-05T10:00:00Z')), '2026-12-04', 'Saturday: Friday NAV');
  assert.equal(hostOf('https://www.ublfunds.com.pk/x'), 'ublfunds.com.pk');
});

test('AI fallback keeps a PSX price only when two reads agree, from PSX, recent, newer and within the daily limit', () => {
  const r = (quotes, hosts = ['dps.psx.com.pk']) => ({ json: { quotes }, hosts });
  const q = (symbol, price, date, url = `https://dps.psx.com.pk/company/${symbol}`) => ({ symbol, price, change: 1, change_pct: 0.5, date, source_url: url });
  const a = r([q('FFC', 579.46, '2026-12-04'), q('MEBL', 545.07, '2026-12-04'), q('SYS', 200, '2026-12-04'), q('LUCK', 418, '2026-12-04', 'https://example.com/luck')]);
  const b = r([q('FFC', 579.46, '2026-12-04'), q('MEBL', 545, '2026-12-04'), q('SYS', 200, '2026-12-04'), q('LUCK', 418, '2026-12-04', 'https://example.com/luck')]);
  const last = new Map([['FFC', { close: 576.73, date: '2026-12-03' }], ['SYS', { close: 118.84, date: '2026-12-03' }]]);
  const ok = acceptPsx(a, b, ['FFC', 'MEBL', 'SYS', 'LUCK'], { today: '2026-12-04', last });
  assert.deepEqual(ok.map((x) => [x.symbol, x.price, x.as_of]), [['FFC', 579.46, '2026-12-04']], 'disagreeing reads, a 68% jump and a non-PSX page are dropped');
  assert.deepEqual(acceptPsx(a, a, ['FFC'], { today: '2026-12-04', after: new Map([['FFC', '2026-12-04']]) }), [], 'not newer than what the other sources had');
  assert.deepEqual(acceptPsx(a, a, ['FFC'], { today: '2026-12-02' }), [], 'a date after today is not taken');
  assert.deepEqual(acceptPsx(r(a.json.quotes, ['example.com']), r(a.json.quotes, ['example.com']), ['FFC'], { today: '2026-12-04' }), [], 'PSX was neither read nor cited');
});

test('AI fallback keeps a fund NAV only from the manager\'s own site or MUFAP, agreed twice and plausible', () => {
  const amc = 'Al Meezan Investment Management Limited';
  const r = (funds, hosts = ['almeezangroup.com', 'mufap.com.pk']) => ({ json: { funds }, hosts });
  const f = (fund, nav, date, url) => ({ fund, nav, date, source_url: url });
  const names = ['Meezan Islamic Fund', 'KSE Meezan Index Fund', 'Al Meezan Mutual Fund', 'Meezan Cash Fund'];
  const rows = [
    f(names[0], 161.5, '2026-12-04', 'https://www.almeezangroup.com/fund-prices/'),
    f(names[1], 180.9, '2026-12-04', 'https://www.mufap.com.pk/Industry/IndustryStatDaily?tab=1'),
    f(names[2], 49.7, '2026-12-04', 'https://www.somenews.pk/meezan'),
    f(names[3], 60, '2026-12-04', 'https://www.almeezangroup.com/fund-prices/'),
  ];
  const last = new Map([['meezancashfund', { price: 53.86, category: 'Money Market' }]]);
  const ok = acceptFunds(r(rows), r(rows), names, amc, { today: '2026-12-04', last });
  assert.deepEqual(ok.map((x) => [x.name, x.price, x.source]), [[names[0], 161.5, 'amc'], [names[1], 180.9, 'mufap']], 'a news site and an 11% money-market jump are dropped');
  assert.deepEqual(acceptFunds(r(rows), r(rows.map((x) => ({ ...x, nav: x.nav + 0.01 }))), names, amc, { today: '2026-12-04' }), [], 'the two reads must agree');
});

test('refresh: what every source left missing or behind is read by AI, saved and reported as such', async () => {
  const MEEZAN = 'Al Meezan Investment Management Limited';
  const tgt = { psx: ['FFC', 'MEBL'], funds: [{ id: 'f9', name: 'Meezan Islamic Fund', category: 'Equity', slug: 'meezan-islamic-fund', amc_name: MEEZAN }] };
  const admin = fakeAdmin({ targets: tgt, tables: {
    psx_price_history: [{ symbol: 'MEBL', price_date: '2026-12-03', close: '530.19' }],
    mf_nav_history: [{ fund_id: 'f9', nav_date: '2026-12-03', price: '162.2082' }],
  } });
  const quotes = async (body) => {
    if (body.source === 'psx') return { quotes: [{ symbol: 'FFC', status: 'ok', price: 579.46, change: 2.73, change_pct: 0.47, as_of: '2026-12-04' }, { symbol: 'MEBL', status: 'unavailable' }] };
    if (body.source === 'amc') return { status: 'ok', managers: [{ amc: MEEZAN, id: 'meezan', status: 'ok' }], funds: [{ name: 'Meezan Islamic Fund', amc: MEEZAN, price: 162.2082, validity_date: '2026-12-03', kind: 'repurchase' }] };
    return { status: 'blocked', error: 'MUFAP refused the request (Cloudflare challenge).', funds: [] };
  };
  const asked = [];
  const research = async (prompt) => {
    asked.push(prompt);
    if (/dps\.psx\.com\.pk/.test(prompt)) return { text: '{"quotes":[{"symbol":"MEBL","price":545.07,"change":14.88,"change_pct":2.81,"date":"2026-12-04","source_url":"https://dps.psx.com.pk/company/MEBL"}]}', hosts: ['dps.psx.com.pk'] };
    return { text: '```json\n{"funds":[{"fund":"Meezan Islamic Fund","nav":163.1,"date":"2026-12-04","source_url":"https://www.almeezangroup.com/fund-prices"}]}\n```', hosts: ['almeezangroup.com'] };
  };
  const events = [];
  // Fri 4 Dec 2026, 22:00 PKT: Friday's close and Friday's NAV are due.
  const run = await refresh({ userId: 'u1', admin, quotes, research, emit: (e) => events.push(e), now: () => Date.parse('2026-12-04T17:00:00Z') });
  assert.equal(asked.length, 4, 'one PSX group and one manager, each read twice');
  assert.match(asked.find((p) => /Meezan Islamic/.test(p)), /almeezangroup\.com/);
  const saved = admin.saved[0];
  assert.deepEqual(saved.p_psx.map((r) => [r.symbol, r.day, r.close]), [['FFC', '2026-12-04', 579.46], ['MEBL', '2026-12-04', 545.07]]);
  assert.deepEqual(saved.p_funds.map((r) => [r.fund_id, r.nav_date, r.price, r.source]), [['f9', '2026-12-03', 162.2082, 'amc'], ['f9', '2026-12-04', 163.1, 'amc']]);
  assert.equal(run.status, 'ok');
  assert.equal(run.psx_updated, 2);
  assert.equal(run.mufap_updated, 1);
  assert.deepEqual(run.details.ai.matched, { psx: 1, funds: 1 });
  assert.ok(events.some((e) => e.type === 'source' && e.source === 'ai' && e.matched === 2));
  const { refreshSummary } = await import('../../src/lib/market/refreshSummary.js');
  const sum = refreshSummary(run);
  assert.equal(sum.headline, 'Prices updated: all 2 stocks and all 1 fund.');
  assert.deepEqual(sum.updated.map((u) => u.source), ['PSX company page', 'PSX company page, read by Google AI', 'Al Meezan website, read by Google AI']);
});

test('refresh: nothing behind, or asked a few minutes ago, means no AI call', async () => {
  let calls = 0;
  const research = async () => { calls += 1; return { text: '{}', hosts: [] }; };
  const quotes = async (body) => (body.source === 'psx' ? { quotes: [{ symbol: 'FFC', status: 'ok', price: 579.46, as_of: '2026-12-04' }] } : { status: 'ok', funds: [] });
  const now = () => Date.parse('2026-12-04T17:00:00Z');
  await refresh({ userId: 'u1', admin: fakeAdmin({ targets: { psx: ['FFC'], funds: [] } }), quotes, research, now });
  assert.equal(calls, 0, 'everything current');
  const behind = async () => ({ quotes: [{ symbol: 'FFC', status: 'unavailable' }] });
  const run = await refresh({ userId: 'u1', admin: fakeAdmin({ targets: { psx: ['FFC'], funds: [] }, recentAi: [{ id: 7 }] }), quotes: behind, research, now });
  assert.equal(calls, 0, 'cooldown');
  assert.equal(run.details.ai.skipped, 'cooldown');
  assert.equal(run.status, 'failed');
});

test('AI fallback asks nothing without a key', async () => {
  const r = await aiFallback({ stocks: [{ symbol: 'FFC' }], funds: [], research: null });
  assert.deepEqual(r, { psx: [], funds: [], groups: [] });
});

import { printedDate, readDate, freshUrl, cleanUrl } from '../../supabase/functions/refresh-prices/aiFallback.js';

test('a printed date is read day first, by us, not by the model (04-12-2026 was once read as 4 April)', () => {
  assert.equal(printedDate('04-12-2026'), '2026-12-04');
  assert.equal(printedDate('07/12/2026'), '2026-12-07');
  assert.equal(printedDate('7-Dec-2026'), '2026-12-07');
  assert.equal(printedDate('Dec 07, 2026'), '2026-12-07');
  assert.equal(printedDate('31-02-2026'), null);
  assert.equal(readDate({ date_text: '04-12-2026', date: '2026-04-04' }), '2026-12-04', 'what the page printed wins');
  assert.equal(readDate({ date: '2026-12-04' }), '2026-12-04');
  const url = freshUrl('https://www.mcbfunds.com/daily-funds-mobile/', Date.parse('2026-12-04T17:30:00Z'));
  assert.match(url, /\?fx=\d+$/, 'a fresh copy, not Google\'s cached one');
  assert.equal(cleanUrl(url), 'https://www.mcbfunds.com/daily-funds-mobile/');
});

test('money-market NAVs are due a working day ahead: Friday evening means Monday', () => {
  const fri2230 = Date.parse('2026-12-04T17:30:00Z');
  assert.equal(expectedNavDay(fri2230, 'Shariah Compliant Money Market'), '2026-12-07');
  assert.equal(expectedNavDay(fri2230, 'Equity'), '2026-12-04');
  assert.equal(expectedNavDay(Date.parse('2026-12-04T10:00:00Z'), 'Money Market'), '2026-12-04', 'Fri 15:00: Friday');
  assert.equal(expectedNavDay(Date.parse('2026-12-05T10:00:00Z'), 'Money Market'), '2026-12-07', 'Saturday: Monday');
});

const MCB = 'MCB Investment Management Limited';
const cmop = { id: 'm1', name: 'Alhamra Cash Management Optimizer', category: 'Shariah Compliant Money Market', slug: 'alhamra-cash-management-optimizer', amc_name: MCB };
const fri2230 = () => Date.parse('2026-12-04T17:30:00Z');

test('MCB money-market fund: the newer NAV on MCB\'s own page (printed day first) replaces MUFAP\'s', async () => {
  const admin = fakeAdmin({ targets: { psx: [], funds: [cmop] }, tables: { mf_nav_history: [{ fund_id: 'm1', nav_date: '2026-12-04', price: '105.1965' }] } });
  const index = new Map([[cmop.slug, { fund_name: cmop.name, category: cmop.category, amc: MCB, nav: 105.1965, repurchase_price: 105.1965, validity_date: '2026-12-04' }]]);
  const prompts = [];
  const generate = async (prompt) => {
    prompts.push(prompt);
    return /\?fx=/.test(prompt)
      ? '{"page_read":true,"funds":[{"fund":"Alhamra Cash Management Optimizer","nav":105.2861,"date_text":"07-12-2026","date":"2026-07-12"}]}'
      : '{"page_read":true,"funds":[{"fund":"Alhamra Cash Management Optimizer","nav":105.1965,"date_text":"04-12-2026"}]}';
  };
  const quotes = async () => ({ status: 'blocked', funds: [] });
  const run = await refresh({ userId: 'u1', admin, quotes, generate, mufapIndex: async () => index, now: fri2230 });
  assert.ok(prompts.some((p) => /mcbfunds\.com\/daily-funds-mobile\/\?fx=/.test(p)), 'a fresh copy of the page is asked for');
  assert.deepEqual(admin.saved[0].p_funds.map((r) => [r.nav_date, r.price, r.source, r.slug]), [['2026-12-07', 105.2861, 'amc', 'https://www.mcbfunds.com/daily-funds-mobile/']]);
  assert.equal(run.status, 'ok');
});

test('MCB money-market fund still on Friday\'s NAV at 22:30: the AI fallback reads the official page again', async () => {
  const admin = fakeAdmin({ targets: { psx: [], funds: [cmop] }, tables: { mf_nav_history: [{ fund_id: 'm1', nav_date: '2026-12-04', price: '105.1965' }] } });
  const index = new Map([[cmop.slug, { fund_name: cmop.name, category: cmop.category, amc: MCB, nav: 105.1965, validity_date: '2026-12-04' }]]);
  const generate = async () => '{"page_read":true,"funds":[{"fund":"Alhamra Cash Management Optimizer","nav":105.1965,"date_text":"04-12-2026"}]}';
  const asked = [];
  const research = async (p) => { asked.push(p); return { text: '{"funds":[{"fund":"Alhamra Cash Management Optimizer","nav":105.2861,"date_text":"07-12-2026","source_url":"https://www.mcbfunds.com/daily-funds-mobile/?fx=1"}]}', hosts: ['mcbfunds.com'] }; };
  const run = await refresh({ userId: 'u1', admin, quotes: async () => ({ status: 'blocked', funds: [] }), generate, research, mufapIndex: async () => index, now: fri2230 });
  assert.equal(asked.length, 2);
  assert.deepEqual(admin.saved[0].p_funds.map((r) => [r.nav_date, r.price]).sort(), [['2026-12-04', 105.1965], ['2026-12-07', 105.2861]]);
  assert.equal(run.details.ai.expected.funds[cmop.name], '2026-12-07');
});

test('scope: only funds, or only PSX, is fetched and saved', async () => {
  const sources = [];
  const quotes = async (body) => { sources.push(body.source); return worker()(body); };
  const a1 = fakeAdmin({ targets });
  await refresh({ userId: 'u1', admin: a1, quotes, scope: 'funds' });
  assert.ok(!sources.includes('psx'));
  assert.equal(a1.saved[0].p_psx.length, 0);
  sources.length = 0;
  const a2 = fakeAdmin({ targets });
  const run = await refresh({ userId: 'u1', admin: a2, quotes, scope: 'psx' });
  assert.deepEqual(sources, ['psx']);
  assert.equal(a2.saved[0].p_funds.length, 0);
  assert.deepEqual(run.details.request, { scope: 'psx', live: false });
});

test('live: every held price is read from its official page; only a newer one is saved', async () => {
  const asked = [];
  const research = async (p) => {
    asked.push(p);
    return { text: '{"quotes":[{"symbol":"FFC","price":580.1,"date_text":"04-12-2026","source_url":"https://dps.psx.com.pk/company/FFC"}]}', hosts: ['dps.psx.com.pk'] };
  };
  const quotes = async (body) => (body.source === 'psx' ? { quotes: [{ symbol: 'FFC', status: 'ok', price: 579.46, as_of: '2026-12-04' }] } : { status: 'ok', funds: [] });
  const admin = fakeAdmin({ targets: { psx: ['FFC'], funds: [] } });
  const run = await refresh({ userId: 'u1', admin, quotes, research, live: true, now: () => Date.parse('2026-12-04T07:00:00Z') });
  assert.equal(asked.length, 2, 'current already, but read anyway because it was asked for');
  assert.deepEqual(admin.saved[0].p_psx.map((r) => [r.day, r.close]), [['2026-12-04', 580.1]], "the official page's later price replaces the session's");
  assert.equal(run.details.ai.live, true);
  // Not live: the same day is not taken from the model.
  const a2 = fakeAdmin({ targets: { psx: ['FFC'], funds: [] } });
  const stale = async (body) => (body.source === 'psx' ? { quotes: [{ symbol: 'FFC', status: 'ok', price: 579.46, as_of: '2026-12-03' }] } : { status: 'ok', funds: [] });
  await refresh({ userId: 'u1', admin: a2, quotes: stale, research, now: () => Date.parse('2026-12-04T07:00:00Z') });
  assert.deepEqual(a2.saved[0].p_psx.map((r) => [r.day, r.close]), [['2026-12-03', 579.46], ['2026-12-04', 580.1]], 'behind: the official page fills the day');
});

test('daily allowance: each AI pass takes one unit; used up = no AI call, reported as daily_limit', async () => {
  let calls = 0;
  const research = async () => { calls += 1; return { text: '{}', hosts: [] }; };
  const behind = async () => ({ quotes: [{ symbol: 'FFC', status: 'unavailable' }] });
  const now = () => Date.parse('2026-12-04T17:00:00Z');
  let left = 1;
  const takeAi = async () => (left-- > 0 ? { used: 20, limit: 20 } : null);
  const events = [];
  const ok = await refresh({ userId: 'u1', admin: fakeAdmin({ targets: { psx: ['FFC'], funds: [] } }), quotes: behind, research, now, takeAi, emit: (e) => events.push(e) });
  assert.equal(calls, 2);
  assert.deepEqual(ok.details.ai.usage, { used: 20, limit: 20 });
  assert.deepEqual(events.find((e) => e.type === 'ai_start').usage, { used: 20, limit: 20 });
  const out = await refresh({ userId: 'u1', admin: fakeAdmin({ targets: { psx: ['FFC'], funds: [] } }), quotes: behind, research, now, takeAi });
  assert.equal(calls, 2, 'no call once the allowance is used up');
  assert.equal(out.details.ai.skipped, 'daily_limit');
});

test('phone page: MCB NAV from the table by its NAV column (not offer/redemption), or from the text, day-first dates', async () => {
  const { matchPhonePage, pageDate } = await import('../../supabase/functions/refresh-prices/phonePage.js');
  const funds = [{ name: 'Alhamra Cash Management Optimizer', amc: MCB, category: 'Shariah Compliant Money Market' }, { name: 'MCB Cash Management Optimizer', amc: MCB, category: 'Money Market' }];
  const last = new Map([['alhamracashmanagementoptimizer', { price: 105.1965 }], ['mcbcashmanagementoptimizer', { price: 107.2741 }]]);
  const url = 'https://www.mcbfunds.com/daily-funds-mobile/';
  const tables = [[
    ['Fund Name', 'Validity Date', 'Offer Price', 'Redemption Price', 'NAV'],
    ['Alhamra Cash Management Optimizer', '07-Dec-2026', '105.9000', '105.2861', '105.2861'],
    ['MCB Cash Management Optimizer', '07-12-2026', '107.9', '107.3050', '107.3050'],
  ]];
  const a = matchPhonePage({ url, title: 'Daily Fund Prices', tables, text: '' }, funds, { today: '2026-12-04', last });
  assert.deepEqual(a.rows.map((r) => [r.name, r.validity_date, r.price]), [['Alhamra Cash Management Optimizer', '2026-12-07', 105.2861], ['MCB Cash Management Optimizer', '2026-12-07', 107.305]]);
  // Cards, no table: "NAV" labelled number after the name; one page date.
  const text = 'Daily Prices as on 07-Dec-2026  Alhamra Cash Management Optimizer  Offer 105.9 NAV 105.2861  MCB Cash Management Optimizer NAV: 107.3050';
  const b = matchPhonePage({ url, title: '', tables: [], text }, funds, { today: '2026-12-04', last });
  assert.deepEqual(b.rows.map((r) => [r.validity_date, r.price]), [['2026-12-07', 105.2861], ['2026-12-07', 107.305]]);
  assert.equal(pageDate('NAV as on 04-12-2026'), '2026-12-04');
  // Implausible (beyond 5% for money market), another host, or the bot check page: nothing kept.
  const c = matchPhonePage({ url, tables: [[['Fund', 'NAV', 'Date'], ['Alhamra Cash Management Optimizer', '125.1', '07-Dec-2026']]], text: '' }, funds, { today: '2026-12-04', last });
  assert.equal(c.rows.length, 0);
  assert.equal(matchPhonePage({ url: 'https://evil.example/', tables, text: '' }, funds, { today: '2026-12-04', last }).rows.length, 0);
  assert.equal(matchPhonePage({ url, title: 'Just a moment...', tables: [], text: '' }, funds, { today: '2026-12-04', last }).status, 'unavailable');
});

test('refresh: the phone\'s read of MCB\'s page is saved, and Gemini is not asked for those funds', async () => {
  const admin = fakeAdmin({ targets: { psx: [], funds: [cmop] }, tables: { mf_nav_history: [{ fund_id: 'm1', nav_date: '2026-12-04', price: '105.1965' }] } });
  const index = new Map([[cmop.slug, { fund_name: cmop.name, category: cmop.category, amc: MCB, nav: 105.1965, validity_date: '2026-12-04' }]]);
  let calls = 0;
  const generate = async () => { calls += 1; return '{}'; };
  const page = { url: 'https://www.mcbfunds.com/daily-funds-mobile/', title: 'Daily Fund Prices', text: '', tables: [[['Fund Name', 'NAV', 'Date'], ['Alhamra Cash Management Optimizer', '105.2861', '07-Dec-2026']]] };
  const events = [];
  const run = await refresh({ userId: 'u1', admin, quotes: async () => ({ status: 'blocked', funds: [] }), generate, pages: [page], mufapIndex: async () => index, now: fri2230, emit: (e) => events.push(e) });
  assert.equal(calls, 0, 'the phone read it: no Gemini call');
  assert.deepEqual(admin.saved[0].p_funds.map((r) => [r.nav_date, r.price, r.source]), [['2026-12-07', 105.2861, 'amc']]);
  assert.ok(events.some((e) => e.source === 'amc_phone' && e.matched === 1));
  assert.ok(run.details.amc.managers.some((m) => m.via === 'phone' && m.matched === 1));
});

test('funds = the targets (units held now): each one counts toward the run status', async () => {
  const f = { id: 'h1', name: 'Atlas Islamic Money Market Fund', category: 'Shariah Compliant Money Market', slug: 'atlas-islamic-money-market-fund', amc_name: 'Atlas Asset Management Limited' };
  const admin = fakeAdmin({ targets: { psx: [], funds: [f] } });
  const quotes = async (b) => (b.source === 'amc' ? { status: 'ok', funds: [{ name: f.name, amc: f.amc_name, price: 531.952, validity_date: '2026-12-04', kind: 'nav' }] } : { status: 'blocked', funds: [] });
  const events = [];
  const run = await refresh({ userId: 'u1', admin, quotes, emit: (e) => events.push(e), now: fri2230 });
  assert.deepEqual(admin.saved[0].p_funds.map((r) => [r.fund_id, r.nav_date, r.price]), [['h1', '2026-12-04', 531.952]]);
  assert.deepEqual(events.find((e) => e.type === 'holdings').funds, [f.name]);
  assert.equal(run.status, 'ok');
  assert.equal(run.mufap_requested, 1);
  assert.equal(run.mufap_updated, 1);
});

test('phone page: MCB\'s own layout (Fund Name | Date | NAV)', async () => {
  const { matchPhonePage } = await import('../../supabase/functions/refresh-prices/phonePage.js');
  const funds = [{ name: 'Alhamra Cash Management Optimizer', amc: MCB, category: 'Shariah Compliant Money Market' }];
  const tables = [[['Fund Name', 'Date', 'NAV'], ['Alhamra Cash Management Optimizer', '07-Dec-2026', '105.2861'], ['Alhamra Islamic Cash Fund', '07-Dec-2026', '101.5']]];
  const r = matchPhonePage({ url: 'https://www.mcbfunds.com/daily-funds-mobile/', title: 'Daily Funds', tables, text: '' }, funds, { today: '2026-12-04', last: new Map([['alhamracashmanagementoptimizer', { price: 105.1965 }]]) });
  assert.deepEqual(r.rows.map((x) => [x.validity_date, x.price]), [['2026-12-07', 105.2861]]);
});

// ── UBL: open only inside Pakistan (2026-12-30), so the phone reads its page ──
const uf = { id: 'f1', name: 'Al Ameen Islamic Cash Fund', category: 'Shariah Compliant Money Market', slug: 'al-ameen-islamic-cash-fund', amc_name: UBL };
const uUrl = 'https://www.ublfunds.com.pk/resources-tools/fund-performance-tools/latest-fund-prices/';
const uHead = [['Islamic Mutual Fund Schemes', 'Applicable on', 'Offer Price', 'Redemption Price', 'Total Expense ratio'], ['Management Fee', 'Front-end load']];
const uPage = (date, price) => ({ url: uUrl, title: 'Latest Fund Prices', text: 'UBL Pakistan Enterprise ETF (31-12-2026 - 00:49:35) | UBLPETF: 28.08 INAV',
  tables: [[...uHead, ['Al-Ameen Islamic Cash Plan - I', '30-Dec-2026', '90', '90', '0.5%'], ['Al-Ameen Islamic Cash Fund', date, '110.5000', price, '1.12%']]] });
const uNow = () => Date.parse('2026-12-29T19:46:00Z'); // 00:46 on 30 Dec in Pakistan
const uIndex = async () => new Map([[uf.slug, { fund_name: uf.name, category: uf.category, amc: UBL, nav: 100.1, validity_date: '2026-12-28' }]]);
const uDown = async (b) => (b.source === 'amc' ? { status: 'unavailable', funds: [], managers: [{ amc: UBL, id: 'ubl', status: 'unavailable', http: 522 }] } : { status: 'blocked', funds: [] });

test("phone page: UBL's redemption price with the date in the fund's own row, never the offer price or the ticker's date", async () => {
  const { matchPhonePage, pageFor } = await import('../../supabase/functions/refresh-prices/phonePage.js');
  const funds = [{ name: uf.name, amc: UBL, category: uf.category }];
  const o = { today: '2026-12-30', last: new Map([['alameenislamiccashfund', { price: 100.1 }]]) };
  assert.deepEqual(matchPhonePage(uPage('30-Dec-2026', '100.2000'), funds, o).rows.map((r) => [r.validity_date, r.price, r.kind]), [['2026-12-30', 100.2, 'repurchase']]);
  assert.equal(matchPhonePage(uPage('', '100.2000'), funds, o).rows.length, 0, 'no date in the row: nothing kept');
  assert.equal(matchPhonePage(uPage('30-Dec-2026', '120'), funds, o).rows.length, 0, 'implausible');
  assert.equal(pageFor([{ url: 'https://www.mcbfunds.com/x' }, { url: uUrl }], UBL).url, uUrl);
  assert.equal(pageFor([{ url: 'https://ublfunds.com.pk.evil.example/' }], UBL), null);
});

test("refresh: UBL's site refuses the server, the phone's copy gives the new price and the server does not ask again", async () => {
  const admin = fakeAdmin({ targets: { psx: [], funds: [uf] } });
  let asked = 0;
  const run = await refresh({ userId: 'u1', admin, quotes: async (b) => { if (b.source === 'amc') asked += 1; return uDown(b); }, pages: [uPage('30-Dec-2026', '100.2000')], mufapIndex: uIndex, now: uNow });
  assert.equal(asked, 0);
  assert.deepEqual(admin.saved[0].p_funds.map((r) => [r.nav_date, r.price, r.source, r.kind]), [['2026-12-30', 100.2, 'amc', 'repurchase']]);
  assert.equal(run.details.funds[0].unreached, undefined);
});

test('refresh: an old price from a site that did not answer is not called an update', async () => {
  const { refreshSummary } = await import('../../src/lib/market/refreshSummary.js');
  const run = await refresh({ userId: 'u1', admin: fakeAdmin({ targets: { psx: [], funds: [uf] } }), quotes: uDown, mufapIndex: uIndex, now: uNow });
  const s = refreshSummary(run);
  assert.equal(s.updated.length, 0);
  assert.equal(s.notUpdated[0].reason, 'UBL’s website did not respond. Last price: 28 Dec 2026.');
});

test('refresh: a newer price already on file is what the report shows', async () => {
  const admin = fakeAdmin({ targets: { psx: [], funds: [uf] }, tables: { mf_nav_history: [{ fund_id: 'f1', nav_date: '2026-12-30', price: '100.2', price_kind: 'repurchase', source: 'amc', source_ref: uUrl }] } });
  const run = await refresh({ userId: 'u1', admin, quotes: uDown, mufapIndex: uIndex, now: uNow });
  assert.deepEqual([run.details.funds[0].nav_date, run.details.funds[0].price, run.details.funds[0].unreached], ['2026-12-30', 100.2, undefined]);
});

// 2026-12-30: UBL's page prints Offer and Redemption and no NAV; asked for "the NAV", the model gave the offer price.
test('fund price = the redemption price; the offer price is never taken', async () => {
  const { priceOf, plausibleNav, fundPrompt, MANAGER_SITES } = await import('../../supabase/functions/refresh-prices/aiFallback.js');
  assert.deepEqual(priceOf({ offer: 110.4, redemption: 106.7, nav: null }), { price: 106.7, kind: 'repurchase', nav: 106.7 });
  assert.deepEqual(priceOf({ offer: '1,104.0', redemption: '1,067.0' }).price, 1067);
  assert.equal(priceOf({ offer: 110.4, redemption: 106.7, nav: 110.4 }).price, 106.7);
  assert.equal(priceOf({ offer: 106.7, redemption: 110.4 }), null, 'columns swapped');
  assert.equal(priceOf({ offer: 110.4, nav: 110.4 }), null, 'an offer price labelled NAV');
  assert.equal(priceOf({ nav: 110.4 }, { needRedemption: true }), null, 'a page without a NAV column');
  assert.deepEqual(priceOf({ nav: 50 }), { price: 50, kind: 'nav', nav: 50 }, 'a page with only a NAV');
  assert.equal(plausibleNav(103.5, '2026-12-31', { price: 100, date: '2026-12-30' }, 'Money Market'), false, 'cash funds do not jump 3.5%');
  assert.equal(plausibleNav(100.12, '2026-12-31', { price: 100, date: '2026-12-28' }, 'Money Market'), true, 'three days of income');
  assert.equal(plausibleNav(96, '2026-07-01', { price: 100, date: '2026-06-30' }, 'Money Market'), true, 'a payout');
  assert.match(fundPrompt(UBL, ['A'], MANAGER_SITES[UBL]), /"redemption" = the Redemption/);
});

const uAsk = (row) => async () => ({ text: JSON.stringify({ funds: [{ fund: uf.name, date_text: '31-Dec-2026', source_url: uUrl, ...row }] }), hosts: ['ublfunds.com.pk'] });
const uNight = () => Date.parse('2026-12-30T18:40:00Z');   // 23:40 PKT, the nightly run
test('nightly run: UBL read by AI saves the redemption price; an offer price alone saves nothing', async () => {
  const tables = { mf_nav_history: [{ fund_id: 'f1', nav_date: '2026-12-30', price: '100', price_kind: 'repurchase', source: 'amc' }] };
  const go = async (row) => {
    const admin = fakeAdmin({ targets: { psx: [], funds: [uf] }, tables });
    const run = await refresh({ admin, quotes: uDown, research: uAsk(row), mufapIndex: uIndex, now: uNight });
    return { rows: admin.saved[0].p_funds.filter((r) => r.nav_date === '2026-12-31').map((r) => [r.price, r.kind]), run };
  };
  const good = await go({ offer: 103.5, redemption: 100.03, nav: null });
  assert.deepEqual(good.rows, [[100.03, 'repurchase']]);
  assert.equal(good.run.details.funds[0].kind, 'repurchase');
  assert.deepEqual((await go({ nav: 103.5 })).rows, [], 'the bug of 30 Dec');
  assert.deepEqual((await go({ offer: null, redemption: 103.5, nav: null })).rows, [], 'the offer price in the wrong field: too big a jump');
});

test('last gate: a price that cannot follow the stored one is not saved, from any source, and is reported', async () => {
  const { refreshSummary } = await import('../../src/lib/market/refreshSummary.js');
  const tables = { mf_nav_history: [{ fund_id: 'f1', nav_date: '2026-12-29', price: '100', price_kind: 'repurchase', source: 'amc' }] };
  const admin = fakeAdmin({ targets: { psx: [], funds: [uf] }, tables });
  const quotes = async (b) => (b.source === 'amc' ? { status: 'ok', managers: [{ amc: UBL, id: 'ubl', status: 'ok' }], funds: [{ name: uf.name, amc: UBL, price: 103.5, validity_date: '2026-12-30', kind: 'repurchase' }] } : { status: 'blocked', funds: [] });
  const run = await refresh({ userId: 'u1', admin, quotes, mufapIndex: async () => new Map(), now: uNow });
  assert.deepEqual(admin.saved[0].p_funds, []);
  assert.equal(run.details.funds[0].price, 100, 'the stored price stays');
  assert.match(refreshSummary(run).notUpdated[0].reason, /could not be confirmed/);
});

test('same day: a redemption price beats a NAV, whichever source has it', () => {
  const nav = { nav_date: '2026-12-31', price: 103.5, kind: 'nav', source: 'mufap' };
  assert.equal(pickNewest(nav, { validity_date: '2026-12-31', price: 100.03, kind: 'repurchase' }).price, 100.03);
});

test('a phone read that failed is recorded with its reason', async () => {
  const admin = fakeAdmin({ targets: { psx: [], funds: [uf] } });
  const run = await refresh({ userId: 'u1', admin, quotes: uDown, pages: [{ url: uUrl, error: 'SSL error' }], mufapIndex: uIndex, now: uNow });
  assert.equal(run.details.amc.managers.find((m) => m.via === 'phone').error, 'SSL error');
  assert.equal(run.details.funds[0].unreached, true);
});
