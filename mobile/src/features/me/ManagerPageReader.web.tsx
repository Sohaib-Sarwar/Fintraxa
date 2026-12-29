/**
 * Web build (/m): no native web view, so the managers' pages are not read here (the server's other sources stay). Same props as
 * ManagerPageReader.tsx; `onDone(null)` once.
 */
import { useEffect } from 'react';
import type { ManagerPage } from '@/lib/refreshPrices';

export function ManagerPageReader({ onDone }: { url: string; onDone: (page: ManagerPage | null) => void }) {
  useEffect(() => { onDone(null); }, [onDone]);
  return null;
}
