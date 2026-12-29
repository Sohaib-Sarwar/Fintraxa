import { byDay, dayNet, dividendsByMonth, withLiveMonth, monthEndBarsFor, fundDayChanges, holdingsPoints, monthEndBars, monthFigures, needsYou, sinceLastLooked, todayFigures, type Price } from '../selectors';
import type { FundPosition, FundsAnalysis, StocksAnalysis, Txn } from '../types';

const pos = (o: Partial<FundPosition>): FundPosition => ({
  key: 'a|f1|', accountId: 'a', fundId: 'f1', fundName: 'Fund One', amcCode: 'ubl', amcName: 'UBL', isOpen: true, inRange: true, units: 1000,
  price: { value: 10.25, date: '2026-11-13', source: 'mufap', stale: false }, value: 10250, invested: 10000, avgCost: 10,
  unrealized: { gross: 250, tax: 37.5, net: 212.5 }, realized: { gross: 0, cgt: 0, charges: 0, net: 0, sales: 0 }, allTime: { gross: 0, cgt: 0, net: 0 },
  entries: [], firstDate: '2026-01-01', flags: [], ...o,
});
const P = (date: string, price: string, kind = 'repurchase', source = 'mufap'): Price => ({ fund_id: 'f1', date, price, kind, source });

describe('fundDayChanges', () => {
  test('units × (latest − previous) of the same price kind, exact', () => {
    const r = fundDayChanges([pos({})], [P('2026-11-11', '10.1'), P('2026-11-12', '10.2'), P('2026-11-13', '10.25')]);
    expect(r.total).toBe(50); // 1000 × 0.05
    expect(r.latestDate).toBe('2026-11-13');
    expect(r.per.get('a|f1|')).toEqual({ change: 50, pct: 0.49, date: '2026-11-13', prevDate: '2026-11-12' });
  });
  test('a change of price basis (statement NAV → MUFAP repurchase) is not reported as profit', () => {
    const r = fundDayChanges([pos({})], [P('2026-11-12', '10.4', 'nav', 'statement'), P('2026-11-13', '10.25')]);
    expect(r.total).toBe(0);
    expect(r.per.size).toBe(0);
  });
  test('forward-dated NAVs beyond the price the engine used are ignored', () => {
    const r = fundDayChanges([pos({})], [P('2026-11-12', '10.2'), P('2026-11-13', '10.25'), P('2026-11-14', '11')]);
    expect(r.total).toBe(50);
  });
  test('closed positions and positions without a price contribute nothing', () => {
    const r = fundDayChanges([pos({ isOpen: false }), pos({ key: 'b', price: null })], [P('2026-11-12', '10.2'), P('2026-11-13', '10.25')]);
    expect(r.total).toBe(0);
  });
});

const funds = (value: number, invested: number): FundsAnalysis => ({
  totals: { value, invested, held: 1, incomplete: false, realized: { gross: 0, cgt: 0, charges: 0, net: 0, sales: 0 }, unrealized: { gross: value - invested, tax: 0, net: 0 } },
  positions: [], allPositions: [], months: [],
});
const stocks = (value: number, invested: number, dayChange: number | null): StocksAnalysis => ({
  totals: { value, invested, unrealized: value - invested, unrealizedPct: null, realized: 0, held: 1, dayChange, unpriced: 0, salesCount: 0 },
  positions: [], allPositions: [],
});

describe('todayFigures', () => {
  const txns = [
    { id: '1', type: 'credit', amount: '50000', date: '2026-11-01', categories: { name: 'Salary', icon: null, kind: 'active' } },
    { id: '2', type: 'debit', amount: '12024.5', date: '2026-11-05', categories: { name: 'Mess', icon: null, kind: 'spend' } },
  ] as unknown as Txn[];
  test('net worth = funds + stocks; change = stocks day + latest NAV move; % against the starting value', () => {
    const f = todayFigures({
      funds: funds(100000.1, 90000), stocks: stocks(50000.2, 40000, 1000), fundDay: { total: 500, latestDate: '2026-11-13' },
      txns, month: { start: '2026-11-01', end: '2026-11-30' }, today: '2026-11-14', boardAsOf: '2026-11-13T18:08:00+05:00', tracks: { funds: true, stocks: true },
    });
    expect(f.worth).toBe(150000.3);
    expect(f.change).toBe(1500);
    expect(f.changePct).toBe(1.01); // 1500 / 148500.3
    expect(f.saved).toBe(37975.5);
    expect(f.invested).toBe(130000);
    expect([f.psxAsOf, f.navAsOf]).toEqual(['2026-11-13', '2026-11-13']);
  });
  test('untracked assets are left out of every figure', () => {
    const f = todayFigures({
      funds: funds(100000, 90000), stocks: stocks(50000, 40000, 1000), fundDay: { total: 500, latestDate: null },
      txns: [], month: { start: '2026-11-01', end: '2026-11-30' }, today: '2026-11-14', boardAsOf: null, tracks: { funds: false, stocks: true },
    });
    expect([f.worth, f.change, f.invested]).toEqual([50000, 1000, 40000]);
  });
  test('no day data at all → change is unknown, not zero', () => {
    const f = todayFigures({
      funds: null, stocks: stocks(100, 100, null), fundDay: null, txns: [], month: { start: '2026-11-01', end: '2026-11-30' },
      today: '2026-11-14', boardAsOf: null, tracks: { funds: true, stocks: true },
    });
    expect([f.change, f.changePct]).toEqual([null, null]);
  });
});

