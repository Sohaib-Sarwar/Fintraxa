/**
 * Pure derivations for the screens. Money figures come from the shared engines (../src/lib, the very files
 * the web runs); this file only arranges them — and where it adds arithmetic (day change, since-last-looked)
 * it uses decimal.js. Covered by src/data/__tests__/selectors.test.ts.
 */
import Decimal from 'decimal.js';
import { staleHoldings, summarize } from './engines';
import type { Board, Dividend, FundPosition, FundsAnalysis, FundsFeed, Ledger, Snapshot, StocksAnalysis, Txn } from './types';

const D = (v: unknown) => new Decimal(String(v ?? 0));
const r2 = (d: Decimal) => Number(d.toFixed(2));
/** '2026-12-28' → '28 Dec' */
const shortDay = (iso: string) => `${Number(iso.slice(8, 10))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(iso.slice(5, 7)) - 1]}`;

export type Price = { fund_id: string; price: string; date: string; source: string; kind: string; fetched_at?: string | null; seen_at?: string | null };

/** Same inputs as the web's buildInputs (useMfPortfolio.js): statement/captured NAVs + MUFAP's latest. */
export function fundInputs(ledger: Ledger, feed: FundsFeed | undefined) {
  const funds = Object.fromEntries(ledger.funds.map((f) => [f.id, f]));
  const amcs = Object.fromEntries(ledger.amcs.map((a) => [a.id, a]));
  const bySlug = Object.fromEntries((feed?.data ?? []).map((f) => [f.slug, f]));
  const prices: Price[] = ledger.navs.map((n) => ({ fund_id: n.fund_id, price: n.price, date: n.nav_date, source: n.source, kind: n.price_kind, fetched_at: n.imported_at ?? null, seen_at: n.last_seen_at ?? null }));
  for (const f of ledger.funds) {
    const m = f.mufap_slug ? bySlug[f.mufap_slug] : null;
    const p = m?.repurchase_price || m?.nav;
    if (m && p && m.validity_date) {
      prices.push({ fund_id: f.id, price: String(p), date: String(m.validity_date).slice(0, 10), source: 'mufap', kind: m.repurchase_price ? 'repurchase' : 'nav', fetched_at: feed?.fetchedAt ?? null });
    }
  }
  return { funds, amcs, prices };
}

/** symbol (upper-cased) → board record (web: marketQueries.stockPriceMap). */
export function stockPriceMap(board: Board | undefined) {
  const map: Record<string, Board['data'][number]> = {};
  for (const s of board?.data ?? []) {
    const k = String(s?.symbol ?? '').toUpperCase();
    if (k) map[k] = s;
  }
  return map;
}

/**
 * Latest NAV move per open fund: units × (latest price − previous price of the same kind).
 * A fund whose two latest prices are of different kinds (statement NAV vs MUFAP repurchase) is skipped,
 * so a change of price basis is never reported as profit.
 */
export function fundDayChanges(positions: FundPosition[], prices: Price[]) {
  const byFund = new Map<string, Price[]>();
  for (const p of prices) {
    const list = byFund.get(p.fund_id) ?? [];
    list.push(p);
    byFund.set(p.fund_id, list);
  }
  const per = new Map<string, { change: number; pct: number | null; date: string; prevDate: string }>();
  let total = new Decimal(0);
  let latest: string | null = null;
  for (const pos of positions) {
    if (!pos.isOpen || !pos.price) continue;
    const list = (byFund.get(pos.fundId) ?? []).filter((p) => p.date <= pos.price!.date);
    // newest observation per date (later entries win, like the engine's priceBook)
    const byDate = new Map<string, Price>();
    for (const p of list.sort((a, b) => a.date.localeCompare(b.date))) byDate.set(p.date, p);
    const dates = [...byDate.keys()].sort();
    if (dates.length < 2) continue;
    const cur = byDate.get(dates[dates.length - 1])!;
    const prev = byDate.get(dates[dates.length - 2])!;
    if (cur.kind !== prev.kind) continue;
    const change = D(cur.price).minus(prev.price).times(pos.units);
    per.set(pos.key, { change: r2(change), pct: D(prev.price).isZero() ? null : Number(D(cur.price).dividedBy(prev.price).minus(1).times(100).toFixed(2)), date: cur.date, prevDate: prev.date });
    total = total.plus(change);
    if (!latest || cur.date > latest) latest = cur.date;
  }
  return { total: r2(total), latestDate: latest, per };
}

export type TodayFigures = {
  worth: number; funds: number; stocks: number;
  change: number | null; changePct: number | null;
  saved: number; invested: number;
  psxAsOf: string | null; navAsOf: string | null;
};

