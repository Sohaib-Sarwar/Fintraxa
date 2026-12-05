/** Ledger rows → is any position above 0.01 units? (pure; tested) */
export function mcbHeld(rows: { account_id: string; fund_id: string; unit_class: string | null; unit_delta: number | string | null }[]): boolean {
  const units = new Map<string, number>();
  for (const r of rows) {
    const k = `${r.account_id}|${r.fund_id}|${r.unit_class ?? ''}`;
    units.set(k, (units.get(k) ?? 0) + Number(r.unit_delta ?? 0));
  }
  return [...units.values()].some((u) => u > 0.01);
}
