// AI insights, step 1: the facts the model is allowed to talk about (src/lib/ai/facts.js). Made-up portfolios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  rs, assetClass, diversificationScore, portfolioFacts, dividendFacts, screenShares, screenFunds, opportunityFacts, boardMap, factsKey,
} from '../../src/lib/ai/facts.js';
import { analysisSections } from '../../src/lib/xyro/context.js';

const board = boardMap([
  { symbol: 'AAA', name: 'Alpha Bank', sector: 'COMMERCIAL BANKS', indices: ['KSE100'], current: 100, pe_ratio: 5, dividend_yield: 9, volume_30d_avg: 900000, change_1y_pct: 20, market_cap: 5e11 },
  { symbol: 'BBB', name: 'Beta Bank', sector: 'COMMERCIAL BANKS', indices: ['KSE100'], current: 50, pe_ratio: 6, dividend_yield: 8, volume_30d_avg: 500000, change_1y_pct: 10 },
  { symbol: 'CCC', name: 'Gamma Cement', sector: 'CEMENT', indices: ['KSE100'], current: 80, pe_ratio: 7, dividend_yield: 6, volume_30d_avg: 400000 },
  { symbol: 'DDD', name: 'Delta Fertilizer', sector: 'FERTILIZER', indices: ['KSE100'], current: 120, pe_ratio: 6, dividend_yield: 11, volume_30d_avg: 300000 },
  { symbol: 'EEE', name: 'Epsilon Fertilizer', sector: 'FERTILIZER', indices: ['KSE100'], current: 60, pe_ratio: 9, dividend_yield: 10, volume_30d_avg: 200000 },
  { symbol: 'FFF', name: 'Phi Fertilizer', sector: 'FERTILIZER', indices: ['KSE100'], current: 40, pe_ratio: 8, dividend_yield: 7, volume_30d_avg: 150000 },
  { symbol: 'GGG', name: 'Thin Volume Power', sector: 'POWER GENERATION & DISTRIBUTION', indices: ['KSE100'], current: 30, pe_ratio: 4, dividend_yield: 15, volume_30d_avg: 5000 },
  { symbol: 'HHH', name: 'Expensive Tech', sector: 'TECHNOLOGY & COMMUNICATION', indices: ['KSE100'], current: 300, pe_ratio: 40, dividend_yield: 1, volume_30d_avg: 900000 },
  { symbol: 'III', name: 'Small Oil', sector: 'OIL & GAS EXPLORATION COMPANIES', indices: ['ALLSHR'], current: 20, pe_ratio: 3, dividend_yield: 12, volume_30d_avg: 900000 },
  { symbol: 'ETF1', name: 'Index ETF', sector: 'EXCHANGE TRADED FUNDS', indices: ['KSE100'], is_etf: true, pe_ratio: 5, dividend_yield: 9, volume_30d_avg: 900000 },
]);

const stocks = [
  { symbol: 'AAA', companyName: 'Alpha Bank', isOpen: true, shares: 600, value: '60000', invested: '50000', unrealized: '10000' },
  { symbol: 'BBB', companyName: 'Beta Bank', isOpen: true, shares: 400, value: '20000', invested: '25000', unrealized: '-5000' },
  { symbol: 'OLD', companyName: 'Sold Out', isOpen: false, shares: 0, value: '0', invested: '0', unrealized: '0' },
];
const funds = [
  { fundName: 'Calm Money Market Fund', amcName: 'Calm AMC', category: 'Money Market', isOpen: true, value: '20000', invested: '19000', unrealized: { gross: '1000' }, return1y: 10.2 },
];

test('rupees are whole and grouped; asset classes come from MUFAP categories', () => {
  assert.equal(rs('1234567.5'), 'Rs 1,234,568');
  assert.equal(rs('-5000'), '-Rs 5,000');
  assert.equal(rs(0), 'Rs 0');
  assert.equal(assetClass('Shariah Compliant Money Market'), 'Fixed income');
  assert.equal(assetClass('Income'), 'Fixed income');
  assert.equal(assetClass('Equity'), 'Equity');
  assert.equal(assetClass('Asset Allocation'), 'Balanced');
  assert.equal(assetClass('Commodities'), 'Commodities');
});

test('diversification score: one holding is concentrated, ten even holdings across six sectors with a balanced mix is 100', () => {
  assert.equal(diversificationScore([1], [1], 1).score, 0);
  const even = Array(10).fill(0.1);
  const six = Array(6).fill(1 / 6);
  const d = diversificationScore(even, six, 0.6);
  assert.equal(d.score, 100);
  assert.equal(d.label, 'Well spread');
  assert.equal(d.effectiveHoldings, 10);
  // All equity loses the mix points.
  assert.equal(diversificationScore(even, six, 1).score, 80);
});