/** Today's hero and supporting figures (plan §5: net worth · today's change · saved this month · invested). */
export function todayFigures(input: {
  funds: FundsAnalysis | null; stocks: StocksAnalysis | null; fundDay: { total: number; latestDate: string | null } | null;
  txns: Txn[]; month: { start: string; end: string }; today: string; boardAsOf: string | null; tracks: { funds: boolean; stocks: boolean };
}): TodayFigures {
  const fv = input.tracks.funds ? input.funds?.totals.value ?? 0 : 0;
  const sv = input.tracks.stocks ? input.stocks?.totals.value ?? 0 : 0;
  const worth = r2(D(fv).plus(sv));
  const sDay = input.tracks.stocks ? input.stocks?.totals.dayChange ?? null : null;
  const fDay = input.tracks.funds ? input.fundDay?.total ?? null : null;
  const change = sDay === null && fDay === null ? null : r2(D(sDay ?? 0).plus(fDay ?? 0));
  const base = change === null ? null : D(worth).minus(change);
  const changePct = change === null || !base || base.lte(0) ? null : Number(D(change).dividedBy(base).times(100).toFixed(2));
  const month = summarize(input.txns, input.month, input.today);
  const invested = r2(D(input.tracks.funds ? input.funds?.totals.invested ?? 0 : 0).plus(input.tracks.stocks ? input.stocks?.totals.invested ?? 0 : 0));
  return {
    worth, funds: fv, stocks: sv, change, changePct, saved: month.saved, invested,
    psxAsOf: input.boardAsOf ? input.boardAsOf.slice(0, 10) : null,
    navAsOf: input.fundDay?.latestDate ?? null,
  };
}

export type ChartPoint = { date: string; value: number; cost: number };

/** Funds + stocks value per day from server snapshots, with today's live value as the last point. */
export function holdingsPoints(snaps: Snapshot[], live: { date: string; value: number; cost: number } | null, from?: string): ChartPoint[] {
  const pts = snaps
    .filter((s) => !from || s.snap_date >= from)
    .map((s) => ({ date: s.snap_date, value: r2(D(s.funds_value).plus(s.stocks_value)), cost: r2(D(s.funds_cost).plus(s.stocks_cost)) }));
  if (live && live.value > 0) {
    if (pts.length && pts[pts.length - 1].date === live.date) pts[pts.length - 1] = live;
    else if (!pts.length || pts[pts.length - 1].date < live.date) pts.push(live);
  }
  return pts;
}

export type SinceItem = { key: string; text: string; amount: number };

/** "Stocks +Rs 2,140 since Tue 21:40" lines (plan §5). Nothing when under Rs 1 or seen < 30 min ago. */
export function sinceLastLooked(prev: { at: number; stocks: number; funds: number; navDate: string | null } | undefined,
  now: { stocks: number; funds: number; navDate: string | null; at: number }, tracks: { funds: boolean; stocks: boolean }): SinceItem[] {
  if (!prev || now.at - prev.at < 30 * 60_000) return [];
  const out: SinceItem[] = [];
  const s = r2(D(now.stocks).minus(prev.stocks));
  const f = r2(D(now.funds).minus(prev.funds));
  if (tracks.stocks && Math.abs(s) >= 1) out.push({ key: 'stocks', text: 'Stocks', amount: s });
  if (tracks.funds && Math.abs(f) >= 1) out.push({ key: 'funds', text: now.navDate && now.navDate !== prev.navDate ? 'Funds (new NAVs)' : 'Funds', amount: f });
  return out;
}

/** `notice`: the one-line system toast Home shows for it (owner, 2026-12-20: formal, brief, never a card in the page). */
export type NeedsItem = { key: string; title: string; detail: string; notice: string; tone: 'warn' | 'info'; href?: string };

