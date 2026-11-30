/**
 * A fund's own performance — the fund's NAV, not your holding — over 1 day, month to date and fiscal year to date, by
 * MUFAP's "Guidelines for Calculation of Return" (mufap.com.pk, MUFAP_Return_Methodology):
 *
 *   absolute return     (current NAV − starting NAV) ÷ starting NAV
 *   annualized return   absolute × 365 ÷ n,  n = days since the starting NAV  (simple, not compounded)
 *   starting NAV        the NAV at the start of the period: the day before (1 day), the previous month's last day
 *                       (MTD), 30 June (fiscal YTD) — e.g. July–December runs 30 Jun → 31 Dec, n = 184
 *   basis               money-market, income, aggressive-income and debt funds are annualized; equity, balanced,
 *                       asset-allocation, fund-of-funds, index and the like are absolute
 *
 * Money-market funds price every calendar day and book weekend income unevenly, so a Friday → Monday change is NOT a
 * one-day return (owner, 2026-11-30: it read higher than the declared return). Hence:
 *   1. MUFAP's published figure (the official, payout-adjusted one) leads for the current period — the day, month
 *      and fiscal year of the latest NAV; last month's MTD or last year's YTD is never shown as this one's.
 *   2. Ours, from the NAVs the app holds, is used only for a later day or when MUFAP has nothing for the current
 *      period (unreachable, late). Our 1 day needs two consecutive calendar days (equity funds may span a weekend: a
 *      share price does not move while the market is shut); MTD and YTD start at the NAV of the period's start day —
 *      exactly that day for an annualized fund, else no figure; an equity fund may use the last within a week.
 *   3. A window with a one-day fall > 0.30% in an annualized fund holds a payout: no price-only figure is shown.
 *   4. Nothing older than a week is shown; NAVs dated after today (published a day ahead) are left out.
 * All arithmetic in exact decimals.
 */
import Decimal from 'decimal.js';

const DAY_MS = 86_400_000;
/** A fallback MTD/YTD start NAV may be at most this many days before the period's start. */
const BASE_SLACK_DAYS = 7;
/** Neither our NAVs nor MUFAP's figures are current once older than this (Eid holidays run ~5 days). */
const STALE_DAYS = 7;
/** A one-day fall larger than this, in an annualized-basis fund, is a distribution or a NAV reset. */
const ANNUALIZED_DROP = new Decimal('-0.003');
/** Our figure on MUFAP's own dates matches it within this many pp, plus what 4-dp NAV rounding can move it. */
const AGREE_PP = { annualized: 0.1, absolute: 0.02 };
const NAV_HALF_TICK = new Decimal('0.00005');

const RANK = { mufap: 2, statement: 1 };
const KEYS = ['day', 'mtd', 'ytd'];
const LABEL = { day: '1 day', mtd: 'Month to date', ytd: 'Year to date' };
const days = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const pct = (d) => Number(d.times(100).toFixed(4));
const fiscalYearOf = (iso) => { const [y, m] = iso.split('-').map(Number); return m >= 7 ? y : y - 1; };
const weekend = (iso) => [0, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay());
/** Every day strictly between a and b is a Saturday or Sunday (Fri → Mon). */
const onlyWeekendBetween = (a, b) => { for (let d = addDays(a, 1); d < b; d = addDays(d, 1)) if (!weekend(d)) return false; return true; };

/** MUFAP's starting date for a period ending on `asOf`. */
export function periodStart(key, asOf) {
  if (key === 'day') return addDays(asOf, -1);
  if (key === 'mtd') return addDays(`${asOf.slice(0, 7)}-01`, -1);
  return `${fiscalYearOf(asOf)}-06-30`;
}

/** money market, income, fixed return, debt, cash → annualized; anything else → absolute. */
export function basisOfCategory(category) {
  return /money\s*market|income|fixed\s*(rate|return)|debt|cash|sovereign|treasury|government\s*securities/i.test(String(category ?? ''))
    ? 'annualized' : 'absolute';
}

/**
 * One NAV per date for a fund, oldest first. Same precedence as the profit engine's price book: on one date the
 * MUFAP price wins over a statement's, which wins over others (they agree in practice).
 * A fund with a load has a repurchase price below its NAV: when the app holds both kinds for one date and they differ,
 * only the kind of the latest price is used, so the load is never counted as performance.
 * prices: [{ fund_id, date, price, source, kind? }]
 */
