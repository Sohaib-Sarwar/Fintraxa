/**
 * A fund's own performance by MUFAP's return guidelines (src/lib/mf/fundPerformance.js). Every expected figure is
 * worked by hand beside it: absolute = end ÷ start − 1; annualized = absolute × 365 ÷ days. Made-up NAVs only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basisOfCategory, fundPerformance, navSeries, periodStart } from '../../src/lib/mf/fundPerformance.js';

const P = (date, price, source = 'amc', fund = 'F') => ({ fund_id: fund, date, price: String(price), source });
const MM = 'Money Market';
const row = (perf, key) => perf.rows.find((r) => r.key === key);

test('basis: money market / income / fixed / debt funds are annualized, the rest absolute', () => {
  for (const c of ['Money Market', 'Shariah Compliant Money Market', 'Income', 'Shariah Compliant Income', 'Fixed Rate / Return', 'VPS-Debt', 'Aggressive Fixed Income']) assert.equal(basisOfCategory(c), 'annualized', c);
  for (const c of ['Equity', 'Shariah Compliant Equity', 'Asset Allocation', 'Balanced', 'Fund of Funds', 'Index Tracker', null]) assert.equal(basisOfCategory(c), 'absolute', String(c));
});

test("MUFAP's starting dates: the day before, the previous month's last day, 30 June", () => {
  assert.deepEqual(['day', 'mtd', 'ytd'].map((k) => periodStart(k, '2026-11-27')), ['2026-11-26', '2026-10-31', '2026-06-30']);
  assert.deepEqual(['day', 'mtd', 'ytd'].map((k) => periodStart(k, '2026-03-01')), ['2026-02-28', '2026-02-28', '2025-06-30']);
  assert.equal(periodStart('mtd', '2028-03-15'), '2028-02-29');                       // leap year
});

test('one NAV per date (MUFAP over statement over others), oldest first, other funds ignored', () => {
  const s = navSeries([P('2026-11-02', 101), P('2026-11-01', 100, 'statement'), P('2026-11-01', 100.5, 'mufap'), P('2026-11-01', 1, 'mufap', 'G'), P('2026-11-03', 0)], 'F');
  assert.deepEqual(s.map((o) => [o.date, Number(o.price)]), [['2026-11-01', 100.5], ['2026-11-02', 101]]);
});

// Thu 26 → Fri 27 one day; Fri 27 → Mon 30 is three days of weekend income, booked unevenly — not a 1-day return.
const WEEK = [P('2026-06-30', 96), P('2026-10-31', 99.2), P('2026-11-26', 100), P('2026-11-27', 100.0284), P('2026-11-30', 100.1124), P('2026-12-01', 100.1394)];

test('money market, our own figures: 1 day only between consecutive calendar days (never Friday → Monday)', () => {
  const perf = fundPerformance({ prices: WEEK, fundId: 'F', category: MM, today: '2026-11-30' });
  const day = row(perf, 'day');
  // Monday's NAV has no Sunday NAV before it: the latest one-day pair is Thu → Fri: 0.0284% × 365 = 10.3660%.
  assert.deepEqual([day.from, day.to, day.days, day.value, day.source], ['2026-11-26', '2026-11-27', 1, 10.366, 'ours']);
  assert.deepEqual(day.nav, { from: 100, to: 100.0284, absolute: 0.0284 });
  // MTD to Mon 30 Nov from 31 Oct: 100.1124 / 99.2 − 1 = 0.9198% over 30 days; YTD from 30 Jun over 153 days.
  assert.deepEqual([row(perf, 'mtd').from, row(perf, 'mtd').days], ['2026-10-31', 30]);
  assert.deepEqual([row(perf, 'ytd').from, row(perf, 'ytd').days], ['2026-06-30', 153]);
  // Tuesday: Mon → Tue is one day: 0.0270% × 365 = 9.8439%.
  const tue = row(fundPerformance({ prices: WEEK, fundId: 'F', category: MM, today: '2026-12-01' }), 'day');
  assert.deepEqual([tue.from, tue.to, tue.value], ['2026-11-30', '2026-12-01', 9.8439]);
});

test('MTD and YTD by hand: 31 Oct → 27 Nov over 27 days, 30 Jun → 27 Nov over 150 days', () => {
  const perf = fundPerformance({ prices: WEEK, fundId: 'F', category: MM, today: '2026-11-27' });
  // 100.0284 / 99.2 − 1 = 0.8351% × 365 / 27 = 11.2891%;  100.0284 / 96 − 1 = 4.1963% × 365 / 150 = 10.2109%.
  assert.deepEqual([row(perf, 'mtd').value, row(perf, 'mtd').nav.absolute], [11.2891, 0.8351]);
  assert.deepEqual([row(perf, 'ytd').value, row(perf, 'ytd').nav.absolute], [10.2109, 4.1963]);
});

test('equity: absolute, and its 1 day may span a weekend (a share price does not move while the market is shut)', () => {
  const perf = fundPerformance({ prices: [P('2026-11-27', 255.27), P('2026-11-30', 256)], fundId: 'F', category: 'Equity', today: '2026-11-30' });
  // 256 / 255.27 − 1 = 0.2860%, not annualized.
  assert.deepEqual([row(perf, 'day').from, row(perf, 'day').value, perf.basis], ['2026-11-27', 0.286, 'absolute']);
});

test("MUFAP's published figure leads for the period it covers; ours only for a later day / month / year", () => {
  const quote = { return_basis: 'annualized', returns: { d1: 10.37, mtd: 9.84, ytd: 9.88 }, returns_as_of: '2026-11-27' };
  const mon = fundPerformance({ prices: WEEK, fundId: 'F', category: MM, quote, today: '2026-11-30' });
  // Same day (27 Nov), same month, same year: MUFAP's, with its own dates.
  assert.deepEqual(mon.rows.map((r) => [r.value, r.source, r.from, r.to]), [
    [10.37, 'mufap', '2026-11-26', '2026-11-27'], [9.84, 'mufap', '2026-10-31', '2026-11-27'], [9.88, 'mufap', '2026-06-30', '2026-11-27']]);
  // Our 26 → 27 Nov is 10.3660 vs MUFAP 10.37: checked, matches; and the NAVs are shown.
  assert.deepEqual([row(mon, 'day').agree, row(mon, 'day').nav.to], [true, 100.0284]);
  // Tue 1 Dec: our Mon → Tue is a later day, and December a later month; the fiscal year is MUFAP's.
  const tue = fundPerformance({ prices: WEEK, fundId: 'F', category: MM, quote, today: '2026-12-01' });
  assert.deepEqual(tue.rows.map((r) => r.source), ['ours', 'ours', 'mufap']);
  assert.deepEqual([row(tue, 'mtd').from, row(tue, 'mtd').days, row(tue, 'mtd').value], ['2026-11-30', 1, 9.8439]);
});

test('MUFAP returns dated after today, or more than a week old, are not used', () => {
  const ahead = { return_basis: 'annualized', returns: { d1: 9.9, mtd: 9.95, ytd: 10 }, returns_as_of: '2026-12-01' };
  assert.equal(fundPerformance({ prices: WEEK, fundId: 'F', category: MM, quote: ahead, today: '2026-11-30' }).mufap, null);
  const old = { ...ahead, returns_as_of: '2026-11-20' };
  assert.equal(fundPerformance({ prices: WEEK, fundId: 'F', category: MM, quote: old, today: '2026-11-30' }).mufap, null);
});

test('a NAV published a day ahead does not move today into tomorrow (or MTD into next month)', () => {
  const perf = fundPerformance({ prices: WEEK, fundId: 'F', category: MM, today: '2026-11-30' });
  assert.equal(perf.latest, '2026-11-30');
  assert.equal(row(perf, 'mtd').to, '2026-11-30');
});

test('a start NAV missing on the day: money market → no figure (Friday before a month-end weekend is not 31 Oct); equity → the last within a week', () => {
  // Fri 30 Oct → Mon 2 Nov would be "MTD" holding October's weekend income: not shown.
  const mm = fundPerformance({ prices: [P('2026-10-30', 100), P('2026-11-02', 100.1)], fundId: 'F', category: MM, today: '2026-11-02' });
  assert.deepEqual([row(mm, 'mtd').value, row(mm, 'mtd').source], [null, null]);
  const eq = fundPerformance({ prices: [P('2026-10-29', 100), P('2026-11-09', 100.3), P('2026-11-10', 100.33)], fundId: 'F', category: 'Equity', today: '2026-11-10' });
  assert.equal(row(eq, 'mtd').from, '2026-10-29');
  const far = fundPerformance({ prices: [P('2026-10-20', 100), P('2026-11-09', 100.3), P('2026-11-10', 100.33)], fundId: 'F', category: 'Equity', today: '2026-11-10' });
  assert.deepEqual([row(far, 'mtd').value, row(far, 'ytd').value], [null, null]);
});

test("equity 1 day spans a weekend only — not missing weekdays", () => {
  const perf = fundPerformance({ prices: [P('2026-11-23', 250), P('2026-11-26', 260)], fundId: 'F', category: 'Equity', today: '2026-11-26' });
  assert.equal(row(perf, 'day').value, null);                                  // Mon → Thu is not a day
});

test("last month's / last year's MUFAP figure is never shown as this period's", () => {
  // 3 Jul: our NAVs hold a payout on 1 Jul (no price-only figure); MUFAP still as of 30 Jun.
  const prices = [P('2027-06-29', 110), P('2027-06-30', 110.03), P('2027-07-01', 101), P('2027-07-02', 101.03), P('2027-07-03', 101.06)];
  const quote = { return_basis: 'annualized', returns: { d1: 10.9, mtd: 10.4, ytd: 11 }, returns_as_of: '2027-06-30' };
  const perf = fundPerformance({ prices, fundId: 'F', category: MM, quote, today: '2027-07-03' });
  assert.deepEqual([row(perf, 'mtd').value, row(perf, 'ytd').value], [null, null]);
  assert.equal(row(perf, 'day').source, 'ours');                               // 2 → 3 Jul is a later day
});

test("beside MUFAP's figure, the app's NAVs are shown only when they tell the same story", () => {
  // Payout inside 30 Jun → 27 Nov: MUFAP's payout-adjusted YTD, but no price-only "actual return" next to it.
  const prices = [P('2026-06-30', 100), P('2026-09-14', 102), P('2026-09-15', 100.5), P('2026-11-26', 101.6), P('2026-11-27', 101.63)];
  const quote = { return_basis: 'annualized', returns: { d1: 10.8, mtd: null, ytd: 10.8 }, returns_as_of: '2026-11-27' };
  const ytd = row(fundPerformance({ prices, fundId: 'F', category: MM, quote, today: '2026-11-27' }), 'ytd');
  assert.deepEqual([ytd.value, ytd.source, ytd.nav], [10.8, 'mufap', null]);
});

test('a latest price more than a week old: nothing shown', () => {
  const perf = fundPerformance({ prices: [P('2026-03-04', 100), P('2026-03-05', 100.03)], fundId: 'F', category: MM, today: '2026-11-30' });
  assert.deepEqual([perf.stale, perf.rows.every((r) => r.value === null), row(perf, 'day').note], [true, true, 'stale']);
});

test('a payout inside the window (> 0.30% one-day fall): no price-only figure; MUFAP leads when it has one', () => {
  const prices = [P('2026-05-31', 109), P('2026-06-19', 110), P('2026-06-22', 101), P('2026-06-23', 101.03)];
  const mtd = row(fundPerformance({ prices, fundId: 'F', category: MM, today: '2026-06-23' }), 'mtd');
  assert.deepEqual([mtd.value, mtd.note], [null, 'payout']);
  const quote = { return_basis: 'annualized', returns: { d1: 10.8, mtd: 10.1, ytd: 10.2 }, returns_as_of: '2026-06-23' };
  assert.deepEqual([row(fundPerformance({ prices, fundId: 'F', category: MM, quote, today: '2026-06-23' }), 'mtd').value], [10.1]);
});

test('a fixed-NAV money-market fund shows no price-only 0% (two equal NAVs already say so)', () => {
  assert.equal(fundPerformance({ prices: [P('2026-11-26', 50), P('2026-11-27', 50)], fundId: 'F', category: MM, today: '2026-11-27' }).fixed, true);
  const prices = [P('2026-06-30', 50), P('2026-11-26', 50), P('2026-11-27', 50)];
  const perf = fundPerformance({ prices, fundId: 'F', category: MM, today: '2026-11-27' });
  assert.deepEqual(perf.rows.map((r) => [r.value, r.note]), [[null, 'fixed'], [null, 'fixed'], [null, 'fixed']]);
});

test('a load fund: statement NAV and repurchase price are not mixed', () => {
  const K = (date, price, kind, source) => ({ fund_id: 'F', date, price: String(price), kind, source });
  const s = navSeries([K('2026-06-30', 100, 'nav', 'statement'), K('2026-11-27', 99.9, 'nav', 'statement'), K('2026-11-27', 98.4, 'repurchase', 'mufap'),
    K('2026-11-30', 98.6, 'repurchase', 'mufap')], 'F');
  assert.deepEqual(s.map((o) => o.date), ['2026-11-27', '2026-11-30']);
  const noLoad = navSeries([K('2026-06-30', 100, 'nav', 'statement'), K('2026-11-27', 99.9, 'nav', 'statement'), K('2026-11-27', 99.9, 'repurchase', 'mufap')], 'F');
  assert.equal(noLoad.length, 2);
});

test('the MUFAP check allows for 4-dp NAV rounding', () => {
  // A true 10% p.a. day on a ~10.49 NAV: rounded NAVs give 9.7461 (rounding alone moves it ~0.35 pp).
  const quote = { return_basis: 'annualized', returns: { d1: 10.0, mtd: null, ytd: null }, returns_as_of: '2026-11-30' };
  const day = row(fundPerformance({ prices: [P('2026-11-29', 10.4862), P('2026-11-30', 10.489)], fundId: 'F', category: MM, quote, today: '2026-11-30' }), 'day');
  assert.deepEqual([day.agree, day.source, day.value], [true, 'mufap', 10]);
});

test('nothing at all: null', () => {
  assert.equal(fundPerformance({ prices: [], fundId: 'F' }), null);
});
