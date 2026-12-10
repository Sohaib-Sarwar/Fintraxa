/**
 * Who paid in each month: the web's own function (`src/lib/finance/payers.js`, shared since 2026-12-10 so the web
 * chart's hover and the phone's hold card list the same payers), typed here.
 */
import type { PassiveEvent, PassiveSource } from '@/data/engines';
import type { FundPosition } from '@/data/types';
import { passivePayers as passivePayersJs } from '@core/finance/payers.js';

export type Payer = {
  key: string; label: string; net: number;
  kind: 'stock' | 'bank' | 'fund';
  /** Stock or bank symbol (logo). */
  symbol: string | null;
  /** AMC code and name for a fund (logo). */
  amcCode?: string | null; amcName?: string | null;
};

export const passivePayers = passivePayersJs as (
  source: PassiveSource | 'all',
  events: PassiveEvent[] | null | undefined,
  funds: FundPosition[] | null | undefined,
  opts?: { by?: 'month' | 'fiscal_year' },
) => Record<string, Payer[]>;
