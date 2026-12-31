/**
 * Me › Market prices (plan M2-T9): the existing `refresh-prices` Edge Function, its NDJSON progress read
 * live with expo/fetch streaming. Same request as the web (src/lib/market/refreshPrices.js).
 */
import type { QueryClient } from '@tanstack/react-query';
import { fetch } from 'expo/fetch';
import { utf8Decode } from './crypto';
import { env } from './env';
import { requestSnapshotRun } from '@/data/queries';
import { heldCodes, PHONE_PAGE_URLS, type HeldRow } from './phoneManagers';
import { supabase } from './supabase';

export type RefreshEvent =
  | { type: 'holdings'; psx: string[]; funds: string[] }
  | { type: 'source'; source: string; status?: string; ok?: number; requested?: number; matched?: number; skipped?: string; managers?: { status?: string; error?: string }[] }
  | { type: 'ai_start'; live?: boolean; usage?: { used: number; limit: number } | null; psx: string[]; funds: string[] }
  | { type: 'saving'; psx: number; funds: number }
  | { type: 'done'; run: { psx_updated?: number; mufap_updated?: number; finished_at?: string; duration_ms?: number; details?: unknown } }
  | { type: 'busy' | 'error'; message: string };

/** What to refresh: both / funds / PSX; `live` = read every held price from its official site, not only what is behind. */
export type RefreshScope = 'all' | 'funds' | 'psx';
export type RefreshOptions = { scope: RefreshScope; live: boolean };
/** A manager's price page as the phone's browser saw it (ManagerPageReader → refresh-prices phonePage.js). */
export type ManagerPage = { url: string; title?: string; tables?: string[][][]; text?: string; error?: string };

/**
 * The managers whose own page the phone reads before refreshing: those of these the user holds units with now.
 * Same rule as the server's market_refresh_targets: a position (account, fund, unit class) above 0.01 units.
 */
export async function phoneReadUrls(): Promise<string[]> {
  const { data } = await supabase.from('mf_ledger_entries').select('account_id, fund_id, unit_class, unit_delta, mf_funds!inner(mf_amcs!inner(code))')
    .in('mf_funds.mf_amcs.code', Object.keys(PHONE_PAGE_URLS));
  return heldCodes((data ?? []) as unknown as HeldRow[]).map((code) => PHONE_PAGE_URLS[code]).filter(Boolean);
}

/** AI price reads a user gets per Pakistan day (refresh-prices AI_PRICE_LIMIT; counted in ai_usage, action 'prices'). */
export const AI_PRICE_LIMIT = 20;
const DAY = 86_400_000;
const pktDay = (ms: number) => new Date(ms + 5 * 3_600_000).toISOString().slice(0, 10);
/** Google's own daily quota restarts at midnight Pacific: 08:00 UTC (1 PM PKT) in winter. */
const googleResetBefore = (ms: number) => { const d = new Date(ms); const r = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8); return r > ms ? r - DAY : r; };

