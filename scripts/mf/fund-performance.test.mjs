/**
 * A fund's own performance from its NAVs (src/lib/mf/fundPerformance.js). Every expected figure is worked by hand
 * beside it. Made-up NAVs only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basisOfCategory, fundPerformance, navReturns, navSeries } from '../../src/lib/mf/fundPerformance.js';

const P = (date, price, source = 'mufap', fund = 'F') => ({ fund_id: fund, date, price: String(price), source });

test('basis: money market / income / fixed / debt funds are annualized, the rest absolute', () => {
  for (const c of ['Money Market', 'Shariah Compliant Money Market', 'Income', 'Shariah Compliant Income', 'Fixed Rate / Return', 'VPS-Debt', 'Aggressive Fixed Income']) assert.equal(basisOfCategory(c), 'annualized', c);
  for (const c of ['Equity', 'Shariah Compliant Equity', 'Asset Allocation', 'Balanced', 'Fund of Funds', 'Index Tracker', null]) assert.equal(basisOfCategory(c), 'absolute', String(c));
});

test('one NAV per date (MUFAP over statement over others), oldest first, other funds ignored', () => {
  const s = navSeries([P('2026-11-02', 101, 'amc'), P('2026-11-01', 100, 'statement'), P('2026-11-01', 100.5, 'mufap'), P('2026-11-01', 1, 'mufap', 'G'), P('2026-11-03', 0)], 'F');
  assert.deepEqual(s.map((o) => [o.date, Number(o.price)]), [['2026-11-01', 100.5], ['2026-11-02', 101]]);
});

test('money-market fund: day, MTD and YTD, simple annualization over calendar days (MUFAP)', () => {
  const prices = [P('2026-06-30', 100), P('2026-10-31', 103.4), P('2026-11-26', 104), P('2026-11-27', 104.0284)];
  const r = navReturns(navSeries(prices, 'F'), { basis: 'annualized' });
  // Day: 104.0284 / 104 − 1 = 0.0273077% → × 365 / 1 = 9.9673%.
  assert.deepEqual([r.day.from, r.day.to, r.day.days, r.day.absolute, r.day.annualized], ['2026-11-26', '2026-11-27', 1, 0.0273, 9.9673]);
  // MTD from 31 Oct: 104.0284 / 103.4 − 1 = 0.60773…% over 27 days → × 365 / 27 = 8.2157% (from the exact ratio).
  assert.deepEqual([r.mtd.from, r.mtd.days, r.mtd.absolute, r.mtd.annualized], ['2026-10-31', 27, 0.6077, 8.2157]);
  // YTD from 30 Jun: 4.0284% over 150 days → × 365 / 150 = 9.8024%.
  assert.deepEqual([r.ytd.from, r.ytd.days, r.ytd.absolute, r.ytd.annualized], ['2026-06-30', 150, 4.0284, 9.8024]);
});

test('a missing month-end NAV falls back to the last one within a week; older than that, no figure', () => {
  const s = navSeries([P('2026-10-29', 100), P('2026-11-10', 101)], 'F');
  assert.equal(navReturns(s, { basis: 'annualized' }).mtd.from, '2026-10-29');           // 2 days before 31 Oct
  const old = navSeries([P('2026-10-20', 100), P('2026-11-10', 101)], 'F');
  assert.equal(navReturns(old, { basis: 'annualized' }).mtd, null);                       // 11 days: not a month-end price
  assert.equal(navReturns(old, { basis: 'annualized' }).ytd, null);                       // no 30 June price at all
});

test('equity fund: absolute only (a day of an equity fund is not annualized)', () => {
  const r = navReturns(navSeries([P('2026-11-26', 200), P('2026-11-27', 198)], 'F'), { basis: 'absolute' });
  assert.deepEqual([r.day.absolute, r.day.annualized], [-1, null]);
});

test('a distribution inside the window is detected; MUFAP (payout-adjusted) leads instead of a false loss', () => {
  // NAV 110 → 101 on 22 Jun (the year-end payout), then accrues.
  const prices = [P('2026-06-19', 110), P('2026-06-22', 101), P('2026-07-15', 101.6)];
  const quote = { return_basis: 'annualized', returns: { d1: 10.1, mtd: 9.9, ytd: 9.8 }, returns_as_of: '2026-07-15' };
  const perf = fundPerformance({ prices, fundId: 'F', quote });
  const day = perf.rows.find((x) => x.key === 'day');
  // Day window 22 Jun → 15 Jul is more than a week: no figure of ours, MUFAP's leads.
  assert.equal(day.ours, null);
  assert.deepEqual([day.value, day.source], [10.1, 'mufap']);
  const s = navSeries([P('2026-06-19', 110), P('2026-06-22', 101), P('2026-06-23', 101.03)], 'F');
  const r = navReturns(s, { basis: 'annualized', asOf: '2026-06-23' });
  assert.equal(r.day.distribution, false);                                                   // 22 → 23 Jun is ordinary
  const across = fundPerformance({ prices: [P('2026-05-31', 109), P('2026-06-19', 110), P('2026-06-22', 101), P('2026-06-23', 101.03)], fundId: 'F', category: 'Money Market' });
  const mtd = across.rows.find((x) => x.key === 'mtd');
  assert.equal(mtd.ours.distribution, true);                                                 // 31 May → 23 Jun holds the payout
  assert.deepEqual([mtd.value, mtd.source], [null, null]);                                   // and no MUFAP figure to use
});

test('MUFAP is compared only on the same start NAV; ours leads when it is clean', () => {
  // MUFAP as of Mon 30 Nov: its day starts Sun 29 Nov. We hold Fri 27 and Sun 29 here, so the day is comparable.
  const prices = [P('2026-11-27', 100), P('2026-11-29', 100.06), P('2026-11-30', 100.0874)];
  const quote = { return_basis: 'annualized', returns: { d1: 9.98, mtd: null, ytd: 10 }, returns_as_of: '2026-11-30' };
  const perf = fundPerformance({ prices, fundId: 'F', quote });
  const day = perf.rows.find((x) => x.key === 'day');
  // 100.0874 / 100.06 − 1 = 0.0273836% × 365 = 9.9950% vs MUFAP 9.98 → within 0.10 pp.
  assert.deepEqual([day.value, day.source, day.agree], [9.995, 'ours', true]);
  // Without Sunday's NAV our day runs Fri → Mon: a different window, so no verdict either way.
  const noSunday = fundPerformance({ prices: [P('2026-11-27', 100), P('2026-11-30', 100.0874)], fundId: 'F', quote });
  assert.equal(noSunday.rows.find((x) => x.key === 'day').agree, null);
  // MTD: no NAV of ours near 31 Oct and MUFAP has none either → nothing to show.
  assert.deepEqual([perf.rows[1].value, perf.rows[1].source], [null, null]);
  // YTD: ours missing → MUFAP's figure leads.
  assert.deepEqual([perf.rows[2].value, perf.rows[2].source], [10, 'mufap']);
});

test('nothing at all: null', () => {
  assert.equal(fundPerformance({ prices: [], fundId: 'F' }), null);
});

test('a NAV published a day ahead does not move "today" into tomorrow (or MTD into next month)', () => {
  // 30 Nov evening: the AMC has already published 1 Dec's NAV.
  const prices = [P('2026-10-31', 103), P('2026-11-27', 104), P('2026-11-30', 104.0852), P('2026-12-01', 104.1136)];
  const perf = fundPerformance({ prices, fundId: 'F', category: 'Money Market', today: '2026-11-30' });
  const [day, mtd] = perf.rows;
  assert.deepEqual([day.ours.from, day.ours.to, day.ours.days], ['2026-11-27', '2026-11-30', 3]);
  assert.deepEqual([mtd.ours.from, mtd.ours.to], ['2026-10-31', '2026-11-30']);   // still November
});

test('MUFAP disagreeing on the very same dates leads (an equity payout looks like an ordinary fall)', () => {
  // YTD from 30 Jun: our price-only return is −4% after a payout; MUFAP (payout-adjusted) says +3.1% for the same window.
  const prices = [P('2026-06-30', 250), P('2026-11-26', 240)];
  const quote = { return_basis: 'absolute', returns: { d1: null, mtd: null, ytd: 3.1 }, returns_as_of: '2026-11-26' };
  const ytd = fundPerformance({ prices, fundId: 'F', quote, today: '2026-11-30' }).rows[2];
  assert.deepEqual([ytd.ours.absolute, ytd.agree, ytd.value, ytd.source], [-4, false, 3.1, 'mufap']);
});

// ── QA review cases (2026-11-30) ──────────────────────────────────────────────────────────────────────────────────

test("MUFAP's figure stands in only for the period our latest price is in", () => {
  // 2 Jul: ours as of 2 Jul has no 30 Jun NAV; MUFAP is still as of 30 Jun (last year's YTD, June's MTD).
  const prices = [P('2026-06-20', 100), P('2026-07-01', 100.03), P('2026-07-02', 100.06)];
  const quote = { return_basis: 'annualized', returns: { d1: 10.9, mtd: 10.2, ytd: 18.5 }, returns_as_of: '2026-06-30' };
  const [day, mtd, ytd] = fundPerformance({ prices, fundId: 'F', category: 'Money Market', quote, today: '2026-07-02' }).rows;
  assert.equal(day.source, 'ours');
  assert.deepEqual([mtd.value, ytd.value], [null, null]);                // June's and FY26's figures are not July's
});

test('MUFAP returns dated after today are ignored', () => {
  const prices = [P('2026-11-27', 100), P('2026-11-30', 100.08)];
  const quote = { return_basis: 'annualized', returns: { d1: 9.9, mtd: 9.95, ytd: 10 }, returns_as_of: '2026-12-01' };
  const perf = fundPerformance({ prices, fundId: 'F', category: 'Money Market', quote, today: '2026-11-30' });
  assert.equal(perf.mufap, null);
  assert.deepEqual(perf.rows.map((r) => r.source), ['ours', null, null]);
});

test('a disagreement on an older MUFAP date does not replace our newer window', () => {
  // Equity: MUFAP as of 31 Oct says MTD +3.0 (ours for October −2%). Our November MTD (31 Oct → 2 Nov) stands.
  const prices = [P('2026-09-30', 100), P('2026-10-30', 99), P('2026-10-31', 98), P('2026-11-02', 101)];
  const quote = { return_basis: 'absolute', returns: { d1: null, mtd: 3.0, ytd: null }, returns_as_of: '2026-10-31' };
  const mtd = fundPerformance({ prices, fundId: 'F', quote, today: '2026-11-02' }).rows[1];
  assert.deepEqual([mtd.agree, mtd.source, mtd.ours.from, mtd.value], [false, 'ours', '2026-10-31', 3.0612]);
});

test('a latest price more than a week old is not "today"', () => {
  const prices = [P('2026-03-04', 100), P('2026-03-05', 100.03)];
  const perf = fundPerformance({ prices, fundId: 'F', category: 'Money Market', today: '2026-11-30' });
  assert.deepEqual([perf.stale, perf.latest, perf.rows.every((r) => r.value === null), perf.rows[0].note], [true, '2026-03-05', true, 'stale']);
});

test('a fixed-NAV fund shows no price-only 0%: MUFAP leads, or nothing', () => {
  const prices = [P('2026-06-30', 50), P('2026-11-27', 50), P('2026-11-30', 50)];
  const quote = { return_basis: 'annualized', returns: { d1: 10.1, mtd: 10.0, ytd: 10.3 }, returns_as_of: '2026-11-29' };
  const perf = fundPerformance({ prices, fundId: 'F', category: 'Money Market', quote, today: '2026-11-30' });
  assert.equal(perf.fixed, true);
  assert.deepEqual(perf.rows.map((r) => [r.value, r.note]), [[null, 'fixed'], [10.0, 'fixed'], [10.3, 'fixed']]);
});

test('prices more than a week apart inside a window: MUFAP leads when it covers the period, else ours with a note', () => {
  const prices = [P('2026-06-30', 110), P('2026-11-29', 111), P('2026-11-30', 111.03)];
  // Ours 30 Jun → 30 Nov: 0.9364% over 153 days = 2.2338% p.a. MUFAP as of 29 Nov is another window: no verdict on ours.
  const quote = { return_basis: 'annualized', returns: { d1: 9.9, mtd: null, ytd: 10.4 }, returns_as_of: '2026-11-29' };
  const ytd = fundPerformance({ prices, fundId: 'F', category: 'Money Market', quote, today: '2026-11-30' }).rows[2];
  assert.deepEqual([ytd.ours.sparse, ytd.source, ytd.value, ytd.note], [true, 'mufap', 10.4, 'sparse']);
  // MUFAP on exactly our window: agreeing covers the gap (ours stands), disagreeing replaces it.
  const on = (v) => fundPerformance({ prices, fundId: 'F', category: 'Money Market', today: '2026-11-30',
    quote: { return_basis: 'annualized', returns: { d1: null, mtd: null, ytd: v }, returns_as_of: '2026-11-30' } }).rows[2];
  assert.deepEqual([on(2.25).source, on(2.25).value, on(2.25).note], ['ours', 2.2338, null]);
  assert.deepEqual([on(10.4).source, on(10.4).note], ['mufap', 'differs']);
  const alone = fundPerformance({ prices, fundId: 'F', category: 'Money Market', today: '2026-11-30' }).rows[2];
  assert.deepEqual([alone.source, alone.note], ['ours', 'sparse-ours']);
});

test('a load fund: statement NAV and repurchase price are not mixed', () => {
  const K = (date, price, kind, source) => ({ fund_id: 'F', date, price: String(price), kind, source });
  const prices = [K('2026-06-30', 100, 'nav', 'statement'), K('2026-11-27', 99.9, 'nav', 'statement'), K('2026-11-27', 98.4, 'repurchase', 'mufap'),
    K('2026-11-29', 98.5, 'repurchase', 'mufap'), K('2026-11-30', 98.6, 'repurchase', 'mufap')];
  const s = navSeries(prices, 'F');
  assert.deepEqual(s.map((o) => o.date), ['2026-11-27', '2026-11-29', '2026-11-30']);   // repurchase only: no YTD start
  // A no-load fund (both kinds equal on a shared date) keeps its statement NAVs.
  const noLoad = navSeries([K('2026-06-30', 100, 'nav', 'statement'), K('2026-11-27', 99.9, 'nav', 'statement'), K('2026-11-27', 99.9, 'repurchase', 'mufap')], 'F');
  assert.equal(noLoad.length, 2);
});

test('4-dp NAV rounding is allowed for when comparing with MUFAP', () => {
  // A true 10% p.a. day on a ~10.49 NAV: rounded NAVs give 9.75 (rounding alone can move it ~0.35 pp).
  const prices = [P('2026-11-29', 10.4862), P('2026-11-30', 10.489)];
  const quote = { return_basis: 'annualized', returns: { d1: 10.0, mtd: null, ytd: null }, returns_as_of: '2026-11-30' };
  const day = fundPerformance({ prices, fundId: 'F', category: 'Money Market', quote, today: '2026-11-30' }).rows[0];
  assert.deepEqual([day.agree, day.source], [true, 'ours']);
});
