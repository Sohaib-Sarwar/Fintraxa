/**
 * Daily snapshots for the signed-in user (portfolio_snapshots, holding_snapshots),
 * written by the portfolio-snapshot Edge Function (nightly, and after changes).
 *
 * If today's snapshot is missing when the screen opens, the function is asked
 * once per session to catch up for this user; the queries refresh when it is done.
 */
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { useAuthStore } from '../../store/authStore';
import { todayIso } from '../dateRange';

async function fetchAll(build) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

const NUM = (cols) => cols.map((c) => `${c}::float8`).join(', ');
const PORTFOLIO_COLS = `snap_date, ${NUM(['funds_value', 'funds_cost', 'funds_unrealized', 'stocks_value', 'stocks_cost', 'stocks_unrealized', 'savings', 'net_worth', 'funds_realized_day', 'stocks_realized_day', 'realized_day', 'tax_day', 'stocks_flow_day', 'stocks_dividend_day', 'stocks_return_day'])}`;

let catchUpAsked = false;
let inFlight = null;
/** One forced run queued behind the one in flight; further forced calls share it. */
let forcedNext = null;
let endedAt = 0;
/** What the last finished run was asked to clear (the pending from_date) and when it finished. */
let settled = null;
/** At most one recompute request a minute from this browser, counted from the end of the last run. */
export const SNAPSHOT_RUN_GAP_MS = 60_000;
/** A pending date a finished run could not clear is not asked again for this long (no loop). */
export const SNAPSHOT_SAME_PENDING_MS = 10 * 60_000;

/**
 * Ask the function to bring this user's snapshots up to date (mode user). One at a time; at most once a minute
 * unless `force` (a price refresh just saved new prices — never reuses a run that read the old ones).
 * `pending` = the dirty date this run is meant to clear (snapshot_pending). Resolves truthy when a run finished.
 * Same rules as the phone (mobile/src/data/queries.ts requestSnapshotRun).
 */
export function requestSnapshot({ force = false, pending = null } = {}) {
  if (inFlight) {
    if (!force) return inFlight;
    forcedNext ??= inFlight.then(() => { forcedNext = null; return requestSnapshot({ force: true }); });
    return forcedNext;
  }
  const now = Date.now();
  if (!force && now - endedAt < SNAPSHOT_RUN_GAP_MS) return Promise.resolve(null);
  if (!force && pending && settled?.pending === pending && now - settled.at < SNAPSHOT_SAME_PENDING_MS) return Promise.resolve(null);
  inFlight = supabase.functions.invoke('portfolio-snapshot', { body: { mode: 'user' } })
    .then(({ data, error }) => {
      if (error) { console.warn('[snapshots] catch-up not available:', error.message); return null; }
      if (pending) settled = { pending, at: Date.now() };
      return data ?? true;
    })
    .catch(() => null)
    .finally(() => { inFlight = null; endedAt = Date.now(); });
  return inFlight;
}

/** The date this user's snapshots must be recomputed from (a change marked them), or null when they are current. */
async function snapshotPending() {
  try {
    const { data, error } = await supabase.rpc('snapshot_pending');
    return error ? null : (data ?? null);
  } catch {
    return null;
  }
}

/**
 * Daily rows. Written nightly and after changes; between a change (statement import, trade, new NAV — triggers mark
 * the user dirty) and the next run they lag the live figures, so each read also asks whether a recompute is pending
 * and requests one (owner, 2026-11-30). If today's row is missing the function is asked once per session, as before.
 */
export function usePortfolioSnapshots() {
  const uid = useAuthStore((s) => s.user?.id);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['snapshots', 'portfolio', uid],
    enabled: !!uid,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const [rows, pending] = await Promise.all([
        fetchAll(() => supabase.from('portfolio_snapshots').select(PORTFOLIO_COLS).eq('user_id', uid).order('snap_date')),
        snapshotPending(),
      ]);
      if (pending) requestSnapshot({ pending }).then((r) => { if (r) qc.invalidateQueries({ queryKey: ['snapshots'] }); });
      return rows;
    },
  });
  const last = q.data?.at(-1)?.snap_date;
  useEffect(() => {
    if (!uid || !q.isSuccess || catchUpAsked || (last && last >= todayIso())) return;
    catchUpAsked = true;
    requestSnapshot().then((r) => { if (r) qc.invalidateQueries({ queryKey: ['snapshots'] }); });
  }, [uid, q.isSuccess, last, qc]);
  return { rows: q.data ?? [], isLoading: q.isLoading, isError: q.isError };
}

/** One holding's daily rows (last ~400 days): asset 'mf' with the position key, or 'psx' with the symbol. */
export function useHoldingSnapshots(assetType, assetKey) {
  const uid = useAuthStore((s) => s.user?.id);
  // 400 days back from today (todayIso is the app's date source, so the key stays stable within a day).
  const since = new Date(Date.parse(`${todayIso()}T00:00:00Z`) - 400 * 86_400_000).toISOString().slice(0, 10);
  const q = useQuery({
    queryKey: ['snapshots', 'holding', uid, assetType, assetKey],
    enabled: !!uid && !!assetKey,
    staleTime: 10 * 60_000,
    queryFn: () => fetchAll(() => supabase.from('holding_snapshots')
      .select(`snap_date, ${NUM(['units', 'cost', 'value', 'unrealized', 'realized_day', 'tax_day'])}`)
      .eq('user_id', uid).eq('asset_type', assetType).eq('asset_key', assetKey).gte('snap_date', since).order('snap_date')),
  });
  return { rows: q.data ?? [], isLoading: q.isLoading };
}

/** Every daily row of one asset type ('mf' or 'psx'), for charts that group or filter holdings. */
export function useAssetSnapshots(assetType) {
  const uid = useAuthStore((s) => s.user?.id);
  const q = useQuery({
    queryKey: ['snapshots', 'asset', uid, assetType],
    enabled: !!uid,
    staleTime: 10 * 60_000,
    queryFn: () => fetchAll(() => supabase.from('holding_snapshots')
      .select(`snap_date, asset_key, name, ${NUM(['units', 'value', 'cost', 'unrealized', 'realized_day'])}`)
      .eq('user_id', uid).eq('asset_type', assetType).order('snap_date')),
  });
  return { rows: q.data ?? [], isLoading: q.isLoading };
}
