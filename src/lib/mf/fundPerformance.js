/**
 * A fund's own performance — the fund's NAV, not your holding — for the latest day, month to date and fiscal year to
 * date (since 1 July), computed from the NAVs the app already has (statement prices, the AMC's own price page,
 * MUFAP captures and price refreshes), so it does not depend on MUFAP being reachable (owner, 2026-11-30). MUFAP's
 * published returns, when the feed has them, are shown beside it as an independent check.
 *
 * Conventions (MUFAP's):
 *   absolute return     NAV_end ÷ NAV_start − 1
 *   annualized return   absolute × 365 ÷ calendar days between the two NAVs  (simple, not compounded)
 *   basis               money-market, income, fixed-return and debt funds report ANNUALIZED returns; equity, balanced,
 *                       asset-allocation, fund-of-funds and the like report ABSOLUTE returns (annualizing a day of an
 *                       equity fund would mislead, so it is not shown)
 *   Today               the latest NAV against the one before it
 *   MTD                 against the last NAV on or before the previous month's last day
 *   YTD                 against the last NAV on or before 30 June (Pakistan's fiscal year)
 *
 * A fund's NAV falls when it pays a distribution (most money-market funds in June). A window that holds a fall no
 * annualized fund makes in the ordinary way (> 0.30% in a day) is marked `distribution` and is not used as the
 * headline: MUFAP's figure, which adjusts for the payout, is shown instead (or nothing, when it is not available).
 * Ours also gives way to MUFAP when the app's prices inside the window are more than a week apart (a payout in a gap
 * cannot be seen), when MUFAP disagrees on exactly the same window, or when the fund keeps a fixed NAV (it pays its
 * return as units). MUFAP's figure is used only for the period our latest price belongs to, and neither is used once
 * more than a week old (owner, 2026-11-30, after QA). All arithmetic in exact decimals.
 */
import Decimal from 'decimal.js';

const DAY_MS = 86_400_000;
/** A start NAV must be at most this many days before the period's start (weekends, holidays). */
const BASE_SLACK_DAYS = 7;
/** A one-day fall larger than this, in an annualized-basis fund, is a distribution or a NAV reset. */
const ANNUALIZED_DROP = new Decimal('-0.003');
/**
 * MUFAP and our figure agree when within this many percentage points, plus what 4-dp NAV rounding alone can move the
 * figure. They are compared only when both start from the same NAV date: MUFAP's 1-day return starts the calendar day
 * before (funds that price at weekends), MTD at the previous month's last day, YTD at 30 June; ours starts at the last
 * NAV we hold on or before it, which on a Monday is often Friday's — a different window, equally correct.
 */
const AGREE_PP = { annualized: 0.1, absolute: 0.02 };
/** Neither our latest NAV nor MUFAP's figures are current once older than this (Eid holidays run ~5 days). */
const STALE_DAYS = 7;
/** Half a unit in the 4th decimal: how far a published NAV can sit from the true one. */
const NAV_HALF_TICK = new Decimal('0.00005');