/** The single "Needs you" strip (plan §3.6): at most 3 items, most important first. */
export function needsYou(input: {
  pendingReview: number; funds: FundsAnalysis | null; stocks: StocksAnalysis | null; now?: Date;
  tracks: { funds: boolean; stocks: boolean };
}): NeedsItem[] {
  const items: NeedsItem[] = [];
  if (input.pendingReview > 0) {
    const one = input.pendingReview === 1;
    items.push({
      key: 'review', title: `${input.pendingReview} statement ${one ? 'entry' : 'entries'} to review`, detail: 'Open Imports on the web app to approve or exclude them.',
      notice: `${input.pendingReview} statement ${one ? 'entry is' : 'entries are'} waiting for review on the web app.`, tone: 'info',
    });
  }
  // Only what the user holds, at the price the app values it at; never the state of the whole market list.
  const stale = staleHoldings({
    funds: input.tracks.funds ? input.funds?.positions : [], stocks: input.tracks.stocks ? input.stocks?.positions : [],
  }, input.now ?? new Date());
  if (stale.length) {
    const [first] = stale;
    const one = `${first.name}: last price ${shortDay(first.date)}. Refresh it in Me.`;
    items.push({
      key: `stale-${stale.map((h) => `${h.name}@${h.date}`).join(',')}`, title: stale.length === 1 ? `${first.name} price is out of date` : `${stale.length} holdings have old prices`,
      detail: 'Figures use the last published prices. Refresh in Me › Refresh my prices.',
      notice: stale.length === 1 && one.length <= 80 ? one : `${stale.length} of your holdings ${stale.length === 1 ? 'has an old price' : 'have old prices'}. Refresh in Me.`, tone: 'warn',
    });
  }
  const unpriced = [
    ...(input.tracks.funds ? input.funds?.positions.filter((p) => p.isOpen && p.flags.includes('no_price')).map((p) => p.fundName ?? 'A fund') ?? [] : []),
    ...(input.tracks.stocks ? input.stocks?.positions.filter((p) => p.isOpen && p.value === null).map((p) => p.symbol) ?? [] : []),
  ];
  if (unpriced.length) {
    const names = `${unpriced.slice(0, 2).join(', ')}${unpriced.length > 2 ? ` +${unpriced.length - 2}` : ''}`;
    items.push({
      key: 'unpriced', title: `No price for ${names}`, detail: 'Valued at cost until a price is published.',
      // Android 12+ cuts a text toast at two lines: one name, or just the count.
      notice: unpriced.length === 1 ? `No price for ${unpriced[0]} yet. Valued at cost.` : `${unpriced.length} holdings have no price yet. Valued at cost.`,
      tone: 'warn',
    });
  }
  return items.slice(0, 3);
}

export type MonthFigures = {
  spent: number; earned: number; saved: number; passive: number; transfers: number; count: number;
  vsLast: number | null; categories: { name: string; icon: string | null; amount: number; count: number; share: number }[];
};

/** Money tab hero + supporting figures for one calendar month (summary engine, active income only). */
export function monthFigures(txns: Txn[], month: { start: string; end: string }, prevMonth: { start: string; end: string }, today: string): MonthFigures {
  const s = summarize(txns, month, today);
  // Compare with the same days of last month, so the 13th isn't measured against a whole month.
  const day = Math.min(Number((month.end < today ? month.end : today).slice(8, 10)), Number(prevMonth.end.slice(8, 10)));
  const prevEnd = `${prevMonth.start.slice(0, 8)}${String(day).padStart(2, '0')}`;
  const p = summarize(txns, { start: prevMonth.start, end: month.end < today ? prevMonth.end : prevEnd }, today);
  const vsLast = p.expenses > 0 ? Number(D(s.expenses).minus(p.expenses).dividedBy(p.expenses).times(100).toFixed(1)) : null;
  const total = D(s.expenses);
  return {
    spent: s.expenses, earned: s.active, saved: s.saved, passive: s.passive, transfers: s.transfers, count: s.count, vsLast,
    categories: s.categories.expenses.map((c) => ({ ...c, share: total.isZero() ? 0 : Number(D(c.amount).dividedBy(total).times(100).toFixed(1)) })),
  };
}

/** Transactions grouped by day for section lists, newest first. */
export function byDay<T extends { date: string }>(rows: T[]): { date: string; rows: T[] }[] {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const list = map.get(r.date) ?? [];
    list.push(r);
    map.set(r.date, list);
  }
  return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([date, list]) => ({ date, rows: list }));
}

/** Net amount of a day's rows: credits minus spending (transfers excluded, like the summary engine). */
export function dayNet(rows: Txn[]): number {
  let n = new Decimal(0);
  for (const t of rows) {
    if (t.type === 'credit') n = n.plus(t.amount);
    else if ((t.categories?.kind ?? 'spend') !== 'transfer') n = n.minus(t.amount);
  }
  return r2(n);
}

export type MonthBar = { key: string; label: string; value: number; funds: number; stocks: number };

/**
 * Home "Monthly overview" — the web Home's monthly holdings view: each month's closing value of funds +
 * shares (the month's last daily snapshot); the current month uses today's live figures.
 * Months before tracking began are left out.
 */
