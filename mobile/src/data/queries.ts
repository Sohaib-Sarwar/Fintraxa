/**
 * Every server read the app makes. Keys mirror the web app's (src/lib/**) so the two stay recognisable;
 * columns are the same, numerics read as text where the web does so no amount passes through a float
 * before the decimal engines. RLS decides what is visible; reads still pass `.eq('user_id', …)`.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { DEFAULT_CATEGORIES } from '@core/defaultCategories.js';
import { useAuth } from '@/lib/auth';
import { addDays, todayIso } from '@/lib/dates';
import { env } from '@/lib/env';
import { queryClient } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import type { Board, BoardStock, Category, FundsFeed, Ledger, Txn, Trade, Dividend, Snapshot, Profile, Prefs, Release, IndexRow, FeedHealthRow, SavingsAccount } from './types';

export const useUid = () => useAuth((s) => s.user?.id);

// `::text` / `::float8` casts in select strings defeat supabase-js's generated row types, so pages are
// typed by the caller (T) instead.
type Pageable = { range: (a: number, b: number) => PromiseLike<{ data: unknown; error: unknown }> };
/** PostgREST caps a response at 1,000 rows: page through everything. */
export async function fetchAll<T>(build: () => Pageable): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

// ── Personal finance ─────────────────────────────────────────────

// Same as the web's useFinance TXN_SELECT: `default_tax_rate` is what marks savings-account profit (passive.js
// passiveSource) — without it every profit credit fell into "Other" instead of Savings.
const TXN_SELECT = '*, categories(name, icon, kind, type, default_tax_rate), savings_accounts(name, bank_symbol, bank_name)';
export const TXNS_KEY = 'ie-all-transactions';
/** Same list as the web's AFFECTED in useFinance.js, plus the phone's own derived keys. */
export const FINANCE_KEYS = ['ie-all-transactions', 'ie-transactions', 'ie-free-cash', 'mf-free-cash', 'home-ie-txns', 'home-ie-txns-all', 'categories'];

export function useTransactions() {
  const uid = useUid();
  return useQuery({
    queryKey: [TXNS_KEY, uid],
    enabled: !!uid,
    staleTime: 60_000,
    queryFn: () => fetchAll<Txn>(() => supabase.from('income_expense_transactions').select(TXN_SELECT)
      .eq('user_id', uid!).order('date', { ascending: false }).order('created_at', { ascending: false })),
  });
}

export function useCategories() {
  const uid = useUid();
  return useQuery({
    queryKey: ['categories', uid],
    enabled: !!uid,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('categories').select('*').eq('user_id', uid!).order('name');
      if (error) throw error;
      const rows = (data ?? []) as Category[];
      // Seed missing defaults exactly like the web (same list, same unique constraint).
      const have = new Set(rows.map((c) => c.name.toLowerCase()));
      const missing = (DEFAULT_CATEGORIES as Omit<Category, 'id' | 'user_id'>[]).filter((c) => !have.has(c.name.toLowerCase()));
      if (!missing.length) return rows;
      const { data: seeded, error: seedErr } = await supabase.from('categories')
        .upsert(missing.map((c) => ({ ...c, user_id: uid, is_default: true })), { onConflict: 'user_id,name', ignoreDuplicates: true }).select();
      if (seedErr) throw seedErr;
      return [...rows, ...((seeded ?? []) as Category[])].sort((a, b) => a.name.localeCompare(b.name));
    },
  });
}

// ── Mutual funds ─────────────────────────────────────────────────

const ENTRY_COLS = [
  'id', 'account_id', 'fund_id', 'unit_class', 'entry_type', 'original_label', 'trade_date', 'price_date', 'seq',
  'created_at', 'reverses_entry_id', 'origin', 'cash_direction', 'external_ref', 'source_import_id',
  'nav::text', 'unit_delta::text', 'gross_amount::text', 'net_amount::text',
].join(',');

/**
 * Unit balances the statements printed (4 dp), per holding and date: the engine sets units to them when the ledger
 * differs by rounding (UBL prints transaction units to 2 dp). Empty when unavailable — figures then rest on the ledger.
 */
async function unitCheckpoints(): Promise<Ledger['checkpoints']> {
  try {
    const { data, error } = await supabase.rpc('mf_unit_checkpoints');
    if (error || !Array.isArray(data)) return [];
    return (data as { units: unknown }[]).map((c) => ({ ...c, units: String(c.units) })) as Ledger['checkpoints'];
  } catch {
    return [];
  }
}

