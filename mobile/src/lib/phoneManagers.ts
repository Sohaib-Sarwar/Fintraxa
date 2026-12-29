/**
 * Fund managers whose price page only a phone's own browser can read (mf_amcs.code → page). The server holds the same
 * list and checks every figure (supabase/functions/refresh-prices/phonePage.js).
 */
export const PHONE_PAGE_URLS: Record<string, string> = {
  mcb: 'https://www.mcbfunds.com/daily-funds-mobile/',
  ubl: 'https://www.ublfunds.com.pk/resources-tools/fund-performance-tools/latest-fund-prices/',
};

export type HeldRow = {
  account_id: string; fund_id: string; unit_class: string | null; unit_delta: number | string | null;
  mf_funds: { mf_amcs: { code: string } };
};

/** Ledger rows → codes of the managers with a position above 0.01 units now (pure; tested). */
export function heldCodes(rows: HeldRow[]): string[] {
  const units = new Map<string, { code: string; units: number }>();
  for (const r of rows) {
    const k = `${r.account_id}|${r.fund_id}|${r.unit_class ?? ''}`;
    const p = units.get(k) ?? { code: r.mf_funds.mf_amcs.code, units: 0 };
    p.units += Number(r.unit_delta ?? 0);
    units.set(k, p);
  }
  return [...new Set([...units.values()].filter((p) => p.units > 0.01).map((p) => p.code))].sort();
}
