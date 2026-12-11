/** Receipt rows: the owner's order (2026-12-11), one list, values with exact decimals. Made-up figures. */
import { dividendSections, fundSections, tradeSections, type Fmt, type ReceiptSection } from '../sections';

const f: Fmt = {
  money: (v, d) => `Rs ${Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`,
  units: (v) => v,
  date: (iso) => `D${iso}`,
};
const rows = (s: ReceiptSection[]) => { expect(s).toHaveLength(1); return s[0].rows.map((r) => `${r.label}=${r.value}${r.strong ? '!' : ''}`); };

test('PSX sell: trade date, price, shares, value, combined charges, net received last', () => {
  const { sections, net } = tradeSections({ type: 'sell', quantity: '100', price: '252.5', fee: '62.45', date: '2026-11-14' }, f);
  expect(net.toFixed(2)).toBe('25187.55');
  expect(rows(sections)).toEqual(['Trade date=D2026-11-14', 'Price=Rs 252.50', 'Shares=100', 'Trade value=Rs 25,250.00', 'Charges=−Rs 62.45', 'Net received=Rs 25,187.55!']);
});

test('PSX buy: net paid adds the charges; a 3-decimal price keeps them; no charges line when zero', () => {
  const { sections, net } = tradeSections({ type: 'buy', quantity: 10, price: '182.652', fee: '0', date: '2026-06-11' }, f);
  expect(net.toFixed(2)).toBe('1826.52');
  expect(rows(sections)).toEqual(['Trade date=D2026-06-11', 'Price=Rs 182.652', 'Shares=10', 'Trade value=Rs 1,826.52', 'Net paid=Rs 1,826.52!']);
  expect(rows(tradeSections({ type: 'buy', quantity: 1, price: 100, fee: 3, date: '2026-01-02' }, f).sections)).toContain('Charges=+Rs 3.00');
});

test('fund redemption: date, units, NAV, gross, deductions with a value, net received last', () => {
  expect(rows(fundSections({ units: '-943.1234', nav: '53.0158', gross: '50000.00', net: '49250.00', cgt: '750', load: '0', date: '2026-11-10' }, f))).toEqual([
    'Date=D2026-11-10', 'Units=943.1234', 'NAV=Rs 53.0158', 'Gross amount=Rs 50,000.00', 'CGT withheld=−Rs 750.00', 'Net received=Rs 49,250.00!',
  ]);
});

test('fund purchase without deductions: date, units, NAV, amount', () => {
  expect(rows(fundSections({ units: '100', nav: '10.5', gross: '1050', net: '1050', date: '2026-11-10' }, f))).toEqual([
    'Date=D2026-11-10', 'Units=100', 'NAV=Rs 10.5000', 'Amount=Rs 1,050.00!',
  ]);
});

test('dividend: the money to net received (bold), then date, warrant, CDC account', () => {
  expect(rows(dividendSections({ shares: '200', dps: '7', gross: '1400', tax: '210', zakat: '0', net: '1190', paymentDate: '2026-10-02', warrantNo: '000123', account: '1234-5' }, f))).toEqual([
    'Shares=200', 'Per share=Rs 7.00', 'Gross dividend=Rs 1,400.00', 'Tax withheld (15%)=−Rs 210.00', 'Net received=Rs 1,190.00!',
    'Payment date=D2026-10-02', 'Warrant no.=000123', 'CDC account=1234-5',
  ]);
});

test('dividend without tax: no tax row; per share derived from gross ÷ shares', () => {
  const r = rows(dividendSections({ shares: '3', gross: '10', tax: '0', net: '10', paymentDate: '2026-10-02' }, f));
  expect(r.some((x) => x.startsWith('Tax'))).toBe(false);
  expect(r).toContain('Per share=Rs 3.3333');
});
