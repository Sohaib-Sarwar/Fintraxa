/**
 * AI insights, step 1: the facts. Everything the model will talk about is computed here, exactly and
 * deterministically, from the user's holdings and the published market data; the model only explains and prioritises
 * (supabase/functions/xyro/handler.js checks that every number it quotes is one of these). Pure: data in, facts out.
 *
 *   portfolioFacts    weights, sectors, asset mix, gains, yields and a diversification score (0-100)
 *   dividendFacts     announced dividends still to come, the last 12 months received, yields
 *   opportunityFacts  a screen of KSE-100 shares in sectors the user does not hold, and funds in missing asset classes
 *
 * Amounts are whole rupees written as "Rs 1,234,567" so the model can quote them exactly; percentages are numbers
 * with one decimal.
 */
import Decimal from 'decimal.js';

const D = (v) => new Decimal(String(v ?? 0));
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const pct1 = (part, whole) => (D(whole).gt(0) ? Number(D(part).dividedBy(D(whole)).times(100).toDecimalPlaces(1).toString()) : 0);
const round1 = (v) => (num(v) === null ? null : Math.round(Number(v) * 10) / 10);
/** "Rs 1,234,567" (whole rupees, a minus sign for losses). */
export const rs = (v) => {
  const n = D(v).toDecimalPlaces(0);
  const s = n.abs().toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${n.isNeg() && !n.isZero() ? '-' : ''}Rs ${s}`;
};
const title = (s) => String(s ?? '').toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(And|Of|&)\b/g, (m) => m.toLowerCase());

/** A fund's asset class from its MUFAP category. */
export function assetClass(category) {
  const c = String(category ?? '').toLowerCase();
  if (/money market|cash|income|fixed|debt|sovereign|gilt|government|treasury|t-bill|savings/.test(c)) return 'Fixed income';
  if (/asset allocation|balanced|fund of funds|capital protect/.test(c)) return 'Balanced';
  if (/commodit|gold/.test(c)) return 'Commodities';
  if (/equity|stock|index|dividend|etf/.test(c)) return 'Equity';
  return 'Other';
}

/**
 * Diversification score, 0-100, from three parts (documented so the number can be explained):
 *   50 pts  effective number of holdings, 1 / Σw² (1 holding = 0, 10 or more evenly sized = full)
 *   30 pts  effective number of sectors / fund classes, same formula (1 = 0, 6 or more = full)
 *   20 pts  asset mix: equity between 30% and 80% of the portfolio = full, falling to 0 at 0% or 100%
 */
export function diversificationScore(weights, sectorWeights, equityShare) {
  const eff = (ws) => { const h = ws.reduce((s, w) => s + w * w, 0); return h > 0 ? 1 / h : 0; };
  const effHoldings = eff(weights);
  const effSectors = eff(sectorWeights);
  const part = (x, full) => Math.max(0, Math.min(1, (x - 1) / (full - 1)));
  const e = equityShare;
  const mix = e >= 0.3 && e <= 0.8 ? 1 : e < 0.3 ? e / 0.3 : (1 - e) / 0.2;
  const score = Math.round(50 * part(effHoldings, 10) + 30 * part(effSectors, 6) + 20 * Math.max(0, mix));
  return {
    score, effectiveHoldings: round1(effHoldings), effectiveSectors: round1(effSectors),
    label: score >= 70 ? 'Well spread' : score >= 45 ? 'Moderately concentrated' : 'Concentrated',
  };
}

/** Held shares and funds as one list of { kind, key, name, sector, value, … }. */
function holdingsOf({ stocks = [], funds = [], board = new Map() }) {
  const out = [];
  for (const p of stocks) {
    if (!p?.isOpen && !(Number(p?.shares) > 0)) continue;
    const value = D(p.value ?? 0);
    if (value.lte(0)) continue;
    const b = board.get(String(p.symbol).toUpperCase()) ?? {};
    out.push({
      kind: 'share', key: p.symbol, symbol: p.symbol, name: p.companyName ?? b.name ?? p.symbol,
      sector: b.sector ? title(b.sector) : 'Other', cls: 'Equity', value, invested: D(p.invested ?? 0),
      unrealized: D(p.unrealized ?? 0), dividendYield: num(b.dividend_yield), pe: num(b.pe_ratio), change1y: num(b.change_1y_pct),
    });
  }
  for (const p of funds) {
    if (!p?.isOpen) continue;
    const value = D(p.value ?? 0);
    if (value.lte(0)) continue;
    const cls = assetClass(p.category);
    out.push({
      kind: 'fund', key: p.fundName, name: p.fundName ?? 'Fund', amc: p.amcName ?? null, category: p.category ?? null,
      sector: `${cls} funds`, cls, value, invested: D(p.invested ?? 0), unrealized: D(p.unrealized?.gross ?? p.unrealized ?? 0),
      return1y: num(p.return1y),
    });
  }
  return out.sort((a, b) => b.value.comparedTo(a.value));
}

/** Facts for the portfolio-health insight. */
export function portfolioFacts({ today, stocks, funds, board, savings = 0 }) {
  const list = holdingsOf({ stocks, funds, board });
  const total = list.reduce((s, h) => s.plus(h.value), D(0));
  if (total.lte(0)) return null;
  const shares = list.filter((h) => h.kind === 'share').reduce((s, h) => s.plus(h.value), D(0));
  const fundsTotal = total.minus(shares);
  const bySector = new Map();
  const byClass = new Map();
  for (const h of list) {
    bySector.set(h.sector, (bySector.get(h.sector) ?? D(0)).plus(h.value));
    byClass.set(h.cls, (byClass.get(h.cls) ?? D(0)).plus(h.value));
  }
  const w = (v) => Number(v.dividedBy(total).toString());
  const equity = byClass.get('Equity') ?? D(0);
  const div = diversificationScore(list.map((h) => w(h.value)), [...bySector.values()].map(w), w(equity));
  const sectors = [...bySector.entries()].sort((a, b) => b[1].comparedTo(a[1]));
  const top3 = list.slice(0, 3).reduce((s, h) => s.plus(h.value), D(0));
  const invested = list.reduce((s, h) => s.plus(h.invested), D(0));
  const unrealized = list.reduce((s, h) => s.plus(h.unrealized), D(0));
  const row = (h) => ({
    ...(h.kind === 'share' ? { symbol: h.symbol } : {}), name: h.name, ...(h.amc ? { amc: h.amc } : {}),
    ...(h.kind === 'share' ? { sector: h.sector } : { category: h.category, assetClass: h.cls }),
    value: rs(h.value), weightPct: pct1(h.value, total), unrealized: rs(h.unrealized),
    unrealizedPct: h.invested.gt(0) ? pct1(h.unrealized, h.invested) : null,
    ...(h.kind === 'share' ? { dividendYieldPct: h.dividendYield, peRatio: h.pe, change1yPct: h.change1y } : { fundReturn1yPct: h.return1y }),
  });
  return {
    asOf: today,
    totals: {
      investments: rs(total), shares: rs(shares), sharesPct: pct1(shares, total), mutualFunds: rs(fundsTotal), mutualFundsPct: pct1(fundsTotal, total),
      invested: rs(invested), unrealizedGain: rs(unrealized), unrealizedPct: invested.gt(0) ? pct1(unrealized, invested) : null,
      ...(D(savings).gt(0) ? { savedThisMonth: rs(savings) } : {}),
    },
    diversification: {
      score: div.score, label: div.label, holdings: list.length, effectiveHoldings: div.effectiveHoldings,
      sectorsAndClasses: bySector.size, effectiveSectors: div.effectiveSectors,
      largestHolding: { name: list[0].symbol ?? list[0].name, weightPct: pct1(list[0].value, total) },
      top3WeightPct: pct1(top3, total),
      largestSector: { name: sectors[0][0], weightPct: pct1(sectors[0][1], total) },
      equityPct: pct1(equity, total), fixedIncomePct: pct1(byClass.get('Fixed income') ?? D(0), total),
      scoring: 'score = 50 x holdings spread (1/sum of squared weights, full at 10) + 30 x sector spread (full at 6) + 20 x asset mix (full when equity is 30-80%)',
    },
    assetMix: [...byClass.entries()].sort((a, b) => b[1].comparedTo(a[1])).map(([name, v]) => ({ name, value: rs(v), weightPct: pct1(v, total) })),
    sectors: sectors.slice(0, 8).map(([name, v]) => ({ name, value: rs(v), weightPct: pct1(v, total) })),
    holdings: list.slice(0, 18).map(row),
  };
}

const ORD = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' };

/** Facts for the dividends insight. upcoming = pending rows of upcoming_dividends (with their announcement). */
export function dividendFacts({ today, upcoming = [], received = [], stocks = [], board = new Map(), filerStatus = null }) {
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const last12 = received.filter((d) => d.payment_date > yearAgo && d.payment_date <= today);
  const bySym = new Map();
  for (const d of last12) {
    const s = bySym.get(d.symbol) ?? { net: D(0), payments: 0 };
    s.net = s.net.plus(D(d.net_amount)); s.payments += 1;
    bySym.set(d.symbol, s);
  }
  const net12 = [...bySym.values()].reduce((s, x) => s.plus(x.net), D(0));
  const coming = upcoming.map((u) => {
    const a = u.announcement ?? {};
    return {
      symbol: u.symbol, type: a.dividend_type === 'final' ? 'Final' : a.interim_no ? `${ORD[a.interim_no] ?? ''} interim`.trim() : 'Interim',
      perShare: `Rs ${D(u.dps ?? a.dps).toFixed(2)}`, shares: num(u.shares), gross: rs(u.gross), tax: rs(u.tax), taxRatePct: num(u.tax_rate) !== null ? round1(Number(u.tax_rate) * (Number(u.tax_rate) <= 1 ? 100 : 1)) : null,
      netExpected: rs(u.net), bookClosure: a.book_closure_from ? `${a.book_closure_from} to ${a.book_closure_to ?? a.book_closure_from}` : null,
      lastDayToHold: a.last_cum_date ?? null, exDate: a.ex_date ?? null, expectedBy: a.expected_pay_by ?? null,
    };
  }).sort((x, y) => String(x.expectedBy ?? x.bookClosure ?? '').localeCompare(String(y.expectedBy ?? y.bookClosure ?? '')));
  const expected = upcoming.reduce((s, u) => s.plus(D(u.net)), D(0));
  const held = stocks.filter((p) => p?.isOpen && D(p.value ?? 0).gt(0));
  const yields = held.map((p) => {
    const b = board.get(String(p.symbol).toUpperCase()) ?? {};
    const got = bySym.get(p.symbol)?.net ?? D(0);
    return {
      symbol: p.symbol, dividendYieldPct: num(b.dividend_yield),
      received12m: rs(got), yieldOnCostPct: D(p.invested ?? 0).gt(0) ? pct1(got, p.invested) : null,
    };
  }).sort((a, b) => (b.dividendYieldPct ?? -1) - (a.dividendYieldPct ?? -1)).slice(0, 12);
  return {
    asOf: today, filerStatus: filerStatus ?? 'filer',
    upcoming: coming, upcomingCount: coming.length, expectedNet: rs(expected),
    last12Months: {
      net: rs(net12), payments: last12.length,
      byStock: [...bySym.entries()].sort((a, b) => b[1].net.comparedTo(a[1].net)).slice(0, 8)
        .map(([symbol, s]) => ({ symbol, net: rs(s.net), payments: s.payments, sharePct: pct1(s.net, net12) })),
    },
    yields,
  };
}

/**
 * Shares worth researching: KSE-100 members, not ETFs or debt, P/E above 0 and at most 15, dividend yield 4% to 20%
 * (above 20% is usually a one-off special dividend), 30-day average volume at least 100,000, not held, in a sector the user does not hold. Highest yield first,
 * then lowest P/E; at most two per sector.
 */
export function screenShares(board, { heldSymbols = new Set(), heldSectors = new Set(), limit = 8 } = {}) {
  const perSector = new Map();
  const out = [];
  const rows = [...board.values()]
    .filter((s) => (s.indices ?? []).includes('KSE100') && !s.is_etf && !s.is_debt && s.has_quote !== false)
    .filter((s) => num(s.pe_ratio) > 0 && num(s.pe_ratio) <= 15 && num(s.dividend_yield) >= 4 && num(s.dividend_yield) <= 20 && num(s.volume_30d_avg) >= 100_000)
    .filter((s) => !heldSymbols.has(String(s.symbol).toUpperCase()) && !heldSectors.has(title(s.sector)))
    .sort((a, b) => num(b.dividend_yield) - num(a.dividend_yield) || num(a.pe_ratio) - num(b.pe_ratio));
  for (const s of rows) {
    const sec = title(s.sector);
    if ((perSector.get(sec) ?? 0) >= 2) continue;
    perSector.set(sec, (perSector.get(sec) ?? 0) + 1);
    out.push({
      symbol: s.symbol, name: s.name, sector: sec, price: num(s.current), peRatio: num(s.pe_ratio), dividendYieldPct: num(s.dividend_yield),
      change1yPct: num(s.change_1y_pct),
      oneYear: num(s.change_1y_pct) === null ? null : `${num(s.change_1y_pct) < 0 ? 'down' : 'up'} ${Math.abs(num(s.change_1y_pct))}% over 1 year`,
      marketCapBn: num(s.market_cap) ? Math.round(Number(s.market_cap) / 1e8) / 10 : null,
    });
    if (out.length === limit) break;
  }
  return out;
}

/** Funds in asset classes the user has none of (shares count as equity): the best two by 1-year return per class. */
export function screenFunds(mufap, { heldClasses = new Set(), limit = 4 } = {}) {
  const want = ['Fixed income', 'Equity', 'Balanced'].filter((c) => !heldClasses.has(c));
  const out = [];
  for (const cls of want) {
    const best = (mufap ?? [])
      .filter((f) => assetClass(f.category) === cls && /open-end/i.test(f.sector ?? '') && num(f.returns?.d365) !== null)
      .sort((a, b) => num(b.returns.d365) - num(a.returns.d365))
      .slice(0, 2);
    for (const f of best) {
      out.push({ name: f.fund_name, amc: f.amc, category: f.category, assetClass: cls, return1yPct: num(f.returns.d365), returnYtdPct: num(f.returns.ytd), returnBasis: f.return_basis ?? null });
    }
  }
  return out.slice(0, limit);
}

/** Facts for the opportunities insight. */
export function opportunityFacts({ today, stocks, funds, board, mufap }) {
  const list = holdingsOf({ stocks, funds, board });
  const heldSymbols = new Set(list.filter((h) => h.kind === 'share').map((h) => String(h.symbol).toUpperCase()));
  const heldSectors = new Set(list.filter((h) => h.kind === 'share').map((h) => h.sector));
  const heldClasses = new Set(list.map((h) => h.cls));
  const total = list.reduce((s, h) => s.plus(h.value), D(0));
  return {
    asOf: today,
    yourSectors: [...heldSectors],
    yourAssetClasses: [...heldClasses].map((c) => ({ name: c, weightPct: pct1(list.filter((h) => h.cls === c).reduce((s, h) => s.plus(h.value), D(0)), total) })),
    screen: 'KSE-100 shares not held, in sectors not held, P/E 0-15, dividend yield 4% or more, 30-day average volume 100,000 or more; funds in asset classes not held, best 1-year return',
    candidates: screenShares(board, { heldSymbols, heldSectors }),
    fundCandidates: screenFunds(mufap, { heldClasses }),
  };
}

/** The published board (psx/stocks.json data) as a Map by symbol. */
export function boardMap(rows) {
  return new Map((rows ?? []).filter((s) => s?.symbol).map((s) => [String(s.symbol).toUpperCase(), s]));
}

/** A short stable hash of facts, for the cache key: the same facts reuse the same answer. */
export function factsKey(facts) {
  const s = JSON.stringify(facts ?? null);
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
