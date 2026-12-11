/**
 * What each receipt says, in the owner's order (2026-12-11): one short list, no group headings, so every receipt
 * fits the phone screen without scrolling ("I hate scrolling").
 *   PSX trade:  Trade date, Price, Shares, Trade value, Charges (combined, when any), Net paid / received (bold, last).
 *   Fund entry: Date, Units, NAV, Gross (when deductions follow), CGT / load / other with a value, Net or Amount (bold, last).
 *   Dividend:   Shares, Per share, Gross, Tax / zakat with a value, Net received (bold), then Payment date, Warrant no.,
 *               CDC account.
 * Values arrive as strings or numbers and are handled with decimal.js (never JS floats for money). Pure: tested in
 * __tests__.
 */
import Decimal from 'decimal.js';

export type ReceiptRow = { label: string; value: string; strong?: boolean };
export type ReceiptSection = { title?: string; rows: ReceiptRow[] };
export type Fmt = { money: (v: string, decimals: number) => string; units: (v: string) => string; date: (iso: string) => string };

type Num = string | number | null | undefined;
const dec = (v: Num): Decimal | null => {
  if (v === null || v === undefined || v === '') return null;
  try { const d = new Decimal(String(v)); return d.isFinite() ? d : null; } catch { return null; }
};
/** A figure that would print as something other than 0.00. */
const shows = (d: Decimal | null): d is Decimal => !!d && !d.abs().toDecimalPlaces(2).isZero();
const rs = (f: Fmt, d: Decimal) => f.money(d.toFixed(2), 2);
/** Prices keep their own precision: 2 decimals, up to 4 when the price has them (PSX ticks, NAVs). */
const price = (f: Fmt, d: Decimal, min = 2) => f.money(d.toString(), Math.max(min, Math.min(4, d.decimalPlaces())));

export type TradeInput = { type: 'buy' | 'sell'; quantity: Num; price: Num; fee?: Num; date: string };

export function tradeSections(t: TradeInput, f: Fmt): { sections: ReceiptSection[]; net: Decimal } {
  const buy = t.type === 'buy';
  const qty = dec(t.quantity) ?? new Decimal(0);
  const px = dec(t.price) ?? new Decimal(0);
  const value = qty.times(px);
  const fee = (dec(t.fee) ?? new Decimal(0)).abs();
  const net = buy ? value.plus(fee) : value.minus(fee);
  return {
    net,
    sections: [{ rows: [
      { label: 'Trade date', value: f.date(t.date) },
      { label: 'Price', value: price(f, px) },
      { label: 'Shares', value: f.units(qty.toString()) },
      { label: 'Trade value', value: rs(f, value) },
      ...(shows(fee) ? [{ label: 'Charges', value: `${buy ? '+' : '−'}${rs(f, fee)}` }] : []),
      { label: buy ? 'Net paid' : 'Net received', value: rs(f, net), strong: true },
    ] }],
  };
}

export type FundInput = {
  units: Num; nav: Num; gross: Num; net: Num; date: string;
  /** Statement deductions on this entry, by kind (already summed, positive). */
  cgt?: Num; cgtRefund?: Num; load?: Num; other?: Num;
};

export function fundSections(e: FundInput, f: Fmt): ReceiptSection[] {
  const signed = dec(e.units) ?? new Decimal(0);
  const nav = dec(e.nav);
  const gross = dec(e.gross);
  const net = dec(e.net);
  const amount = gross ?? net;
  const showNet = !!net && !!gross && !net.eq(gross);
  const minus = (label: string, v: Num) => (shows(dec(v)) ? [{ label, value: `−${rs(f, dec(v)!.abs())}` }] : []);
  return [{ rows: [
    { label: 'Date', value: f.date(e.date) },
    { label: 'Units', value: f.units(signed.abs().toString()) },
    ...(nav ? [{ label: 'NAV', value: price(f, nav, 4) }] : []),
    ...(amount && showNet ? [{ label: 'Gross amount', value: rs(f, amount.abs()) }] : []),
    ...minus('CGT withheld', e.cgt),
    ...minus('Load', e.load),
    ...minus('Other deductions', e.other),
    ...(shows(dec(e.cgtRefund)) ? [{ label: 'CGT refunded', value: `+${rs(f, dec(e.cgtRefund)!.abs())}` }] : []),
    ...(showNet ? [{ label: signed.lt(0) ? 'Net received' : 'Net invested', value: rs(f, net!.abs()), strong: true }]
      : amount ? [{ label: 'Amount', value: rs(f, amount.abs()), strong: true }] : []),
  ] }];
}

export type DividendInput = {
  shares: Num; dps?: Num; gross: Num; tax: Num; jhTax?: Num; zakat?: Num; net: Num; paymentDate: string;
  warrantNo?: string | null; account?: string | null;
};

export function dividendSections(d: DividendInput, f: Fmt): ReceiptSection[] {
  const shares = dec(d.shares) ?? new Decimal(0);
  const gross = dec(d.gross) ?? new Decimal(0);
  const tax = (dec(d.tax) ?? new Decimal(0)).plus(dec(d.jhTax) ?? 0);
  const zakat = dec(d.zakat);
  // The per-share figure as typed, or gross ÷ shares for statement imports and older rows.
  const dps = (dec(d.dps) ?? (shares.gt(0) ? gross.dividedBy(shares) : null))?.toDecimalPlaces(4) ?? null;
  const rate = gross.gt(0) && shows(tax) ? tax.dividedBy(gross).times(100).toDecimalPlaces(1) : null;
  return [{ rows: [
    { label: 'Shares', value: f.units(shares.toString()) },
    ...(dps ? [{ label: 'Per share', value: price(f, dps) }] : []),
    { label: 'Gross dividend', value: rs(f, gross) },
    ...(shows(tax) ? [{ label: `Tax withheld${rate ? ` (${rate.toString()}%)` : ''}`, value: `−${rs(f, tax.abs())}` }] : []),
    ...(shows(zakat) ? [{ label: 'Zakat', value: `−${rs(f, zakat.abs())}` }] : []),
    { label: 'Net received', value: rs(f, dec(d.net) ?? new Decimal(0)), strong: true },
    { label: 'Payment date', value: f.date(d.paymentDate) },
    ...(d.warrantNo ? [{ label: 'Warrant no.', value: d.warrantNo }] : []),
    ...(d.account ? [{ label: 'CDC account', value: d.account }] : []),
  ] }];
}