export function useLedger() {
  const uid = useUid();
  return useQuery({
    queryKey: ['mf-ledger', uid],
    enabled: !!uid,
    staleTime: 60_000,
    queryFn: async (): Promise<Ledger> => {
      const [entries, components, funds, amcs, accounts] = await Promise.all([
        fetchAll<{ fund_id: string } & Record<string, unknown>>(() => supabase.from('mf_ledger_entries').select(ENTRY_COLS).eq('user_id', uid!).order('trade_date').order('seq')),
        fetchAll(() => supabase.from('mf_ledger_components').select('entry_id, component_type, amount::text').eq('user_id', uid!)),
        fetchAll(() => supabase.from('mf_funds').select('id, name, amc_id, mufap_slug, category')),
        fetchAll(() => supabase.from('mf_amcs').select('id, code, name')),
        fetchAll(() => supabase.from('mf_accounts').select('id, amc_id, account_ref_masked, label').eq('user_id', uid!)),
      ]);
      const fundIds = [...new Set(entries.map((e) => e.fund_id))];
      const navs = fundIds.length
        ? await fetchAll(() => supabase.from('mf_nav_history').select('id, fund_id, nav_date, price::text, price_kind, source, imported_at, last_seen_at')
          .in('fund_id', fundIds).order('nav_date').order('id'))
        : [];
      return { entries, components, funds, amcs, accounts, navs, checkpoints: await unitCheckpoints() } as unknown as Ledger;
    },
  });
}

/** Staged statement rows still waiting for the user's decision ("Needs you"). */
export function usePendingReview() {
  const uid = useUid();
  return useQuery({
    queryKey: ['mf-pending-review', uid],
    enabled: !!uid,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { count, error } = await supabase.from('mf_staged_transactions').select('id', { count: 'exact', head: true })
        .eq('user_id', uid!).in('review_status', ['pending_review', 'requires_attention']);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

// ── PSX ──────────────────────────────────────────────────────────

export function useTrades() {
  const uid = useUid();
  return useQuery({
    queryKey: ['stock-transactions', uid],
    enabled: !!uid,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('stock_transactions').select('*').eq('user_id', uid!).order('date', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Trade[];
    },
  });
}

export type Closes = Record<string, { date: string; close: string; change: string | null; change_pct: string | null; captured_at?: string | null }[]>;
export function useCloses(symbols: string[]) {
  return useQuery({
    queryKey: ['psx-closes', symbols],
    enabled: symbols.length > 0,
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const out: Closes = {};
      const rows = await fetchAll<{ symbol: string; price_date: string; close: string; change: string | null; change_pct: string | null; captured_at: string | null }>(() => supabase
        .from('psx_price_history').select('symbol, price_date, close::text, change::text, change_pct::text, captured_at')
        .in('symbol', symbols).order('price_date').order('symbol'));
      for (const r of rows) (out[r.symbol] ??= []).push({ date: r.price_date, close: r.close, change: r.change, change_pct: r.change_pct, captured_at: r.captured_at });
      return out;
    },
  });
}

const DIV_COLS = 'id, symbol, company_name, payment_date, issue_date, warrant_no, account_ref, filer_status, dividend_type, dps::text, shares::text, gross_amount::text, tax_amount::text, jh_tax_amount::text, zakat_amount::text, net_amount::text, source, notes, created_at';
/** The user's savings accounts, active first (archived ones still label old profit entries). */
export function useSavingsAccounts() {
  const uid = useUid();
  return useQuery({
    queryKey: ['savings-accounts', uid],
    enabled: !!uid,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('savings_accounts')
        .select('id, bank_symbol, bank_name, name, profit_rate::text, tax_rate::text, archived')
        .eq('user_id', uid!).order('archived').order('name');
      if (error) throw error;
      return (data ?? []).map((a) => ({ ...a, profit_rate: a.profit_rate === null ? null : Number(a.profit_rate), tax_rate: Number(a.tax_rate) })) as SavingsAccount[];
    },
  });
}

export function useDividends() {
  const uid = useUid();
  return useQuery({
    queryKey: ['stock-dividends', uid],
    enabled: !!uid,
    staleTime: 60_000,
    queryFn: () => fetchAll<Dividend>(() => supabase.from('stock_dividends').select(DIV_COLS).eq('user_id', uid!)
      .order('payment_date', { ascending: false }).order('created_at', { ascending: false })),
  });
}

// ── Snapshots ────────────────────────────────────────────────────

const NUM = (cols: string[]) => cols.map((c) => `${c}::float8`).join(', ');
const SNAP_COLS = `snap_date, ${NUM(['funds_value', 'funds_cost', 'funds_unrealized', 'funds_realized_day', 'stocks_value', 'stocks_cost', 'stocks_unrealized', 'stocks_realized_day', 'savings', 'net_worth'])}`;
let catchUpAsked = false;
let runInFlight: Promise<boolean> | null = null;
/** One forced run queued behind the one in flight; further forced calls share it. */
let forcedNext: Promise<boolean> | null = null;
let runEndedAt = 0;
/** What the last finished run was asked to clear (the pending from_date) and when it finished. */
let settled: { pending: string; at: number } | null = null;
/** At most one recompute request a minute from this phone, counted from the end of the last run. */
export const SNAPSHOT_RUN_GAP_MS = 60_000;
/**
 * A run finished but the same pending date is still there (a change landed during the run, the run failed for this
 * user server-side, or the user has nothing left to snapshot): wait this long before asking again for that date.
 * The visible current-month bar does not depend on it (withLiveMonth).
 */
export const SNAPSHOT_SAME_PENDING_MS = 10 * 60_000;

/** Test hook: forget the session's run state. */
export function resetSnapshotRunState() {
  runInFlight = null; forcedNext = null; runEndedAt = 0; settled = null; catchUpAsked = false;
}

/**
 * Ask the server to bring this user's snapshots up to date (Edge Function portfolio-snapshot, mode user), then
 * re-read them. One at a time; at most once a minute unless `force` (a price refresh just saved new prices).
 * `pending` = the dirty date this run is meant to clear (from snapshot_pending), remembered so a marker the run
 * could not clear is not chased in a loop. Resolves true when a run finished.
 */
export function requestSnapshotRun({ force = false, pending = null as string | null } = {}): Promise<boolean> {
  // A forced request (new prices just saved) must not reuse a run that read the old ones: queue one after it.
  if (runInFlight) {
    if (!force) return runInFlight;
    forcedNext ??= runInFlight.then(() => { forcedNext = null; return requestSnapshotRun({ force: true }); });
    return forcedNext;
  }
  const now = Date.now();
  if (!force && now - runEndedAt < SNAPSHOT_RUN_GAP_MS) return Promise.resolve(false);
  if (!force && pending && settled?.pending === pending && now - settled.at < SNAPSHOT_SAME_PENDING_MS) return Promise.resolve(false);
  runInFlight = supabase.functions.invoke('portfolio-snapshot', { body: { mode: 'user' } })
    .then(({ error }) => {
      if (error) return false;
      if (pending) settled = { pending, at: Date.now() };
      void queryClient.invalidateQueries({ queryKey: ['snapshots'] });
      return true;
    })
    .catch(() => false)
    .finally(() => { runInFlight = null; runEndedAt = Date.now(); });
  return runInFlight;
}

/** The date the signed-in user's snapshots must be recomputed from (a change marked them), or null when current. */
async function snapshotPending(): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc('snapshot_pending');
    return error ? null : ((data as string | null) ?? null);
  } catch {
    return null;
  }
}