export function navSeries(prices, fundId) {
  let own = (prices ?? []).filter((p) => p.fund_id === fundId && p.date && Number(p.price) > 0)
    .map((p) => ({ ...p, date: String(p.date).slice(0, 10) }));
  const kinds = new Map();   // date → kind → price
  for (const p of own) {
    if (!p.kind) continue;
    const m = kinds.get(p.date) ?? new Map();
    m.set(p.kind, new Decimal(String(p.price)).toString());
    kinds.set(p.date, m);
  }
  if ([...kinds.values()].some((m) => m.size > 1 && new Set(m.values()).size > 1)) {
    const latest = own.reduce((a, b) => (b.date > a.date ? b : a));
    own = own.filter((p) => p.kind === latest.kind);
  }
  const byDate = new Map();
  for (const p of own) {
    const cur = byDate.get(p.date);
    if (!cur || (RANK[p.source] ?? 0) >= (RANK[cur.source] ?? 0)) byDate.set(p.date, { date: p.date, price: new Decimal(String(p.price)), source: p.source });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** The last NAV dated on or before `iso` (and not more than `slack` days before it), or null. */
function navOnOrBefore(series, iso, slack = BASE_SLACK_DAYS) {
  let best = null;
  for (const o of series) { if (o.date <= iso) best = o; else break; }
  return best && days(best.date, iso) <= slack ? best : null;
}

/** start → end NAV: dates, NAVs, absolute and annualized return; payouts and gaps inside it flagged. */
function windowOf(series, start, end, basis) {
  if (!start || !end || end.date <= start.date) return null;
  const n = days(start.date, end.date);
  const abs = end.price.dividedBy(start.price).minus(1);
  let prev = null; let drop = false; let gap = 0;
  for (const o of series) {
    if (o.date > end.date) break;
    if (prev && o.date > start.date) {
      if (o.price.dividedBy(prev.price).minus(1).lt(ANNUALIZED_DROP)) drop = true;
      gap = Math.max(gap, days(prev.date, o.date));
    }
    prev = o;
  }
  return {
    from: start.date, to: end.date, days: n,
    fromNav: Number(start.price), toNav: Number(end.price),
    absolute: pct(abs),
    annualized: basis === 'annualized' ? pct(abs.times(365).dividedBy(n)) : null,
    distribution: basis === 'annualized' && drop,
    sparse: basis === 'annualized' && gap > BASE_SLACK_DAYS,
    roundingPp: pct(NAV_HALF_TICK.times(2).dividedBy(start.price).times(basis === 'annualized' ? new Decimal(365).dividedBy(n) : 1)),
  };
}

/**
 * Our own figure for a period, by MUFAP's method. 1 day: the latest pair of NAVs one calendar day apart (equity funds
 * may span a weekend: a share price does not move while the market is shut). MTD / YTD: the latest NAV against the
 * NAV of the period's start day — for an annualized fund exactly that day (a Friday NAV before a month-end weekend
 * leaves the weekend's unevenly booked income in, the same error as Friday → Monday); an equity fund may use the last
 * NAV within a week before it.
 */
export function ourWindow(series, key, basis) {
  if (!series.length) return null;
  if (key === 'day') {
    const floor = addDays(series.at(-1).date, -STALE_DAYS);
    for (let i = series.length - 1; i > 0 && series[i].date >= floor; i -= 1) {
      const [a, b] = [series[i - 1].date, series[i].date];
      if (days(a, b) === 1 || (basis === 'absolute' && onlyWeekendBetween(a, b))) return windowOf(series, series[i - 1], series[i], basis);
    }
    return null;
  }
  const end = series.at(-1);
  const startIso = periodStart(key, end.date);
  return windowOf(series, navOnOrBefore(series, startIso, basis === 'annualized' ? 0 : BASE_SLACK_DAYS), end, basis);
}

/** Why a row has no figure, or a weaker one — one wording for phone and web. */
export const PERF_NOTES = {
  sparse: 'Few prices in this period: a payout would not show.',
  payout: 'The fund paid out in this period.',
  fixed: 'Fixed NAV: returns are paid as units.',
  stale: 'No recent price.',
};

/**
 * @param {object} a
 * @param {object[]} a.prices   price observations (as the profit engine gets them)
 * @param {string} a.fundId
 * @param {string|null} [a.category]
 * @param {object|null} [a.quote]  MUFAP feed row: { return_basis, returns: { d1, mtd, ytd }, returns_as_of }
 * @param {string|null} [a.today]  ISO date; NAVs dated after it (published a day ahead) are left out
 * @returns {{ basis, latest, stale, fixed, mufap, rows } | null}
 *   rows: [{ key: 'day'|'mtd'|'ytd', label, value (percent; annualized for annualized funds), source: 'mufap'|'ours'|null,
 *            from, to, days, nav: { from, to, absolute } | null (when the app holds both NAVs of the shown window),
 *            mufap (MUFAP's figure, any period), agree (ours on MUFAP's exact dates matches it; null = cannot check),
 *            note: keyof PERF_NOTES | null }]
 */
export function fundPerformance({ prices, fundId, category = null, quote = null, today = null }) {
  const series = navSeries(prices, fundId).filter((o) => !today || o.date <= today);
  const basis = quote?.return_basis === 'annualized' || quote?.return_basis === 'absolute' ? quote.return_basis : basisOfCategory(category);
  const fresh = (iso) => !today || (iso <= today && days(iso, today) <= STALE_DAYS);
  const latest = series.at(-1)?.date ?? null;
  const stale = !!latest && !fresh(latest);
  // A fund that keeps its NAV fixed (daily-dividend plans) shows no return in its price at all. A money-market NAV
  // accrues daily, so two equal prices already say so; an equity fund needs three.
  const fixed = series.length >= (basis === 'annualized' ? 2 : 3) && series.every((o) => o.price.equals(series[0].price));
  const r = quote?.returns ?? null;
  const asOf = r && quote?.returns_as_of ? String(quote.returns_as_of).slice(0, 10) : null;
  const mufap = asOf && fresh(asOf) ? { asOf, day: r.d1 ?? null, mtd: r.mtd ?? null, ytd: r.ytd ?? null } : null;
  if (!latest && !mufap) return null;

  const lead = (w) => (basis === 'annualized' ? w.annualized : w.absolute);
  // The current period is the one the latest NAV is in (MUFAP's when the app holds none recent): last month's MTD or
  // last year's YTD is never shown as this one's.
  const ref = latest && !stale ? latest : mufap?.asOf;
  const current = { day: () => true, mtd: (iso) => iso.slice(0, 7) === ref.slice(0, 7), ytd: (iso) => fiscalYearOf(iso) === fiscalYearOf(ref) };
  const at = (iso) => series.find((o) => o.date === iso) ?? null;
  const rows = KEYS.map((key) => {
    const w = stale || fixed ? null : ourWindow(series, key, basis);
    const ours = w && fresh(w.to) && !w.distribution ? w : null;
    const m = mufap?.[key] ?? null;
    const mNow = m !== null && current[key](mufap.asOf) ? m : null;
    // Official first: MUFAP's figure leads for the current period; ours only for a later day, or when MUFAP has none.
    const later = ours && mNow !== null && key === 'day' && ours.to > mufap.asOf;
    const source = mNow !== null && !later ? 'mufap' : ours ? 'ours' : null;
    // Ours on MUFAP's exact dates, when the app holds both NAVs: a check, and the NAVs to show.
    const exact = m !== null && !fixed ? windowOf(series, at(periodStart(key, mufap.asOf)), at(mufap.asOf), basis) : null;
    const agree = exact && !exact.distribution ? Math.abs(lead(exact) - m) <= AGREE_PP[basis] + exact.roundingPp : null;
    // NAVs beside MUFAP's figure only when they tell the same story (no payout inside, and they agree).
    const shown = source === 'ours' ? ours : source === 'mufap' && exact && !exact.distribution && agree !== false ? exact : null;
    const from = source === 'ours' ? ours.from : source === 'mufap' ? periodStart(key, mufap.asOf) : null;
    const to = source === 'ours' ? ours.to : source === 'mufap' ? mufap.asOf : null;
    return {
      key, label: LABEL[key],
      value: source === 'ours' ? lead(ours) : source === 'mufap' ? mNow : null,
      source, from, to, days: from && to ? days(from, to) : null,
      nav: shown ? { from: shown.fromNav, to: shown.toNav, absolute: shown.absolute } : null,
      mufap: m, agree,
      note: source === 'ours' ? (ours.sparse ? 'sparse' : null)
        : source === null ? (fixed ? 'fixed' : stale ? 'stale' : w?.distribution ? 'payout' : null) : null,
    };
  });
  return { basis, latest, stale, fixed, mufap, rows };
}
