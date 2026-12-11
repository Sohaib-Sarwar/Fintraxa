/** Receipt formatting with the app's hide-figures switch: money masked when hidden; units and dates always shown. */
import { useMemo } from 'react';
import { money, units } from '@/lib/format';
import { useHidden } from '@/ui/Figures';
import { receiptDate } from '@/ui/receiptFormat';
import type { Fmt } from './sections';

export function useReceiptFmt(): Fmt & { hidden: boolean } {
  const hidden = useHidden();
  return useMemo(() => ({
    hidden,
    money: (v: string, decimals: number) => money(v, { hidden, decimals }),
    units: (v: string) => units(v),
    date: (iso: string) => receiptDate(iso),
  }), [hidden]);
}