/**
 * Daily portfolio rows. They are written nightly and after changes; between a change (a statement import, a trade,
 * a new NAV — triggers mark the user "dirty") and the next run they lag the live figures. Each read therefore also
 * asks whether a recompute is pending and, if so, requests one (owner, 2026-11-30: the fund bars stayed at the
 * morning's value after an import). If today's row is missing the server is asked once per launch, as before.
 */
export function useSnapshots() {
  const uid = useUid();
  const q = useQuery({
    queryKey: ['snapshots', 'portfolio', uid],
    enabled: !!uid,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const [rows, pending] = await Promise.all([
        fetchAll<Snapshot>(() => supabase.from('portfolio_snapshots').select(SNAP_COLS).eq('user_id', uid!).order('snap_date')),
        snapshotPending(),
      ]);
      if (pending) void requestSnapshotRun({ pending });
      return rows;
    },
  });
  const last = q.data?.at(-1)?.snap_date;
  useEffect(() => {
    if (!uid || !q.isSuccess || catchUpAsked || (last && last >= todayIso())) return;
    catchUpAsked = true;
    // Joins a run the read above may have started; nothing new to price, so no forced second run.
    void requestSnapshotRun();
  }, [uid, q.isSuccess, last]);
  return q;
}

// ── Market data (static JSON service; slimmed so the persisted cache stays small) ─────────────

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15_000);
  signal?.addEventListener('abort', () => ctl.abort());
  try {
    const res = await fetch(`${env.marketApi}/${path}`, { signal: ctl.signal });
    if (!res.ok) throw new Error(`Market data ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

const MARKET_STALE = 15 * 60_000;

export function useBoard() {
  return useQuery({
    queryKey: ['psx', 'stocks'],
    staleTime: MARKET_STALE,
    queryFn: async ({ signal }): Promise<Board> => {
      const j = await getJson<{ data: BoardStock[]; freshness?: { data_as_of?: string; fetched_at?: string } }>('psx/stocks.json', signal);
      return {
        asOf: j.freshness?.data_as_of ?? null,
        fetchedAt: j.freshness?.fetched_at ?? null,
        data: (j.data ?? []).map((s) => ({
          symbol: s.symbol, name: s.name, sector: s.sector, current: s.current, change: s.change, change_pct: s.change_pct, ldcp: s.ldcp,
        })),
      };
    },
  });
}

export function useFundsFeed() {
  return useQuery({
    queryKey: ['mufap', 'funds'],
    staleTime: MARKET_STALE,
    queryFn: async ({ signal }): Promise<FundsFeed> => {
      const j = await getJson<{ data: FundsFeed['data']; freshness?: { data_as_of?: string; fetched_at?: string } }>('mufap/funds.json', signal);
      return {
        asOf: j.freshness?.data_as_of ?? null,
        fetchedAt: j.freshness?.fetched_at ?? null,
        data: (j.data ?? []).map((f) => ({
          slug: f.slug, fund_name: f.fund_name, category: f.category, amc: f.amc, nav: f.nav, repurchase_price: f.repurchase_price, validity_date: f.validity_date,
          // Only the three periods the fund page shows (keeps the persisted cache small).
          return_basis: f.return_basis ?? null, returns_as_of: f.returns_as_of ?? null,
          returns: f.returns ? { d1: f.returns.d1 ?? null, mtd: f.returns.mtd ?? null, ytd: f.returns.ytd ?? null } : null,
        })),
      };
    },
  });
}

export function useIndices() {
  return useQuery({
    queryKey: ['psx', 'indices'],
    staleTime: MARKET_STALE,
    queryFn: async ({ signal }) => {
      const j = await getJson<{ data: IndexRow[]; freshness?: { data_as_of?: string } }>('psx/indices.json', signal);
      return { asOf: j.freshness?.data_as_of ?? null, data: (j.data ?? []).map(({ index_name, current, change, change_pct }) => ({ index_name, current, change, change_pct })) };
    },
  });
}

export function useFeedHealth() {
  return useQuery({
    queryKey: ['market', 'health'],
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('market_feed_health');
      if (error) throw error;
      return (data ?? []) as FeedHealthRow[];
    },
  });
}

// ── Account ──────────────────────────────────────────────────────

export function useProfile() {
  const uid = useUid();
  return useQuery({
    queryKey: ['profile', uid],
    enabled: !!uid,
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('username, full_name, filer_status, avatar_path').eq('user_id', uid!).maybeSingle();
      if (error) throw error;
      return (data ?? null) as Profile | null;
    },
  });
}

export function usePrefs() {
  const uid = useUid();
  return useQuery({
    queryKey: ['user-preferences', uid],
    enabled: !!uid,
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('user_preferences').select('tracks, auto_lock_minutes').eq('user_id', uid!).maybeSingle();
      if (error) throw error;
      return (data ?? null) as Prefs | null;
    },
  });
}

/** Newest release of the production channel (drives the update banner / forced update). */
export function useLatestRelease(enabled: boolean) {
  return useQuery({
    queryKey: ['app-release'],
    enabled,
    staleTime: 6 * 60 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('app_releases').select('version_code, version_name, apk_url, notes, min_supported_code')
        .eq('channel', 'production').order('version_code', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return (data ?? null) as Release | null;
    },
  });
}

/** One holding's daily rows (last ~400 days): 'mf' + position key, or 'psx' + symbol. */
export function useHoldingSnapshots(assetType: 'mf' | 'psx', assetKey: string | undefined) {
  const uid = useUid();
  const since = addDays(todayIso(), -400);
  return useQuery({
    queryKey: ['snapshots', 'holding', uid, assetType, assetKey],
    enabled: !!uid && !!assetKey,
    staleTime: 10 * 60_000,
    queryFn: () => fetchAll<{ snap_date: string; units: number; cost: number; value: number }>(() => supabase.from('holding_snapshots')
      .select(`snap_date, ${NUM(['units', 'cost', 'value'])}`)
      .eq('user_id', uid!).eq('asset_type', assetType).eq('asset_key', assetKey!).gte('snap_date', since).order('snap_date')),
  });
}

/** Signed URL for the profile photo (private `avatars` bucket, same as the web), refreshed hourly. */
export function useAvatarUrl(path: string | null | undefined) {
  return useQuery({
    queryKey: ['avatar-url', path],
    enabled: !!path,
    staleTime: 50 * 60_000,
    gcTime: 55 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('avatars').createSignedUrl(path!, 3600);
      if (error) throw error;
      return data.signedUrl;
    },
  });
}