const RANK = { mufap: 2, statement: 1 };
const days = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const pct = (d) => Number(d.times(100).toFixed(4));
const fiscalYearOf = (iso) => { const [y, m] = iso.split('-').map(Number); return m >= 7 ? y : y - 1; };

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
  const loaded = [...kinds.values()].some((m) => m.size > 1 && new Set(m.values()).size > 1);
  if (loaded) {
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

/** Inside (from, to]: did the NAV fall unnaturally on any step, and what is the widest gap between two NAVs held? */
function scan(series, from, to) {
  let prev = null; let drop = false; let gap = 0;
  for (const o of series) {
    if (o.date > to) break;
    if (prev && o.date > from) {
      if (o.price.dividedBy(prev.price).minus(1).lt(ANNUALIZED_DROP)) drop = true;
      gap = Math.max(gap, days(prev.date, o.date));
    }
    prev = o;
  }
  return { drop, gap };
}

function windowOf(series, start, end, basis) {
  if (!start || !end || end.date <= start.date) return null;
  const d = days(start.date, end.date);
  const abs = end.price.dividedBy(start.price).minus(1);
  const { drop, gap } = scan(series, start.date, end.date);
  const scale = basis === 'annualized' ? new Decimal(365).dividedBy(d) : new Decimal(1);
  return {
    from: start.date, to: end.date, days: d,
    fromNav: Number(start.price), toNav: Number(end.price),
    absolute: pct(abs),
    annualized: basis === 'annualized' ? pct(abs.times(365).dividedBy(d)) : null,
    distribution: basis === 'annualized' && drop,
    // A payout inside a gap of more than a week would not show as a one-day fall.
    sparse: basis === 'annualized' && gap > BASE_SLACK_DAYS,
    // How far 4-dp rounding of the two NAVs alone can move the lead figure, in percentage points.
    roundingPp: pct(NAV_HALF_TICK.times(2).dividedBy(start.price).times(scale)),
  };
}

/**
 * Returns from our own NAVs as at the latest NAV (or `asOf`, to compare with MUFAP on its date).
 * @returns {{ asOf: string, day, mtd, ytd } | null}
 *   each window: { from, to, days, fromNav, toNav, absolute, annualized, distribution, sparse, roundingPp } | null
 */
export function navReturns(series, { basis, asOf } = {}) {
  const upTo = asOf ? series.filter((o) => o.date <= asOf) : series;
  const end = upTo.at(-1);
  if (!end) return null;
  if (asOf && end.date !== asOf) return null;   // no NAV on that exact day: nothing to compare
  const prev = upTo.at(-2) ?? null;
  const monthStart = `${end.date.slice(0, 7)}-01`;
  const fyStart = `${fiscalYearOf(end.date)}-07-01`;
  return {
    asOf: end.date,
    day: prev && days(prev.date, end.date) <= BASE_SLACK_DAYS ? windowOf(series, prev, end, basis) : null,
    mtd: windowOf(series, navOnOrBefore(upTo, addDays(monthStart, -1)), end, basis),
    ytd: windowOf(series, navOnOrBefore(upTo, addDays(fyStart, -1)), end, basis),
  };
}

/** Why a row leads with what it does — one wording for phone and web. */
export const PERF_NOTES = {
  'no-start': 'Shown from MUFAP: the app has no price for the start of this period.',
  distribution: "The NAV fell more than 0.30% in one day in this period — usually a payout — so MUFAP's payout-adjusted figure is shown.",
  'distribution-none': 'The NAV fell more than 0.30% in one day in this period — usually a payout — so a price-only return is not shown.',
  differs: "On the same dates the price-only return differs from MUFAP's — usually a payout — so MUFAP's figure is shown.",
  sparse: "The app has few prices between these dates, so a payout in between could not be seen; MUFAP's figure is shown.",
  'sparse-ours': 'The app has few prices between these dates; a payout in between would not show here.',
  fixed: 'This fund keeps its NAV fixed and pays its return as new units, so its price shows no return.',
  stale: "The app's latest price for this fund is more than a week old.",
};

/**
 * Everything the screens show: our figures, MUFAP's, and whether they agree.
 * @param {object} a
 * @param {object[]} a.prices   price observations (as the profit engine gets them)
 * @param {string} a.fundId
 * @param {string|null} [a.category]
 * @param {object|null} [a.quote]  MUFAP feed row: { return_basis, returns: { d1, mtd, ytd }, returns_as_of }
 * @param {string|null} [a.today]  ISO date; NAVs dated after it (published a day ahead) are left out
 * @returns {{ basis, latest, stale, fixed, ours, mufap, rows } | null}
 *   rows: [{ key: 'day'|'mtd'|'ytd', label, ours: window|null, mufap: number|null, value: number|null,
 *            source: 'ours'|'mufap'|null, agree: boolean|null (null = not comparable: different window, or missing),
 *            note: keyof PERF_NOTES | null }]
 *   value is the figure to lead with (annualized for annualized-basis funds, else absolute), in percent.
 */
export function fundPerformance({ prices, fundId, category = null, quote = null, today = null }) {
  // NAVs dated after today are tomorrow's (AMCs publish the next day's price the evening before; MUFAP dates them
  // forward). Performance is as at today: otherwise tonight's "month to date" would already be next month's.
  const series = navSeries(prices, fundId).filter((o) => !today || o.date <= today);
  const basis = quote?.return_basis === 'annualized' || quote?.return_basis === 'absolute' ? quote.return_basis : basisOfCategory(category);
  const all = navReturns(series, { basis });
  const fresh = (iso) => !today || (iso <= today && days(iso, today) <= STALE_DAYS);
  const stale = !!all && !fresh(all.asOf);
  const ours = all && !stale ? all : null;
  // A fund that keeps its NAV fixed (daily-dividend plans) shows no return in its price at all.
  const fixed = series.length >= 3 && series.every((o) => o.price.equals(series[0].price));

  const r = quote?.returns ?? null;
  const asOf = r && quote?.returns_as_of ? String(quote.returns_as_of).slice(0, 10) : null;
  const mufap = asOf && fresh(asOf) ? { asOf, day: r.d1 ?? null, mtd: r.mtd ?? null, ytd: r.ytd ?? null } : null;
  if (!all && !mufap) return null;

  // MUFAP's figure belongs to its own date: it stands in only for the period our latest price is in.
  const ref = ours?.asOf ?? mufap?.asOf;
  const samePeriod = mufap ? {
    day: mufap.asOf === ref,
    mtd: mufap.asOf.slice(0, 7) === ref.slice(0, 7),
    ytd: fiscalYearOf(mufap.asOf) === fiscalYearOf(ref),
  } : {};
  // Compare like with like: our figure as at MUFAP's date, from the same start date MUFAP uses.
  const check = mufap ? navReturns(series, { basis, asOf: mufap.asOf }) : null;
  const mufapStart = mufap ? {
    day: addDays(mufap.asOf, -1),
    mtd: addDays(`${mufap.asOf.slice(0, 7)}-01`, -1),
    ytd: `${fiscalYearOf(mufap.asOf)}-06-30`,
  } : {};

  const LABEL = { day: 'Today', mtd: 'Month to date', ytd: 'Year to date' };
  const lead = (w) => (w ? (basis === 'annualized' ? w.annualized : w.absolute) : null);
  const rows = ['day', 'mtd', 'ytd'].map((key) => {
    const w = ours?.[key] ?? null;
    const mRaw = mufap?.[key] ?? null;
    const m = mRaw !== null && samePeriod[key] ? mRaw : null;
    const c = check?.[key] ?? null;
    const comparable = !fixed && c && !c.distribution && mRaw !== null && lead(c) !== null && c.from === mufapStart[key];
    const agree = comparable ? Math.abs(lead(c) - mRaw) <= AGREE_PP[basis] + c.roundingPp : null;
    // A verdict on exactly our window: disagreeing replaces ours; agreeing covers gaps in our prices.
    const sameWindow = !!w && !!c && c.from === w.from && c.to === w.to;
    const differs = agree === false && sameWindow;
    const verified = agree === true && sameWindow;
    const oursOk = !!w && !w.distribution && !fixed && !differs;
    let source = null;
    let note = null;
    if (oursOk && (!w.sparse || verified || m === null)) {
      source = 'ours';
      note = w.sparse && !verified ? 'sparse-ours' : null;
    } else if (m !== null) {
      source = 'mufap';
      note = fixed ? 'fixed' : !w ? (stale ? 'stale' : 'no-start') : w.distribution ? 'distribution' : differs ? 'differs' : 'sparse';
    } else {
      note = fixed ? 'fixed' : w?.distribution ? 'distribution-none' : stale ? 'stale' : null;
    }
    return {
      key, label: LABEL[key], ours: w, mufap: mRaw, agree,
      value: source === 'ours' ? lead(w) : source === 'mufap' ? m : null,
      source, note,
    };
  });
  return { basis, latest: all?.asOf ?? null, stale, fixed, ours, mufap, rows };
}