describe('holdingsPoints', () => {
  const snaps = [
    { snap_date: '2026-11-12', funds_value: 100.1, funds_cost: 90, stocks_value: 50.2, stocks_cost: 40, savings: 0, net_worth: 0 },
    { snap_date: '2026-11-13', funds_value: 101, funds_cost: 90, stocks_value: 51, stocks_cost: 40, savings: 0, net_worth: 0 },
  ];
  test('funds + stocks per day (exact), live value appended as today', () => {
    expect(holdingsPoints(snaps, { date: '2026-11-14', value: 160, cost: 130 })).toEqual([
      { date: '2026-11-12', value: 150.3, cost: 130 }, { date: '2026-11-13', value: 152, cost: 130 }, { date: '2026-11-14', value: 160, cost: 130 },
    ]);
  });
  test('today’s snapshot is replaced by the live value', () => {
    expect(holdingsPoints(snaps, { date: '2026-11-13', value: 153, cost: 130 }).at(-1)).toEqual({ date: '2026-11-13', value: 153, cost: 130 });
  });
});

describe('sinceLastLooked', () => {
  const now = { at: Date.parse('2026-11-14T21:00:00'), stocks: 51140, funds: 100000, navDate: '2026-11-14' };
  const prev = { at: Date.parse('2026-11-11T21:40:00'), stocks: 49000, funds: 100000.4, navDate: '2026-11-13' };
  test('reports changes of at least Rs 1 per tracked asset', () => {
    expect(sinceLastLooked(prev, now, { funds: true, stocks: true })).toEqual([{ key: 'stocks', text: 'Stocks', amount: 2140 }]);
  });
  test('nothing within 30 minutes of the last look, or on the first visit', () => {
    expect(sinceLastLooked({ ...prev, at: now.at - 10 * 60_000 }, now, { funds: true, stocks: true })).toEqual([]);
    expect(sinceLastLooked(undefined, now, { funds: true, stocks: true })).toEqual([]);
  });
});

describe('needsYou', () => {
  const now = new Date('2026-12-30T00:50:00+05:00');
  const fund = (fundName: string, date: string, isOpen = true) => ({ fundName, isOpen, flags: [], price: { date, value: 1 } });
  const held = (...positions: unknown[]) => ({ positions }) as never;
  const both = { funds: true, stocks: true };

  test('review items first, then old prices, only of tracked holdings', () => {
    const items = needsYou({ pendingReview: 2, funds: held(fund('A', '2026-12-01')), stocks: held({ isOpen: true, value: 5, symbol: 'MARI', priceDate: '2026-12-01' }), tracks: { funds: false, stocks: true }, now });
    expect(items.map((i) => i.notice)).toEqual(['2 statement entries are waiting for review on the web app.', 'MARI: last price 1 Dec. Refresh it in Me.']);
    expect(items[0].title).toBe('2 statement entries to review');
  });

  test('a held fund that is up to date raises nothing, whatever other or sold funds show', () => {
    expect(needsYou({ pendingReview: 0, funds: held(fund('Al Ameen Islamic Cash Fund', '2026-12-30'), fund('Sold', '2026-11-02', false)), stocks: null, tracks: both, now })).toEqual([]);
  });

  test('each item carries a brief, formal toast line (two lines at most on Android)', () => {
    const items = needsYou({ pendingReview: 1, funds: held(fund('Al Ameen Islamic Cash Fund', '2026-12-23'), fund('B', '2026-12-22')), stocks: held({ isOpen: true, value: null, symbol: 'MARI' }), tracks: both, now });
    expect(items.map((i) => i.notice)).toEqual([
      '1 statement entry is waiting for review on the web app.',
      '2 of your holdings have old prices. Refresh in Me.',
      'No price for MARI yet. Valued at cost.',
    ]);
    for (const i of items) expect(i.notice.length).toBeLessThanOrEqual(80);
  });
});

