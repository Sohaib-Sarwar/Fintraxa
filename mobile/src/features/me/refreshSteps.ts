/** The steps of "Refresh prices" in progress (RefreshProgress.tsx draws them; plain logic, tested). */
import type { RefreshEvent, RefreshScope } from '@/lib/refreshPrices';

export type State = 'wait' | 'run' | 'ok' | 'part' | 'skip';
export type Step = { state: State; value?: string };
export type Key = 'holdings' | 'stocks' | 'funds' | 'official' | 'save';
export type Progress = { scope: RefreshScope } & Record<Key, Step> & { total: { psx: number; funds: number } };
export const LABEL: Record<Key, string> = { holdings: 'Holdings', stocks: 'Stocks', funds: 'Funds', official: 'Official sites', save: 'Saving' };

export const startProgress = (scope: RefreshScope = 'all'): Progress => ({
  scope, holdings: { state: 'run' }, stocks: { state: 'wait' }, funds: { state: 'wait' }, official: { state: 'wait' }, save: { state: 'wait' }, total: { psx: 0, funds: 0 },
});

/** The rows this refresh shows, in order. */
export function visibleSteps(p: Progress): Key[] {
  const keys: Key[] = ['holdings'];
  if (p.scope !== 'funds' && p.stocks.state !== 'skip') keys.push('stocks');
  if (p.scope !== 'psx' && p.funds.state !== 'skip') keys.push('funds');
  if (p.official.state !== 'wait' && (p.official.state !== 'skip' || p.official.value)) keys.push('official');
  keys.push('save');
  return keys;
}

/** One server event → the next progress state. */
export function nextProgress(p: Progress, e: RefreshEvent): Progress {
  switch (e.type) {
    case 'holdings':
      return {
        ...p, total: { psx: e.psx.length, funds: e.funds.length },
        holdings: { state: 'ok', value: String(e.psx.length + e.funds.length) },
        stocks: e.psx.length ? { state: 'run' } : { state: 'skip' },
        funds: e.funds.length ? { state: 'run' } : { state: 'skip' },
      };
    case 'source':
      if (e.source === 'ai') {
        if (e.skipped === 'daily_limit') return { ...p, official: { state: 'skip', value: 'Daily limit' } };
        if (e.skipped || e.status === 'unavailable') return { ...p, official: { state: 'skip' } };
        const asked = e.requested ?? 0; const got = e.matched ?? 0;
        return { ...p, official: { state: 'ok', value: `${got}/${asked}` } };
      }
      if (e.source !== 'psx') return p;
      return { ...p, stocks: { state: (e.ok ?? 0) === (e.requested ?? 0) ? 'ok' : 'part', value: `${e.ok ?? 0}/${e.requested ?? 0}` } };
    case 'ai_start':
      return { ...p, official: { state: 'run' } };
    case 'saving': {
      // A fund can get two rows (its manager's price and an AI read); count up to the funds held.
      const done = (s: Step, n: number, total: number): Step => (s.state === 'run' ? { state: Math.min(n, total) === total ? 'ok' : 'part', value: `${Math.min(n, total)}/${total}` } : s);
      return {
        ...p, stocks: done(p.stocks, e.psx, p.total.psx), funds: done(p.funds, e.funds, p.total.funds),
        // Nothing was missing or behind: the official sites weren't needed.
        official: p.official.state === 'wait' ? { state: 'skip' } : p.official, save: { state: 'run' },
      };
    }
    case 'done':
      return { ...p, save: { state: 'ok' } };
    default:
      return p;
  }
}