test('portfolio facts: weights, sectors, mix and gains are exact; sold holdings are left out', () => {
  const f = portfolioFacts({ today: '2026-12-02', stocks, funds, board });
  assert.equal(f.totals.investments, 'Rs 100,000');
  assert.equal(f.totals.sharesPct, 80);
  assert.equal(f.totals.mutualFundsPct, 20);
  assert.equal(f.totals.unrealizedGain, 'Rs 6,000');
  assert.equal(f.diversification.holdings, 3);
  assert.deepEqual(f.diversification.largestHolding, { name: 'AAA', weightPct: 60 });
  assert.equal(f.diversification.largestSector.name, 'Commercial Banks');
  assert.equal(f.diversification.largestSector.weightPct, 80);
  assert.equal(f.diversification.equityPct, 80);
  assert.equal(f.diversification.fixedIncomePct, 20);
  assert.deepEqual(f.holdings.map((h) => h.symbol ?? h.name), ['AAA', 'BBB', 'Calm Money Market Fund']);
  assert.equal(f.holdings[1].unrealizedPct, -20);
  assert.equal(f.holdings[0].dividendYieldPct, 9);
  assert.equal(portfolioFacts({ today: '2026-12-02', stocks: [], funds: [], board }), null);
});

test('share screen: KSE-100 only, P/E and yield in range, enough volume, not held, new sectors, two per sector', () => {
  const picks = screenShares(board, { heldSymbols: new Set(['AAA', 'BBB']), heldSectors: new Set(['Commercial Banks']) });
  assert.deepEqual(picks.map((p) => p.symbol), ['DDD', 'EEE', 'CCC']);
  // GGG: thin volume; HHH: P/E 40; III: not KSE-100; ETF1: an ETF; FFF: third fertilizer.
  assert.equal(picks[0].sector, 'Fertilizer');
  assert.equal(picks[0].marketCapBn, null);
});

test('fund screen: only asset classes not held, best 1-year return first', () => {
  const mufap = [
    { fund_name: 'MM One', amc: 'X', category: 'Money Market', sector: 'Open-End Funds', returns: { d365: 10, ytd: 9 } },
    { fund_name: 'Eq One', amc: 'Y', category: 'Equity', sector: 'Open-End Funds', returns: { d365: 40, ytd: 30 } },
    { fund_name: 'Eq Two', amc: 'Z', category: 'Equity', sector: 'Open-End Funds', returns: { d365: 55, ytd: 31 } },
    { fund_name: 'Eq VPS', amc: 'Z', category: 'Equity', sector: 'Voluntary Pension Funds', returns: { d365: 90 } },
    { fund_name: 'Bal One', amc: 'W', category: 'Asset Allocation', sector: 'Open-End Funds', returns: { d365: 20 } },
    { fund_name: 'No Return', amc: 'W', category: 'Asset Allocation', sector: 'Open-End Funds', returns: { d365: null } },
  ];
  const out = screenFunds(mufap, { heldClasses: new Set(['Equity', 'Fixed income']) });
  assert.deepEqual(out.map((f) => f.name), ['Bal One']);
  const all = screenFunds(mufap, { heldClasses: new Set() });
  assert.deepEqual(all.map((f) => f.name), ['MM One', 'Eq Two', 'Eq One', 'Bal One']);
});

test('opportunity facts list held sectors and screened ideas', () => {
  const o = opportunityFacts({ today: '2026-12-02', stocks, funds, board, mufap: [] });
  assert.deepEqual(o.yourSectors, ['Commercial Banks']);
  assert.ok(o.candidates.every((c) => c.sector !== 'Commercial Banks'));
});

test('dividend facts: upcoming net, the last 12 months by stock, yield on cost', () => {
  const upcoming = [{
    symbol: 'AAA', shares: '600', dps: '5.00', gross: '3000', tax: '450', tax_rate: '0.15', net: '2550',
    announcement: { dividend_type: 'interim', interim_no: 2, book_closure_from: '2026-12-10', book_closure_to: '2026-12-12', last_cum_date: '2026-12-08', ex_date: '2026-12-09', expected_pay_by: '2026-12-24' },
  }];
  const received = [
    { symbol: 'AAA', payment_date: '2026-06-20', net_amount: '2000' },
    { symbol: 'AAA', payment_date: '2025-11-01', net_amount: '999' }, // more than a year ago
    { symbol: 'BBB', payment_date: '2026-09-15', net_amount: '500' },
  ];
  const f = dividendFacts({ today: '2026-12-02', upcoming, received, stocks, board });
  assert.equal(f.expectedNet, 'Rs 2,550');
  assert.equal(f.upcoming[0].type, '2nd interim');
  assert.equal(f.upcoming[0].perShare, 'Rs 5.00');
  assert.equal(f.upcoming[0].taxRatePct, 15);
  assert.equal(f.upcoming[0].lastDayToHold, '2026-12-08');
  assert.equal(f.last12Months.net, 'Rs 2,500');
  assert.equal(f.last12Months.payments, 2);
  assert.deepEqual(f.last12Months.byStock.map((x) => [x.symbol, x.sharePct]), [['AAA', 80], ['BBB', 20]]);
  assert.equal(f.yields.find((y) => y.symbol === 'AAA').yieldOnCostPct, 4);
});

test('the chat gets the same computed mix and dividends as plain lines', () => {
  const portfolio = portfolioFacts({ today: '2026-12-02', stocks, funds, board });
  const lines = analysisSections({ portfolio, dividends: null }).join('\n');
  assert.match(lines, /Diversification score \d+\/100/);
  assert.match(lines, /AAA \| Commercial Banks \| 60 \| 20 \| 9 \| 5 \| 20/);
  assert.equal(analysisSections(null).length, 0);
  assert.equal(factsKey({ a: 1 }), factsKey({ a: 1 }));
  assert.notEqual(factsKey({ a: 1 }), factsKey({ a: 2 }));
});