describe('monthFigures', () => {
  const t = (type: string, amount: string, date: string, kind: string, name: string) => ({ id: `${date}${amount}`, type, amount, date, categories: { name, icon: null, kind } }) as unknown as Txn;
  test('spent vs the same days of last month; category shares', () => {
    const rows = [
      t('debit', '3000', '2026-11-03', 'spend', 'Food'), t('debit', '1000', '2026-11-10', 'spend', 'Transport'),
      t('debit', '2000', '2026-10-05', 'spend', 'Food'), t('debit', '9000', '2026-10-25', 'spend', 'Food'), // after the 14th: not compared
      t('credit', '50000', '2026-11-01', 'active', 'Salary'),
    ];
    const m = monthFigures(rows, { start: '2026-11-01', end: '2026-11-30' }, { start: '2026-10-01', end: '2026-10-31' }, '2026-11-14');
    expect([m.spent, m.earned, m.saved, m.vsLast]).toEqual([4000, 50000, 46000, 100]);
    expect(m.categories.map((c) => [c.name, c.share])).toEqual([['Food', 75], ['Transport', 25]]);
  });
});

describe('byDay / dayNet', () => {
  test('groups newest first; day net excludes transfers', () => {
    const rows = [
      { id: '1', type: 'debit', amount: '100', date: '2026-11-13', categories: { kind: 'spend' } },
      { id: '2', type: 'credit', amount: '500.5', date: '2026-11-14', categories: { kind: 'active' } },
      { id: '3', type: 'debit', amount: '200', date: '2026-11-14', categories: { kind: 'transfer' } },
    ] as unknown as Txn[];
    const g = byDay(rows);
    expect(g.map((d) => d.date)).toEqual(['2026-11-14', '2026-11-13']);
    expect(dayNet(g[0].rows)).toBe(500.5);
    expect(dayNet(g[1].rows)).toBe(-100);
  });
});

describe('monthEndBars (Home monthly overview, web Home monthly logic)', () => {
  const snap = (d: string, f: number, s: number) => ({ snap_date: d, funds_value: f, funds_cost: 0, stocks_value: s, stocks_cost: 0, savings: 0, net_worth: 0 });
  test('closing snapshot of each month; current month live; untracked months skipped', () => {
    const snaps = [snap('2026-08-30', 1, 1), snap('2026-09-15', 100, 50), snap('2026-09-30', 110.1, 50.2), snap('2026-10-31', 120, 60)];
    const bars = monthEndBars(snaps, { month: '2026-11', funds: 125, stocks: 61.5 }, 4);
    expect(bars.map((b) => [b.key, b.label, b.value])).toEqual([['2026-08', 'Aug', 2], ['2026-09', 'Sep', 160.3], ['2026-10', 'Oct', 180], ['2026-11', 'Nov', 186.5]]);
    expect(monthEndBars(snaps, { month: '2026-11', funds: 1, stocks: 1 }, 6).length).toBe(4); // Jun, Jul untracked
  });
});

