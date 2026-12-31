/** Rules every fund price passes before it is saved, whichever source it came from (refresh-prices, price-email). */
const DAY = 86_400_000;

export const isMoneyMarket = (category, name = '') => /money market|cash|liquid/i.test(`${category ?? ''} ${name ?? ''}`);

/**
 * Could this be the fund's next price? `last`: { price, date } on file. A money-market fund earns about 0.03% a day, so
 * it may rise at most 0.3% + 0.08% per day passed (an offer price is 1-3.5% above) and fall 5% (a payout); others 15%.
 */
export function plausibleNav(price, date, last, category, name = '') {
  if (!(last?.price > 0)) return true;
  const change = price / last.price - 1;
  if (!isMoneyMarket(category, name)) return Math.abs(change) <= 0.15;
  const days = last.date ? Math.max(1, Math.round((Date.parse(date) - Date.parse(last.date)) / DAY)) : 10;
  return change >= -0.05 && change <= 0.003 + 0.0008 * days;
}
