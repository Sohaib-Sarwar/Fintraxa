/**
 * portfolio-snapshot: compute and store daily snapshots for one user or all.
 *
 * Inputs come straight from the user's own rows (service role, always filtered
 * by user_id) and the captured prices; the maths is engine/build.js, a copy of
 * the app's src/lib/snapshots/build.js (kept identical by a test).
 */
import { buildSnapshots, firstActivity, SNAPSHOT_VERSION } from './engine/build.js';

const MAX_DAYS = 3 * 366;   // backfill cap per run
const SAVE_ROWS = 2000;     // holding rows per snapshot_save call (whole days, so each call is complete)

/** Today in Pakistan (UTC+5, no daylight saving). */
export const todayPkt = (now = Date.now()) => new Date(now + 5 * 3_600_000).toISOString().slice(0, 10);
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** PostgREST returns at most 1,000 rows per request: page through. */
async function all(build) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

const ENTRY_COLS = [
  'id', 'account_id', 'fund_id', 'unit_class', 'entry_type', 'trade_date', 'price_date', 'seq', 'created_at',
  'reverses_entry_id', 'cash_direction', 'nav::text', 'unit_delta::text', 'gross_amount::text', 'net_amount::text',
].join(',');

/** Everything one user's snapshots are computed from. */
export async function loadUserData(db, userId) {
  const [entries, components, funds, amcs, trades, transactions, dividends] = await Promise.all([
    all(() => db.from('mf_ledger_entries').select(ENTRY_COLS).eq('user_id', userId).order('trade_date').order('seq')),
    all(() => db.from('mf_ledger_components').select('entry_id, component_type, amount::text').eq('user_id', userId)),
    all(() => db.from('mf_funds').select('id, name, amc_id, mufap_slug')),
    all(() => db.from('mf_amcs').select('id, code, name')),
    all(() => db.from('stock_transactions').select('*').eq('user_id', userId)),
    all(() => db.from('income_expense_transactions').select('date, type, amount::text, categories(name, kind)').eq('user_id', userId)),
    all(() => db.from('stock_dividends').select('payment_date, net_amount::text').eq('user_id', userId)),
  ]);
  const fundIds = [...new Set(entries.map((e) => e.fund_id))];
  // Unit balances the statements printed (4 dp): the same checkpoints the screens apply.
  const cp = fundIds.length ? await db.rpc('mf_unit_checkpoints', { p_user: userId }) : { data: [] };
  if (cp.error) throw new Error(cp.error.message);
  const checkpoints = (cp.data ?? []).map((c) => ({ ...c, units: String(c.units) }));
  // Public captured NAVs (user_id null) and this user's own statement NAVs; never another user's.
  const navs = fundIds.length
    ? await all(() => db.from('mf_nav_history').select('fund_id, nav_date, price::text, price_kind, source, imported_at')
      .in('fund_id', fundIds).or(`user_id.is.null,user_id.eq.${userId}`).order('nav_date'))
    : [];
  const symbols = [...new Set(trades.map((t) => String(t.symbol ?? '').trim().toUpperCase()).filter(Boolean))];
  const closes = symbols.length
    ? await all(() => db.from('psx_price_history').select('symbol, price_date, close::text').in('symbol', symbols).order('price_date'))
    : [];
  const history = {};
  for (const c of closes) (history[c.symbol] ??= []).push({ date: c.price_date, close: c.close });
  return {
    mf: {
      entries, components, checkpoints,
      // imported_at: a past day closes on a forward-dated NAV fetched by its end (priceBook), as the screens do.
      prices: navs.map((n) => ({ fund_id: n.fund_id, price: n.price, date: n.nav_date, source: n.source, kind: n.price_kind, fetched_at: n.imported_at ?? null })),
      funds: Object.fromEntries(funds.map((f) => [f.id, f])),
      amcs: Object.fromEntries(amcs.map((a) => [a.id, a])),
    },
    psx: { trades, history },
    finance: { transactions, dividends },
  };
}

/** Compute one user's snapshots from `fromDate` to today and replace those days in the tables. */
export async function snapshotUser(db, userId, fromDate, today = todayPkt()) {
  const data = await loadUserData(db, userId);
  const first = firstActivity(data);
  if (!first) return { userId, days: 0, holdings: 0 };
  let from = fromDate && fromDate > first ? fromDate : first;
  if (from > today) from = today;
  if (Date.parse(today) - Date.parse(from) > MAX_DAYS * 86_400_000) from = addDays(today, -MAX_DAYS);

  const { days, holdings } = buildSnapshots({ ...data, from, to: today, today });

  // Save the recomputed days (snapshot_save): only rows that changed are written, holdings sold since are removed.
  // Unchanged days cost no write at all (free-plan Disk IO budget, 2026-12-11).
  const written = { removed: 0, holdings: 0, days: 0 };
  for (const w of saveWindows(days, holdings, from)) {
    const r = await db.rpc('snapshot_save', {
      p_user: userId, p_from: w.from, p_to: w.to, p_days: w.days, p_holdings: w.holdings, p_version: SNAPSHOT_VERSION,
    });
    if (r.error) throw new Error(r.error.message);
    for (const k of Object.keys(written)) written[k] += Number(r.data?.[k] ?? 0);
  }
  return { userId, from, to: today, days: days.length, holdings: holdings.length, written };
}

/**
 * Split the recomputed rows into windows of whole days, each with at most `limit` holding rows, so every
 * snapshot_save call is small and complete for its days. Windows cover `from` onwards without gaps; the last one
 * is open-ended (to = null), so rows dated after the run are cleared as the old `delete >= from` did.
 */
export function saveWindows(days, holdings, from, limit = SAVE_ROWS) {
  const byDay = new Map();
  for (const h of holdings) {
    if (!byDay.has(h.snap_date)) byDay.set(h.snap_date, []);
    byDay.get(h.snap_date).push(h);
  }
  const dayBy = new Map(days.map((d) => [d.snap_date, d]));
  const dates = [...new Set([...days.map((d) => d.snap_date), ...byDay.keys()])].filter((d) => d >= from).sort();
  const out = [];
  let cur = { from, to: null, days: [], holdings: [] };
  for (const d of dates) {
    const add = byDay.get(d) ?? [];
    if (cur.holdings.length && cur.holdings.length + add.length > limit) {
      cur.to = addDays(d, -1);
      out.push(cur);
      cur = { from: d, to: null, days: [], holdings: [] };
    }
    cur.holdings.push(...add);
    if (dayBy.has(d)) cur.days.push(dayBy.get(d));
  }
  out.push(cur);
  return out;
}

/** Run for everyone who needs it (cron) or for one user. Errors for one user do not stop the others. */
export async function run(db, { userId = null } = {}) {
  const { data: work, error } = await db.rpc('snapshot_work', { p_user: userId });
  if (error) throw new Error(error.message);
  const results = [];
  for (const w of work ?? []) {
    try {
      results.push(await snapshotUser(db, w.user_id, w.from_date));
      await db.rpc('snapshot_done', { p_user: w.user_id, p_started: w.started_at });
    } catch (e) {
      console.error('[portfolio-snapshot]', w.user_id.slice(0, 8), e.message);
      results.push({ userId: w.user_id, error: e.message });
    }
  }
  return results;
}
