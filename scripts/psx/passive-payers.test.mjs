import test from 'node:test';
import assert from 'node:assert/strict';
import Decimal from 'decimal.js';
import { passivePayers } from '../../src/lib/finance/payers.js';

const ev = (o) => ({ id: 'x', date: '2031-10-05', month: '2031-10', source: 'dividends', title: 'AAA', symbol: 'AAA', net: new Decimal(0), ...o });
const events = [
  ev({ symbol: 'AAA', title: 'AAA', net: new Decimal('700') }),
  ev({ symbol: 'AAA', title: 'AAA', net: new Decimal('100') }),
  ev({ symbol: 'BBB', title: 'BBB', net: new Decimal('300') }),
  ev({ source: 'savings', title: 'Test savings', symbol: 'BANKX', net: new Decimal('9000') }),
  ev({ source: 'savings', month: '2032-03', date: '2032-03-31', title: 'Test savings', symbol: 'BANKX', net: new Decimal('1000') }),
  ev({ source: 'other', title: 'Rent', symbol: null, net: new Decimal('5000') }),
];
const funds = [{ key: 'a|f1|', fundName: 'Test Cash Fund', amcCode: 'zzz', amcName: 'Test AMC', sales: [
  { date: '2031-10-20', gain: 1200, cgt: 180 }, { date: '2031-09-02', gain: 50, cgt: 0 }, { date: '2032-08-01', gain: 10, cgt: 0 }] }];

test('per month: each payer once, biggest first; "other" never listed', () => {
  const p = passivePayers('all', events, funds)['2031-10'];
  assert.deepEqual(p.map((x) => [x.label, x.net, x.kind]), [['Test savings', 9000, 'bank'], ['Test Cash Fund', 1020, 'fund'], ['AAA', 800, 'stock'], ['BBB', 300, 'stock']]);
  assert.equal(p[1].amcCode, 'zzz');
});

test('one source only', () => {
  assert.deepEqual(passivePayers('dividends', events, funds)['2031-10'].map((x) => x.label), ['AAA', 'BBB']);
  assert.deepEqual(passivePayers('mutual_funds', events, funds)['2031-09'].map((x) => x.net), [50]);
  assert.equal(passivePayers('savings', events, funds)['2031-09'], undefined);
});

test('by fiscal year (Jul–Jun), keyed like passiveByFiscalYear points', () => {
  const fy = passivePayers('savings', events, null, { by: 'fiscal_year' });
  assert.deepEqual(Object.keys(fy), ['2031-07']);
  assert.equal(fy['2031-07'][0].net, 10000);
  const mf = passivePayers('mutual_funds', events, funds, { by: 'fiscal_year' });
  assert.deepEqual(Object.keys(mf).sort(), ['2031-07', '2032-07']);   // Sep and Oct 2031 are FY 2031-32
  assert.equal(mf['2031-07'][0].net, 1070);
});