export function monthEndBars(snaps: Snapshot[], live: { month: string; funds: number; stocks: number }, n: number): MonthBar[] {
  const months = Array.from({ length: n }, (_, i) => {
    const [y, mo] = live.month.split('-').map(Number);
    const d = new Date(y, mo - 1 - (n - 1 - i), 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  return monthEndBarsFor(snaps, live, months);
}

/**
 * Month-end bars for an explicit list of months (a period's months, e.g. last fiscal year): each month's last
 * snapshot; the live month (if listed) uses today's live values. Months with no snapshot are left out.
 */
export function monthEndBarsFor(snaps: Snapshot[], live: { month: string; funds: number; stocks: number }, months: string[]): MonthBar[] {
  const lastOf = new Map<string, Snapshot>();
  for (const s of snaps) {
    const m = s.snap_date.slice(0, 7);
    const cur = lastOf.get(m);
    if (!cur || s.snap_date > cur.snap_date) lastOf.set(m, s);
  }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const out: MonthBar[] = [];
  for (const key of months) {
    const label = MON[Number(key.slice(5, 7)) - 1];
    if (key === live.month) {
      out.push({ key, label, funds: live.funds, stocks: live.stocks, value: r2(D(live.funds).plus(live.stocks)) });
      continue;
    }
    const s = lastOf.get(key);
    if (!s) continue;
    out.push({ key, label, funds: r2(D(s.funds_value)), stocks: r2(D(s.stocks_value)), value: r2(D(s.funds_value).plus(s.stocks_value)) });
  }
  return out;
}

type LivePoint = { month: string; label: string; title: string; live: boolean; date?: string; value: number; invested: number; unrealized: number; realized: number; tick?: string };

/**
 * Invest tab bars: the current month shows today's live value and invested — the figures on the card above it —
 * not the last stored snapshot (owner, 2026-11-30: "the mutual fund bars don't update to the current value").
 * A snapshot is written nightly and after changes, so between a statement import / NAV update and the next
 * recompute it lags the live analysis; Home's bars already used the live figures (monthEndBarsFor).
 *
 *   points   valueSeries(...) month points for the period, oldest first
 *   live     { today, start/end: the period, value, invested } from the all-time analysis (exact decimals)
 *
 * Only when the period contains today. `realized` (optional): the month's realized profit from the profit engine —
 * the figure Passive income shows — so the hold card matches it before the server's recompute lands; without it the
 * month keeps the snapshots' sum.
 * The current month is added when no snapshot exists for it yet (e.g. the 1st, before the night's run) and
 * something is held; months missing between the last snapshot and now stay missing (not invented as zero).
 */
export function withLiveMonth<P extends LivePoint>(points: P[], live: { today: string; start?: string | null; end?: string | null; value: number; invested: number; realized?: number | null }): P[] {
  if ((live.end && live.end < live.today) || (live.start && live.start > live.today)) return points;
  const month = live.today.slice(0, 7);
  const value = r2(D(live.value));
  const invested = r2(D(live.invested));
  const unrealized = r2(D(live.value).minus(live.invested));
  const i = points.findIndex((p) => p.month === month);
  if (i >= 0) {
    const out = points.slice();
    out[i] = { ...points[i], live: true, date: live.today, value, invested, unrealized, ...(live.realized != null ? { realized: r2(D(live.realized)) } : {}) };
    return out;
  }
  const last = points[points.length - 1];
  // Nothing held and nothing realized this month: no bar is invented. A month that sold everything still shows.
  const realizedNow = live.realized != null && Number(live.realized) !== 0;
  if ((value === 0 && invested === 0 && !realizedNow) || (last && last.month > month)) return points;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MON_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const m = Number(month.slice(5, 7)) - 1;
  // Same shape as valueSeries' periodMeta.
  const point = {
    month, label: MON[m], tick: MON[m], title: `${MON_LONG[m]} ${month.slice(0, 4)} so far`,
    live: true, date: live.today, value, invested, unrealized, realized: live.realized != null ? r2(D(live.realized)) : 0,
  } as P;
  const out = [...points, point];
  // valueSeries' rule: more than 12 months → every tick carries its year ("Nov 26").
  return out.length > 12 ? out.map((p) => ({ ...p, tick: `${p.label} ${p.month.slice(2, 4)}` })) : out;
}

/** Net dividends received per calendar month (payment date), exact decimals: `{ '2026-10': 1234.5 }`. */
export function dividendsByMonth(divs: Pick<Dividend, 'payment_date' | 'net_amount'>[]): Record<string, number> {
  const sums = new Map<string, Decimal>();
  for (const d of divs) {
    if (!d.payment_date) continue;
    const m = d.payment_date.slice(0, 7);
    sums.set(m, (sums.get(m) ?? new Decimal(0)).plus(D(d.net_amount)));
  }
  return Object.fromEntries([...sums].map(([m, v]) => [m, r2(v)]));
}
