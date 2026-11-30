/**
 * Profit engine (src/lib/mf/profit.js). Every expected figure is worked by
 * hand in the comment above it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeFunds, groupByFiscalYear } from '../../src/lib/mf/profit.js';

let n = 0;
const E = (o) => ({ id: `e${++n}`, account_id: 'A', fund_id: o.fund ?? 'F', unit_class: '', seq: n, created_at: String(n).padStart(6, '0'), cash_direction: 'none', ...o });
const C = (e, type, amount) => ({ entry_id: e.id, component_type: type, amount: String(amount) });
const P = (price, date, fund = 'F') => ({ fund_id: fund, price: String(price), date, source: 'mufap' });
const buy = (date, units, nav, fund) => E({ fund, entry_type: 'purchase', trade_date: date, unit_delta: String(units), nav: String(nav), gross_amount: String(units * nav), net_amount: String(units * nav), cash_direction: 'investor_pays' });
const sell = (date, units, nav, gross, net, fund) => E({ fund, entry_type: 'redemption', trade_date: date, unit_delta: String(-units), nav: String(nav), gross_amount: String(gross), net_amount: String(net), cash_direction: 'investor_receives' });
const FY = { start: '2026-07-01', end: '2027-06-30', today: '2026-10-31' };

test('realized = proceeds − FIFO cost; paid CGT only on realized; 15% only on unrealized', () => {
  const b1 = buy('2026-01-10', 100, 10);
  const b2 = buy('2026-02-10', 100, 12);
  const s1 = sell('2026-08-10', 150, 15, 2250, 2220);
  const a = analyzeFunds({ entries: [b1, b2, s1], components: [C(s1, 'cgt', 30)], prices: [P(16, '2026-10-31')], ...FY });
  // FIFO cost of 150 = 1,000 + 50 × 12 = 1,600 → gain 650; CGT 30 → net 620.
  assert.deepEqual(a.totals.realized, { gross: 650, cgt: 30, charges: 0, net: 620, sales: 1, cgtPaid: 30, cgtRefunded: 0 });
  // Held 50 @16 = 800, cost 600 → gross 200, 15% = 30, net 170.
  assert.deepEqual(a.totals.unrealized, { gross: 200, tax: 30, net: 170, rate: 0.15 });
  assert.equal(a.totals.invested, 600);
  assert.equal(a.totals.value, 800);
  // Months: only August settled anything.
  assert.deepEqual(a.months.map((m) => [m.month, m.gross, m.cgt, m.net]),
    [['2026-07', 0, 0, 0], ['2026-08', 650, 30, 620], ['2026-09', 0, 0, 0], ['2026-10', 0, 0, 0]]);
});

test('a full redemption clears what was invested', () => {
  const a = analyzeFunds({ entries: [buy('2026-07-05', 100, 10), sell('2026-07-20', 100, 11, 1100, 1100)], prices: [P(11.5, '2026-10-31')], ...FY });
  assert.equal(a.totals.invested, 0);
  assert.equal(a.totals.value, 0);
  assert.equal(a.totals.held, 0);
  assert.equal(a.positions[0].isOpen, false);
  assert.equal(a.totals.realized.gross, 100);
  assert.equal(a.totals.unrealized.gross, 0);
});

test('estimated CGT: 15% of the net unrealized gain (losses offset gains), nothing on a net loss', () => {
  const a = analyzeFunds({
    entries: [buy('2026-07-01', 10, 100, 'G'), buy('2026-07-01', 10, 100, 'L')],
    prices: [P(110, '2026-10-31', 'G'), P(95, '2026-10-31', 'L')], ...FY,
  });
  // G +100, L −50 → net gain 50 → tax 7.50, net 42.50. Per holding, G alone still shows 15.
  assert.deepEqual(a.totals.unrealized, { gross: 50, tax: 7.5, net: 42.5, rate: 0.15 });
  assert.equal(a.positions.find((p) => p.unrealized.gross === 100).unrealized.tax, 15);
  const loss = analyzeFunds({
    entries: [buy('2026-07-01', 10, 100, 'G'), buy('2026-07-01', 10, 100, 'L')],
    prices: [P(101, '2026-10-31', 'G'), P(90, '2026-10-31', 'L')], ...FY,
  });
  // G +10, L −100 → net loss 90 → no CGT; net = gross.
  assert.deepEqual(loss.totals.unrealized, { gross: -90, tax: 0, net: -90, rate: 0.15 });
});

test('CGT refunds and reversals reduce CGT in the month they arrive; net CGT is never clamped', () => {
  const b = buy('2026-05-01', 100, 10);
  const s = sell('2026-06-10', 100, 12, 1200, 1170);
  const refund = E({ entry_type: 'cgt_refund_cash', trade_date: '2026-08-02', gross_amount: '50', net_amount: '50', cash_direction: 'investor_receives' });
  const a = analyzeFunds({ entries: [b, s, refund], components: [C(s, 'cgt', 30), C(refund, 'cgt_refund', 50)], prices: [], ...FY });
  // The sale was before the range, the refund inside it: gross 0, CGT −50, net +50.
  assert.deepEqual([a.totals.realized.gross, a.totals.realized.cgt, a.totals.realized.net], [0, -50, 50]);
  assert.equal(a.months.find((m) => m.month === '2026-08').cgt, -50);
});

test('a CGT refund paid as units is a refund and a zero-gain lot at its value', () => {
  const b = buy('2026-07-01', 100, 10);
  const ru = E({ entry_type: 'cgt_refund_reinvest', trade_date: '2026-07-03', unit_delta: '4', nav: '10', gross_amount: '40', net_amount: '40', cash_direction: 'internal' });
  const a = analyzeFunds({ entries: [b, ru], components: [C(ru, 'cgt_refund', 40)], prices: [P(10, '2026-10-31')], ...FY });
  assert.equal(a.totals.realized.cgt, -40);
  assert.equal(a.totals.invested, 1040);
  assert.equal(a.totals.unrealized.gross, 0);
});

test('switching funds is a sale of the old fund (gain, CGT) and a purchase of the new one', () => {
  const b = buy('2026-07-01', 100, 10, 'X');
  const out = E({ fund: 'X', entry_type: 'switch_out', trade_date: '2026-08-01', unit_delta: '-100', nav: '11', gross_amount: '1100', net_amount: '1085', cash_direction: 'internal' });
  const inn = E({ fund: 'Y', entry_type: 'switch_in', trade_date: '2026-08-01', unit_delta: '108.5', nav: '10', gross_amount: '1085', net_amount: '1085', cash_direction: 'internal' });
  const a = analyzeFunds({ entries: [b, out, inn], components: [C(out, 'cgt', 15)], prices: [P(10.2, '2026-10-31', 'Y')], ...FY });
  assert.deepEqual([a.totals.realized.gross, a.totals.realized.cgt, a.totals.realized.net], [100, 15, 85]);
  assert.equal(a.totals.invested, 1085);
  assert.equal(a.totals.deposits, 1000, 'a switch is not new money');
  // Y: 108.5 × 10.2 = 1,106.70 − 1,085 = 21.70.
  assert.equal(a.totals.unrealized.gross, 21.7);
});

test('range: sales before the start are not counted; a fund closed before the start is not shown', () => {
  const old = [buy('2026-01-01', 10, 100, 'Old'), sell('2026-03-01', 10, 110, 1100, 1100, 'Old')];
  const cur = [buy('2026-02-01', 100, 10), sell('2026-06-30', 50, 11, 550, 550), sell('2026-07-15', 50, 12, 600, 600)];
  const a = analyzeFunds({ entries: [...old, ...cur], prices: [], ...FY });
  assert.deepEqual(a.positions.map((p) => p.fundId), ['F']);
  assert.equal(a.totals.realized.gross, 100, 'only the July sale: 600 − 500');
  const last = analyzeFunds({ entries: [...old, ...cur], prices: [], start: '2025-07-01', end: '2026-06-30', today: '2026-10-31' });
  assert.deepEqual(last.positions.map((p) => p.fundId).sort(), ['F', 'Old']);
  assert.equal(last.totals.realized.gross, 150, '100 on Old + 50 on F');
});

test('unrealized uses the price known at the end of the range, not today', () => {
  const a = analyzeFunds({ entries: [buy('2026-05-01', 100, 10)], prices: [P(10.5, '2026-06-30'), P(11, '2026-10-31')], start: '2025-07-01', end: '2026-06-30', today: '2026-10-31' });
  assert.equal(a.totals.value, 1050);
  assert.equal(a.totals.unrealized.gross, 50);
});

test('UBL 2-decimal rounding: selling 0.03 units more than recorded is complete and closes the fund', () => {
  const b = E({ entry_type: 'purchase', trade_date: '2026-07-01', unit_delta: '958.66', nav: '104.3031', gross_amount: '99990', net_amount: '99990', cash_direction: 'investor_pays' });
  const s = E({ entry_type: 'redemption', trade_date: '2026-07-12', unit_delta: '-958.69', nav: '104.3031', gross_amount: '99995', net_amount: '99983', cash_direction: 'investor_receives' });
  const a = analyzeFunds({ entries: [b, s], components: [C(s, 'cgt', 12)], prices: [], ...FY });
  assert.ok(!a.totals.incomplete);
  assert.equal(a.totals.invested, 0);
  assert.deepEqual([a.totals.realized.gross, a.totals.realized.cgt, a.totals.realized.net], [5, 12, -7]);
});

test('reversed entries drop out with their reversal', () => {
  const b = buy('2026-07-01', 100, 10);
  const wrong = buy('2026-07-02', 50, 10);
  const rev = E({ entry_type: 'purchase', trade_date: '2026-07-03', unit_delta: '-50', gross_amount: '500', reverses_entry_id: wrong.id });
  const a = analyzeFunds({ entries: [b, wrong, rev], prices: [P(10, '2026-10-31')], ...FY });
  assert.equal(a.totals.invested, 1000);
});

test('no price for a holding: value and unrealized are unknown and flagged, never the cost', () => {
  const a = analyzeFunds({ entries: [E({ entry_type: 'purchase', trade_date: '2026-07-01', unit_delta: '10', gross_amount: '1000', net_amount: '1000', cash_direction: 'investor_pays' })], prices: [], ...FY });
  assert.equal(a.positions[0].value, null);
  assert.equal(a.positions[0].unrealized.gross, null);
  assert.ok(a.totals.incomplete);
  assert.ok(a.positions[0].flags.includes('no_price'));
});

test('cash dividends are realized income and money received', () => {
  const b = buy('2026-07-01', 100, 10);
  const d = E({ entry_type: 'dividend_cash', trade_date: '2026-09-01', gross_amount: '50', net_amount: '50', cash_direction: 'investor_receives' });
  const a = analyzeFunds({ entries: [b, d], prices: [P(10, '2026-10-31')], ...FY });
  assert.equal(a.totals.realized.gross, 50);
  assert.equal(a.totals.withdrawals, 50);
});

test('fiscal-year view: June belongs to the year that started the July before; sums are exact', () => {
  const y = groupByFiscalYear([
    { month: '2026-02', gross: 22.65, cgt: 3, net: 19.65 },
    { month: '2026-06', gross: 0.1, cgt: 0, net: 0.1 },
    { month: '2026-07', gross: 0.2, cgt: 0, net: 0.2 },
    { month: '2027-06', gross: 0.1, cgt: 0.05, net: 0.05 },
  ]);
  assert.deepEqual(y.map((r) => [r.title, r.gross, r.cgt, r.net]), [
    ['FY 2025-26', 22.75, 3, 19.75],
    ['FY 2026-27', 0.3, 0.05, 0.25],
  ]);
  assert.equal(y[1].tick, 'FY 26-27');
});

test('month-end closing value vs invested uses the NAV known at each month end', () => {
  const b = buy('2026-07-01', 100, 10);
  const s1 = sell('2026-09-10', 50, 11, 550, 550);
  const a = analyzeFunds({ entries: [b, s1], prices: [P(10.5, '2026-07-31'), P(11.2, '2026-08-31')], start: '2026-07-01', end: '2027-06-30', today: '2026-10-15' });
  assert.deepEqual(a.series.map((x) => [x.month, x.invested, x.value]), [
    ['2026-07', 1000, 1050],   // 100 × 10.50
    ['2026-08', 1000, 1120],   // 100 × 11.20
    ['2026-09', 500, 550],     // 50 left × 11 (the NAV on the 10 Sep sale is the latest known)
    ['2026-10', 500, 550],     // nothing newer by 15 Oct
  ]);
});

test('active in range: a fund bought before the range and still held is shown and counted; one fully redeemed before it is not', () => {
  const held = [buy('2026-02-01', 100, 10, 'Held')];                                            // bought last FY, never sold
  const gone = [buy('2026-01-01', 10, 100, 'Gone'), sell('2026-03-01', 10, 110, 1100, 1100, 'Gone')]; // closed last FY
  const later = [buy('2026-08-01', 50, 10)];                                                      // bought inside the range
  const prices = [P(11, '2026-10-31', 'Held'), P(11, '2026-10-31')];
  const a = analyzeFunds({ entries: [...held, ...gone, ...later], prices, ...FY });
  assert.deepEqual(a.positions.map((p) => p.fundId).sort(), ['F', 'Held']);
  assert.equal(a.totals.invested, 1500, '1,000 Held + 500 F');
  assert.equal(a.totals.value, 1650, '100 × 11 + 50 × 11');
  // Opening balance on 30 Jun (Held only), then month-ends: Jul Held only, F joins in Aug.
  assert.deepEqual(a.series.map((x) => [x.month, x.invested, !!x.opening]), [['2026-06', 1000, true], ['2026-07', 1000, false], ['2026-08', 1500, false], ['2026-09', 1500, false], ['2026-10', 1500, false]]);
  assert.equal(a.series[0].title, 'Opening balance, 30 Jun 2026');
  assert.equal(a.allPositions.length, 3);
  // A range that ends before the first purchase shows nothing of it.
  const early = analyzeFunds({ entries: held, prices, start: '2025-07-01', end: '2025-12-31', today: '2026-10-31' });
  assert.equal(early.positions.length, 0);
});

test('a fund with no price at all counts at cost in net worth, matching the chart', () => {
  // No MUFAP price and no NAV on the entry: value unknown, so book value (cost) stands in.
  const e = { ...buy('2026-08-01', 100, 10, 'NoNav'), nav: null };
  const a = analyzeFunds({ entries: [e], prices: [], ...FY });
  assert.equal(a.positions[0].value, null, 'the holding itself still shows no market value');
  assert.equal(a.totals.value, 1000);
  assert.equal(a.totals.incomplete, true);
  assert.equal(a.series.at(-1).value, a.totals.value, 'last chart point = net worth');
});

test('opening balance: only for a range that starts on the 1st and only if something was held', () => {
  const held = [buy('2026-02-01', 100, 10, 'Held')];
  const prices = [P(11, '2026-10-31', 'Held')];
  const mid = analyzeFunds({ entries: held, prices, start: '2026-07-15', end: '2027-06-30', today: '2026-10-31' });
  assert.ok(!mid.series.some((x) => x.opening), 'mid-month start: no opening point');
  const sold = [buy('2026-02-01', 100, 10, 'Gone'), sell('2026-03-01', 100, 11, 1100, 1100, 'Gone'), buy('2026-08-01', 10, 10)];
  const empty = analyzeFunds({ entries: sold, prices, ...FY });
  assert.ok(!empty.series.some((x) => x.opening), 'nothing held on 30 Jun: no opening point');
});

test('long histories keep their latest months (no 5-year cut-off)', () => {
  const entries = [buy('2019-01-15', 10, 10), sell('2026-09-10', 5, 12, 60, 60)];
  const a = analyzeFunds({ entries, prices: [], start: '2000-01-01', end: '2026-10-31', today: '2026-10-31' });
  assert.equal(a.months.at(-1).month, '2026-10');
  assert.equal(a.months.find((m) => m.month === '2026-09').gross, 10, 'the 2026 sale is still counted');
  assert.equal(a.series.at(-1).month, '2026-10');
});

test("today's value uses MUFAP's newest NAV even though MUFAP dates it forward", () => {
  // UBL Financial Sector Fund on Sun 8 Nov 2026: last statement NAV 345.2503 (10 Apr);
  // MUFAP posted 320.0428 valid for Mon 9 Nov. Held 100 units bought @ 300 = 3,000.
  const b = buy('2026-03-01', 100, 300);
  const prices = [{ fund_id: 'F', price: '345.2503', date: '2026-04-10', source: 'statement' }, P(320.0428, '2026-11-09')];
  const now = analyzeFunds({ entries: [b], prices, ...FY, today: '2026-11-08' });
  // 100 × 320.0428 = 32,004.28; − 30,000 = 2,004.28 gross; 15% = 300.642 → 300.64; net 1,703.64.
  assert.equal(now.totals.value, 32004.28);
  assert.deepEqual(now.totals.unrealized, { gross: 2004.28, tax: 300.64, net: 1703.64, rate: 0.15 });
  assert.equal(now.positions[0].price.date, '2026-11-09');
  assert.ok(!now.positions[0].flags.includes('price_outdated'));
  // A past range end still uses the price known then: 31 Oct → the 10 Apr statement NAV, 34,525.03.
  const past = analyzeFunds({ entries: [b], prices, start: '2026-07-01', end: '2026-10-31', today: '2026-11-08' });
  assert.equal(past.totals.value, 34525.03);
});

test('a past day closes on the NAV published by its end: a forward-dated NAV fetched that evening, never one fetched later', () => {
  // Money-market fund: the NAV dated Tue 1 Dec (101) is announced on the evening of Mon 30 Nov; the one dated
  // Mon 30 Nov (100) was announced on Fri 27 Nov. 1,000 units bought @ 99 = 99,000.
  const b = buy('2026-11-02', 1000, 99);
  const at = (price, date, fetched) => ({ fund_id: 'F', price: String(price), date, source: 'amc', fetched_at: fetched });
  const evening = [at(100, '2026-11-30', '2026-11-27T15:35:00Z'), at(101, '2026-12-01', '2026-11-30T13:58:00Z')];
  const nov = (prices) => analyzeFunds({ entries: [b], prices, start: '2026-11-01', end: '2026-11-30', today: '2026-12-01' }).totals.value;
  // 18:58 PKT on 30 Nov: 30 Nov closes on 101 — what "now" showed that evening — not 100.
  assert.equal(nov(evening), 101000);
  // Fetched at 00:00:01 PKT on 1 Dec: not known by the end of 30 Nov → 100.
  assert.equal(nov([evening[0], { ...evening[1], fetched_at: '2026-11-30T19:00:01Z' }]), 100000);
  // No fetch time (a statement or trade NAV): from its own date only.
  assert.equal(nov([evening[0], { ...evening[1], fetched_at: null }]), 100000);
  // Fri 27 Nov (and so the weekend) closes on Monday's NAV, announced on Friday evening.
  const fri = analyzeFunds({ entries: [b], prices: evening, start: '2026-11-01', end: '2026-11-27', today: '2026-12-01' });
  assert.equal(fri.totals.value, 100000);
  // A NAV dated more than a week ahead never counts for a past day, whatever its fetch time.
  assert.equal(nov([evening[0], at(150, '2026-12-08', '2026-11-30T10:00:00Z')]), 100000);
  // Today is unchanged: the newest NAV.
  assert.equal(analyzeFunds({ entries: [b], prices: evening, start: '2026-11-01', end: '2026-11-30', today: '2026-11-30' }).totals.value, 101000);
});

test('FIFO cost of units redeemed is to the paisa (AMC convention) and the cost of a holding is conserved', () => {
  // One lot: 3 units for Rs 100.00 (33.333… each). Sell 1, then 1, then the last 1, each for Rs 40.
  const b = E({ entry_type: 'purchase', trade_date: '2026-07-01', unit_delta: '3', nav: '33.3333', gross_amount: '100', net_amount: '100', cash_direction: 'investor_pays' });
  const s1 = sell('2026-07-10', 1, 40, 40, 40);
  const s2 = sell('2026-08-10', 1, 40, 40, 40);
  const s3 = sell('2026-09-10', 1, 40, 40, 40);
  const a = analyzeFunds({ entries: [b, s1, s2, s3], prices: [P(40, '2026-10-31')], ...FY });
  // Cost of 1 of 3 units of 100.00 = 33.33 (rounded); then 1 of 2 units of 66.67 = 33.34 (66.67 / 2 = 33.335 → 33.34);
  // the last unit takes the whole remaining 33.33. 33.33 + 33.34 + 33.33 = 100.00: nothing lost or invented.
  assert.deepEqual(a.positions[0].sales.map((x) => x.cost), [33.33, 33.34, 33.33]);
  assert.deepEqual(a.positions[0].sales.map((x) => x.gain), [6.67, 6.66, 6.67]);
  // Every gain is exact in paisa, so the months add up to the total exactly.
  assert.deepEqual(a.months.map((m) => m.net), [6.67, 6.66, 6.67, 0]);
  assert.equal(a.totals.realized.gross, 20);
  assert.equal(a.totals.realized.net, a.months.reduce((s, m) => Math.round((s + m.net) * 100) / 100, 0));
});

test('a partly redeemed lot keeps the rounding with the units still held (invested + cost sold = cost paid)', () => {
  const b = E({ entry_type: 'purchase', trade_date: '2026-07-01', unit_delta: '7', nav: '14.2857', gross_amount: '100', net_amount: '100', cash_direction: 'investor_pays' });
  const s = sell('2026-08-01', 3, 15, 45, 45);
  const a = analyzeFunds({ entries: [b, s], prices: [P(15, '2026-10-31')], ...FY });
  // 3 of 7 units of 100.00 = 42.857… → 42.86; the 4 units held carry 57.14. 42.86 + 57.14 = 100.00.
  assert.equal(a.positions[0].sales[0].cost, 42.86);
  assert.equal(a.totals.invested, 57.14);
  assert.equal(a.totals.realized.gross, 2.14);
});

test('a lot priced only by units × NAV is costed to the paisa, so months, totals and snapshots still agree', () => {
  // Two funds, each 1 unit at NAV 10.006 with no amount on the row → cost 10.01 each; both sold for 11 in August.
  const noAmount = (fund) => E({ fund, entry_type: 'purchase', trade_date: '2026-07-01', unit_delta: '1', nav: '10.006', gross_amount: null, net_amount: null, cash_direction: 'investor_pays' });
  const a = analyzeFunds({ entries: [noAmount('F1'), noAmount('F2'), sell('2026-08-01', 1, 11, 11, 11, 'F1'), sell('2026-08-02', 1, 11, 11, 11, 'F2')], ...FY });
  // 11 − 10.01 = 0.99 each → 1.98 in August, in the total and in the month.
  assert.equal(a.totals.realized.net, 1.98);
  assert.equal(a.months.find((m) => m.month === '2026-08').net, 1.98);
});

// Statement balance checkpoints (UBL prints transaction units to 2 dp, the balance to 4 dp).
const CP = (date, units, fund = 'F') => ({ account_id: 'A', fund_id: fund, unit_class: '', as_of: date, units: String(units) });

test('a printed 4-dp balance sets the units (cost unchanged), so value = balance × NAV to the paisa', () => {
  // Printed: bought 719.62 units for 75,000 at NAV 104.2219; the AMC's own balance is 719.6184.
  const b = E({ entry_type: 'purchase', trade_date: '2026-07-01', unit_delta: '719.62', nav: '104.2219', gross_amount: '75000', net_amount: '75000', cash_direction: 'investor_pays' });
  const a = analyzeFunds({ entries: [b], checkpoints: [CP('2026-07-01', '719.6184')], prices: [P('104.2219', '2026-10-31')], ...FY });
  assert.equal(a.positions[0].units, 719.6184);
  assert.equal(a.totals.invested, 75000);                       // nothing extra was paid for the fraction
  assert.equal(a.totals.value, 75000);                           // 719.6184 × 104.2219 = 74,999.9969
  assert.deepEqual(a.positions[0].entries.map((e) => e.entry_type), ['purchase']); // checkpoints are never listed
  // Without the checkpoint the 2-dp units overvalue it by 16 paisa: 719.62 × 104.2219 = 75,000.1637.
  assert.equal(analyzeFunds({ entries: [b], prices: [P('104.2219', '2026-10-31')], ...FY }).totals.value, 75000.16);
});

test('fewer units than the ledger: the newest lot is trimmed and its cost kept; a later sale realizes against it', () => {
  const b1 = E({ entry_type: 'purchase', trade_date: '2026-07-01', unit_delta: '100.00', nav: '10', gross_amount: '1000', net_amount: '1000', cash_direction: 'investor_pays' });
  const b2 = E({ entry_type: 'purchase', trade_date: '2026-07-02', unit_delta: '50.00', nav: '10', gross_amount: '500', net_amount: '500', cash_direction: 'investor_pays' });
  const s = sell('2026-08-01', 149.99, 11, 1649.89, 1649.89);
  const a = analyzeFunds({ entries: [b1, b2, s], checkpoints: [CP('2026-07-02', '149.9900')], ...FY });
  // The balance said 149.99: the 50-unit lot holds 49.99 units still costing 500. Selling all 149.99 for 1,649.89
  // realizes 1,649.89 − 1,500 = 149.89 and leaves nothing held and nothing invested.
  assert.equal(a.totals.realized.gross, 149.89);
  assert.equal(a.totals.invested, 0);
  assert.equal(a.positions[0].units, 0);
});

test('a balance more than rounding away from the ledger is not forced (a row is missing): flagged instead', () => {
  const b = E({ entry_type: 'purchase', trade_date: '2026-07-01', unit_delta: '100', nav: '10', gross_amount: '1000', net_amount: '1000', cash_direction: 'investor_pays' });
  const a = analyzeFunds({ entries: [b], checkpoints: [CP('2026-07-01', '101.2')], prices: [P(10, '2026-10-31')], ...FY });
  assert.equal(a.positions[0].units, 100);
  assert.ok(a.positions[0].flags.includes('units_differ_from_statement'));
});

test('a checkpoint is applied after every row of its day, and only to holdings that have rows', () => {
  const b = E({ entry_type: 'purchase', trade_date: '2026-07-01', unit_delta: '10.00', nav: '10', gross_amount: '100', net_amount: '100', cash_direction: 'investor_pays' });
  const b2 = E({ entry_type: 'purchase', trade_date: '2026-07-01', unit_delta: '5.00', nav: '10', gross_amount: '50', net_amount: '50', cash_direction: 'investor_pays' });
  const a = analyzeFunds({ entries: [b, b2], checkpoints: [CP('2026-07-01', '15.0042'), CP('2026-07-01', '3', 'OTHER')], prices: [P(10, '2026-10-31')], ...FY });
  assert.equal(a.positions.length, 1);
  assert.equal(a.positions[0].units, 15.0042);
  assert.equal(a.totals.invested, 150);
});

test('totals carry CGT deducted and refunded separately (cgt = paid − refunded)', () => {
  const b = buy('2026-07-01', 100, 10);
  const s = sell('2026-08-01', 50, 12, 600, 570);
  const r = E({ entry_type: 'cgt_refund_reinvest', trade_date: '2026-09-01', unit_delta: '1', nav: '12', gross_amount: '12', net_amount: '12', cash_direction: 'none' });
  const a = analyzeFunds({ entries: [b, s, r], components: [C(s, 'cgt', 30), C(r, 'cgt_refund', 12)], prices: [P(12, '2026-10-31')], ...FY });
  assert.equal(a.totals.realized.cgtPaid, 30);
  assert.equal(a.totals.realized.cgtRefunded, 12);
  assert.equal(a.totals.realized.cgt, 18);
});

test('a balance that empties every lot books the leftover cost on its own day, so months, ranges and totals agree', () => {
  // Bought 100.01 units for 1,001.09; sold 100.00 on 15 Aug for 1,100; the statement says 0.0000 on 30 Sep.
  const b = E({ entry_type: 'purchase', trade_date: '2026-07-01', unit_delta: '100.01', nav: '10.01', gross_amount: '1001.09', net_amount: '1001.09', cash_direction: 'investor_pays' });
  const s = sell('2026-08-15', 100, 11, 1100, 1100);
  const a = analyzeFunds({ entries: [b, s], checkpoints: [CP('2026-09-30', '0.0000')], ...FY });
  // FIFO cost of 100.00 of 100.01 units of 1,001.09 = 1,000.99 → August gain 99.01; the 0.01 unit's 0.10 is booked on 30 Sep.
  assert.deepEqual(a.months.map((m) => [m.month, m.gross]), [['2026-07', 0], ['2026-08', 99.01], ['2026-09', -0.1], ['2026-10', 0]]);
  assert.equal(a.totals.realized.gross, 98.91);
  assert.equal(a.totals.realized.sales, 1);                      // the adjustment is not a sale
  assert.equal(a.totals.invested, 0);
  const aug = analyzeFunds({ entries: [b, s], checkpoints: [CP('2026-09-30', '0.0000')], start: '2026-08-01', end: '2026-08-31', today: '2026-10-31' });
  assert.equal(aug.totals.realized.gross, 99.01);                // an August range is unchanged by the later balance
});

test('a balance dated before the first row, or printed coarser than the rows, is not applied', () => {
  const b = E({ entry_type: 'purchase', trade_date: '2026-07-10', unit_delta: '100.1234', nav: '10', gross_amount: '1001.23', net_amount: '1001.23', cash_direction: 'investor_pays' });
  const before = analyzeFunds({ entries: [b], checkpoints: [CP('2026-07-01', '0.0300')], prices: [P(10, '2026-10-31')], ...FY });
  assert.equal(before.positions[0].units, 100.1234);
  const coarse = analyzeFunds({ entries: [b], checkpoints: [CP('2026-07-10', '100.12')], prices: [P(10, '2026-10-31')], ...FY });
  assert.equal(coarse.positions[0].units, 100.1234);           // a closing printed "100.12" beside 4-dp units would lose precision
  const fine = analyzeFunds({ entries: [b], checkpoints: [CP('2026-07-10', '100.1236')], prices: [P(10, '2026-10-31')], ...FY });
  assert.equal(fine.positions[0].units, 100.1236);
});

test('a later matching balance clears the "units differ" flag', () => {
  const b = E({ entry_type: 'purchase', trade_date: '2026-07-01', unit_delta: '100', nav: '10', gross_amount: '1000', net_amount: '1000', cash_direction: 'investor_pays' });
  const b2 = E({ entry_type: 'purchase', trade_date: '2026-08-01', unit_delta: '1.2', nav: '10', gross_amount: '12', net_amount: '12', cash_direction: 'investor_pays' });
  const a = analyzeFunds({ entries: [b, b2], checkpoints: [CP('2026-07-01', '101.2'), CP('2026-08-01', '101.2')], prices: [P(10, '2026-10-31')], ...FY });
  assert.ok(!a.positions[0].flags.includes('units_differ_from_statement'));
  assert.equal(a.positions[0].units, 101.2);
});
