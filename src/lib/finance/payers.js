/**
 * Who paid in each month (owner, 2026-11-15 phone; 2026-12-10 web: "show who paid — funds too, like savings"): mutual
 * funds (realized profit after CGT from that month's sales, with the AMC logo), stocks (dividends) and banks (savings
 * profit), biggest first. Feeds the hover card of the web passive chart and the hold card of the phone's bar charts
 * (`mobile/src/features/passive/payers.ts` is a typed re-export of this file).
 *
 * @param {'all'|'mutual_funds'|'dividends'|'savings'|'other'} source
 * @param {object[]} events  passiveEvents() rows
 * @param {object[]} funds   analyzeFunds().allPositions (all-time, so every sale is there)
 * @param {{ by?: 'month'|'fiscal_year' }} [opts] fiscal_year keys are `${fy}-07`, the same `month` as passiveByFiscalYear's points
 * @returns {Record<string, { key, label, net, kind: 'stock'|'bank'|'fund', symbol, amcCode?, amcName? }[]>}
 */
export function passivePayers(source, events, funds, { by = 'month' } = {}) {
  const keyOf = (month) => {
    if (by !== 'fiscal_year') return month;
    const [y, m] = month.split('-').map(Number);
    return `${m >= 7 ? y : y - 1}-07`;
  };
  const groups = new Map();
  const add = (month, p) => {
    const k = keyOf(month);
    const g = groups.get(k) ?? new Map();
    const cur = g.get(p.key);
    if (cur) cur.net += p.net; else g.set(p.key, { ...p });
    groups.set(k, g);
  };
  for (const e of events ?? []) {
    if (e.source === 'dividends' && (source === 'all' || source === 'dividends')) {
      const sym = e.symbol ?? e.title;
      add(e.month, { key: `s-${sym}`, label: sym, symbol: e.symbol ?? null, kind: 'stock', net: Number(e.net) || 0 });
    } else if (e.source === 'savings' && (source === 'all' || source === 'savings')) {
      add(e.month, { key: `b-${e.title}|${e.symbol ?? ''}`, label: e.title, symbol: e.symbol ?? null, kind: 'bank', net: Number(e.net) || 0 });
    }
  }
  if (source === 'all' || source === 'mutual_funds') {
    for (const x of funds ?? []) {
      for (const s of x.sales ?? []) {
        add(s.date.slice(0, 7), { key: `f-${x.key}`, label: x.fundName ?? 'Fund', symbol: null, kind: 'fund', amcCode: x.amcCode, amcName: x.amcName, net: (Number(s.gain) || 0) - (Number(s.cgt) || 0) });
      }
    }
  }
  const out = {};
  for (const [k, g] of groups) {
    out[k] = [...g.values()].map((p) => ({ ...p, net: Math.round(p.net * 100) / 100 })).filter((p) => p.net !== 0).sort((a, b) => b.net - a.net);
  }
  return out;
}