describe('withLiveMonth (Invest bars: current month = the live card figures)', () => {
  const pt = (month: string, value: number, invested: number, realized = 0, live = false) => ({
    month, label: month.slice(5), tick: month.slice(5), title: month, live, date: `${month}-28`, value, invested, unrealized: value - invested, realized,
  });
  const today = '2026-11-30';

  test('replaces a stale current-month snapshot with the live value and invested; keeps the month realized', () => {
    const pts = [pt('2026-10', 300000, 299000), pt('2026-11', 150000.5, 149800.25, 12.5, true)];
    const out = withLiveMonth(pts, { today, end: '2027-06-30', value: 152340.75, invested: 151900.5 });
    expect(out[0]).toBe(pts[0]);
    expect(out[1]).toMatchObject({ month: '2026-11', live: true, date: today, value: 152340.75, invested: 151900.5, unrealized: 440.25, realized: 12.5 });
    expect(pts[1].value).toBe(150000.5); // input untouched
  });

  test("the month's realized comes from the engine when given (the Passive figure), even if the snapshots lag", () => {
    const pts = [pt('2026-11', 150000.5, 149800.25, 900.4, true)];
    const out = withLiveMonth(pts, { today, value: 1, invested: 1, realized: 1210.65 });
    expect(out[0].realized).toBe(1210.65);
    expect(withLiveMonth([pt('2026-10', 1, 1)], { today, value: 5, invested: 4, realized: 12.5 }).at(-1)?.realized).toBe(12.5);
    expect(withLiveMonth(pts, { today, value: 1, invested: 1, realized: null })[0].realized).toBe(900.4);
  });

  test('unrealized uses exact decimals', () => {
    const out = withLiveMonth([pt('2026-11', 1, 1, 0, true)], { today, value: 0.3, invested: 0.1 });
    expect(out[0].unrealized).toBe(0.2);
  });

  test('adds the current month when no snapshot exists for it yet', () => {
    const out = withLiveMonth([pt('2026-10', 100, 90)], { today: '2026-11-01', value: 120, invested: 95 });
    expect(out.map((p) => [p.month, p.label, p.title, p.live, p.value, p.invested, p.unrealized, p.realized])).toEqual([
      ['2026-10', '10', '2026-10', false, 100, 90, 10, 0],
      ['2026-11', 'Nov', 'November 2026 so far', true, 120, 95, 25, 0],
    ]);
  });

  test('an added 13th month gives every tick its year (valueSeries rule for more than 12 months)', () => {
    const MON = ['Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct'];
    const months = ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];
    const twelve = months.map((m, i) => ({ ...pt(m, 1, 1), label: MON[i], tick: MON[i] }));
    const out = withLiveMonth(twelve, { today, value: 1, invested: 1 });
    expect(out.map((p) => p.tick)).toEqual([...months.map((m, i) => `${MON[i]} ${m.slice(2, 4)}`), 'Nov 26']);
    expect(withLiveMonth(twelve.slice(1), { today, value: 1, invested: 1 }).at(-1)?.tick).toBe('Nov'); // 12 bars: no year
  });

  test('everything sold this month before a snapshot exists: the month still shows its realized', () => {
    const out = withLiveMonth([pt('2026-10', 100, 90)], { today, value: 0, invested: 0, realized: 7.25 });
    expect(out.at(-1)).toMatchObject({ month: '2026-11', value: 0, invested: 0, realized: 7.25 });
  });

  test('nothing held and no snapshot for the month: no bar is invented', () => {
    const pts = [pt('2026-10', 100, 90)];
    expect(withLiveMonth(pts, { today, value: 0, invested: 0 })).toBe(pts);
    expect(withLiveMonth([], { today, value: 0, invested: 0 })).toEqual([]);
  });

  test('a period that does not contain today is left as stored', () => {
    const pts = [pt('2026-06', 100, 90)];
    expect(withLiveMonth(pts, { today, end: '2026-06-30', value: 500, invested: 400 })).toBe(pts);
    expect(withLiveMonth([], { today, start: '2026-12-01', end: '2027-01-31', value: 500, invested: 400 })).toEqual([]);
  });
});

describe('dividendsByMonth', () => {
  test('sums net amounts per payment month with exact decimals', () => {
    const rows = [
      { payment_date: '2026-10-03', net_amount: '1000.10' },
      { payment_date: '2026-10-28', net_amount: '0.20' },
      { payment_date: '2026-11-01', net_amount: '50' },
    ];
    expect(dividendsByMonth(rows)).toEqual({ '2026-10': 1000.3, '2026-11': 50 });
  });
  test('no dividends → empty', () => expect(dividendsByMonth([])).toEqual({}));
});

describe('monthEndBarsFor (the months of a period)', () => {
  const snap = (snap_date: string, funds_value: number, stocks_value: number) => ({ snap_date, funds_value, stocks_value, funds_cost: 0, stocks_cost: 0, savings: 0, net_worth: 0 });
  test('last snapshot of each listed month; live month uses live values; empty months skipped', () => {
    const snaps = [snap('2025-07-10', 1, 1), snap('2025-07-31', 100, 50), snap('2025-09-30', 200, 0)];
    const bars = monthEndBarsFor(snaps, { month: '2026-11', funds: 999, stocks: 1 }, ['2025-07', '2025-08', '2025-09']);
    expect(bars.map((b) => [b.key, b.value])).toEqual([['2025-07', 150], ['2025-09', 200]]);
    expect(monthEndBarsFor([], { month: '2026-11', funds: 10, stocks: 5 }, ['2026-11'])[0].value).toBe(15);
  });
});
