import { useEffect } from 'react';
import type { NeedsItem } from '@/data/selectors';
import { useOnline } from '@/ui/feedback';
import { systemNotice } from '@/ui/systemNotice';

/** Keys already announced while the app has been running: coming back to Home does not repeat them. */
const announced = new Set<string>();
/** At most this many toasts per visit; Android queues them one after another. */
const MAX_AT_ONCE = 2;
/** Let the page settle (cache paint, sign-in curtain) before the first toast. */
const SETTLE_MS = 900;

/**
 * Home's "Needs you" (prices behind, no price, statements to review) as Android system toasts (owner, 2026-12-20:
 * "formal and brief, like 'Press back again to exit'"). The old cards sat under the fixed card + chart and made Home
 * scroll. Warnings first; nothing while offline (the offline toast covers it, and old prices are expected then).
 */
export function useNeedsNotices(needs: NeedsItem[], ready: boolean) {
  const online = useOnline();
  useEffect(() => {
    if (!ready || !online) return undefined;
    const fresh = needs.filter((n) => !announced.has(n.key))
      .sort((a, b) => (a.tone === 'warn' ? 0 : 1) - (b.tone === 'warn' ? 0 : 1))
      .slice(0, MAX_AT_ONCE);
    if (!fresh.length) return undefined;
    const t = setTimeout(() => fresh.forEach((n) => { announced.add(n.key); systemNotice(n.notice); }), SETTLE_MS);
    return () => clearTimeout(t);
  }, [needs, ready, online]);
}