export type AiPriceUsage = { used: number; limit: number; googleBusy: boolean };
/** Today's AI price reads, and whether Google's own limit stopped the last one (since Google's reset). */
export async function fetchAiPriceUsage(now = Date.now()): Promise<AiPriceUsage> {
  const { data: { session } } = await supabase.auth.getSession();
  const uid = session?.user.id;
  if (!uid) return { used: 0, limit: AI_PRICE_LIMIT, googleBusy: false };
  const [u, r] = await Promise.all([
    supabase.from('ai_usage').select('calls').eq('user_id', uid).eq('day', pktDay(now)).eq('action', 'prices').maybeSingle(),
    supabase.from('market_refresh_runs').select('google:details->ai->google').eq('user_id', uid).not('details->ai->groups', 'is', null)
      .gte('requested_at', new Date(googleResetBefore(now)).toISOString()).order('requested_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  const google = (r.data as { google?: { limited?: boolean } | null } | null)?.google;
  return { used: Number(u.data?.calls ?? 0), limit: AI_PRICE_LIMIT, googleBusy: !!google?.limited };
}

export async function refreshMyPrices(onEvent: (e: RefreshEvent) => void, signal?: AbortSignal, opts: RefreshOptions & { pages?: ManagerPage[] } = { scope: 'all', live: false }): Promise<RefreshEvent | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sign in again to refresh prices.');
  const res = await fetch(`${env.supabaseUrl}/functions/v1/refresh-prices`, {
    method: 'POST', body: JSON.stringify(opts), signal,
    headers: { Authorization: `Bearer ${session.access_token}`, apikey: env.supabaseKey, 'Content-Type': 'application/json' },
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `The price refresh is not available right now (${res.status}).`);
  }
  const reader = res.body.getReader();
  let pending: number[] = [];
  let last: RefreshEvent | null = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    // Split on newline BYTES, then decode whole lines — a multi-byte character is never cut in half.
    for (const b of value) {
      if (b !== 10) { pending.push(b); continue; }
      const line = utf8Decode(Uint8Array.from(pending)).trim();
      pending = [];
      if (!line) continue;
      try { last = JSON.parse(line) as RefreshEvent; onEvent(last); } catch { /* ignore a malformed line */ }
    }
  }
  // Cut off before an answer (server time limit, lost connection): a failure, not a silent stop.
  if (!last || !['done', 'error', 'busy'].includes(last.type)) throw new Error('The refresh was cut off. Try again in a minute.');
  return last;
}

export async function afterRefresh(qc: QueryClient) {
  await Promise.all(['psx-closes', 'mf-ledger', 'psx', 'mufap', 'market', 'ai-price-usage'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  // New prices were just saved: recompute today's snapshot now (not throttled).
  void requestSnapshotRun({ force: true });
}

/** Plain-language line for one progress event. */
export function describe(e: RefreshEvent): string | null {
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;
  switch (e.type) {
    case 'holdings': return `Looking up ${n(e.psx.length, 'stock')} and ${n(e.funds.length, 'fund')}`;
    case 'source':
      if (e.source === 'psx') return `PSX: ${e.ok ?? 0} of ${n(e.requested ?? 0, 'price')} found`;
      if (e.source === 'ai') {
        if (e.skipped === 'cooldown') return 'Google AI was asked a few minutes ago';
        if (e.skipped === 'daily_limit') return 'Today’s AI reads are used up';
        return e.status === 'unavailable' ? 'Google AI didn’t answer' : `Official pages via Google AI: ${e.matched ?? 0} of ${e.requested ?? 0} found`;
      }
      if (e.source === 'amc_ai') {
        return (e.managers ?? []).some((m) => m.status === 'ok')
          ? `MCB Funds’ own page (read via Google): ${e.matched ?? 0} of ${n(e.requested ?? 0, 'fund')} found`
          : 'MCB Funds’ page couldn’t be read';
      }
      if (e.source === 'amc') return e.status === 'ok' ? `Fund managers: ${e.matched ?? 0} of ${n(e.requested ?? 0, 'fund')} found` : 'Fund managers’ sites didn’t answer';
      if (e.source.startsWith('mufap')) return e.status === 'ok' ? `MUFAP: ${n(e.matched ?? 0, 'fund')} found` : e.status === 'blocked' ? 'MUFAP refused; using the fund managers’ prices' : 'MUFAP didn’t answer';
      return null;
    case 'ai_start': return e.live
      ? `Reading ${n(e.psx.length + e.funds.length, 'price')} from the official sites`
      : `Reading ${n(e.psx.length + e.funds.length, 'price')} still missing from the official sites`;
    case 'saving': return 'Saving new prices…';
    case 'done': return `Done · ${n(e.run.psx_updated ?? 0, 'stock')}, ${n(e.run.mufap_updated ?? 0, 'fund')} updated`;
    default: return e.message;
  }
}
