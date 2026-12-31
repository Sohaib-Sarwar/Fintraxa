/**
 * The last line of defence for held prices (owner, 2026-12-04: "if MUFAP, PSX, the microservice or the manager's site
 * isn't listing the latest price, use the Gemini key to fetch it from the official source — we can't rely on one thing").
 *
 * It runs after every other source of a refresh (worker PSX pages + /screener, MUFAP tab 1/3, the managers' pages, the
 * published MUFAP file). Only what is still missing or behind is asked:
 *   - a held stock with no price, or a price older than the session it should be for;
 *   - a held fund with no price, or a NAV older than the last business day it should be for.
 * Gemini then reads the OFFICIAL source itself — PSX's company page (dps.psx.com.pk), the fund manager's own website or
 * MUFAP — through its URL-context tool, with Google Search to find a manager's price page. AI never estimates; a price
 * is kept only when:
 *   - two independent reads give exactly the same price and date;
 *   - the page it came from is official (PSX / MUFAP / that manager's own domain) and Gemini actually read or cited it;
 *   - the date is recent (a stock: within 7 days, not after today; a fund: within 10 days, at most 5 ahead — money
 *     market NAVs are forward-dated) and newer than what the other sources gave;
 *   - the figure is plausible against the last price on file (a stock: within PSX's daily limit, a fund: plausibleNav).
 * A fund's price is its REDEMPTION (repurchase) price, what a holding is worth. The model copies every printed price
 * under its own label (offer, redemption, nav) and priceOf() chooses: on 2026-12-30 a prompt that asked only for "the
 * NAV" got UBL's OFFER price, 3.5% too high and inside the old 5% band, because UBL prints no NAV column.
 * Dates: the model copies the date as printed (date_text) and printedDate() reads it day first — a model once turned
 * 04-12-2026 into 4 April. Page URLs carry a per-minute marker (freshUrl) so Google's fetcher reads the page as it is
 * now; a cached copy once served Friday's NAV after Monday's was posted.
 * Plain JS, shared with the Node tests (scripts/psx/refresh-prices.test.mjs).
 */

const DAY = 86_400_000;
const PKT = 5 * 3_600_000;

/**
 * Official websites of the fund managers (MUFAP's names). A fund's price is accepted only from these or MUFAP.
 * redemption: the page prints offer and redemption prices and no NAV, so a read without a redemption price is refused.
 */
export const MANAGER_SITES = {
  'UBL Fund Managers Limited': { domains: ['ublfunds.com.pk', 'ublfunds.com'], page: 'https://www.ublfunds.com.pk/resources-tools/fund-performance-tools/latest-fund-prices/', redemption: true },
  'Al Meezan Investment Management Limited': { domains: ['almeezangroup.com'], page: 'https://www.almeezangroup.com/fund-prices/' },
  'MCB Investment Management Limited': { domains: ['mcbfunds.com'], page: 'https://www.mcbfunds.com/daily-funds-mobile/' },
  'NBP Fund Management Limited': { domains: ['nbpfunds.com'], page: 'https://www.nbpfunds.com/fund-prices/fund-nav-view/', redemption: true },
  'Atlas Asset Management Limited': { domains: ['atlasfunds.com.pk'], page: 'https://www.atlasfunds.com.pk/' },
  'HBL Asset Management Limited': { domains: ['hblasset.com'] },
  'ABL Asset Management Company Limited': { domains: ['ablfunds.com'] },
  'Alfalah Asset Management Limited': { domains: ['alfalahamc.com'] },
  'JS Investments Limited': { domains: ['jsil.com'] },
  'Faysal Asset Management Limited': { domains: ['faysalfunds.com'] },
  'National Investment Trust Limited': { domains: ['nit.com.pk'] },
  'Lakson Investments Limited': { domains: ['li.com.pk'] },
  'AWT Investments Limited': { domains: ['awtinvestments.com'] },
  'AL Habib Asset Management Limited': { domains: ['alhabibfunds.com'] },
  '786 Investments Limited': { domains: ['786investments.com'] },
  'Mahaana Wealth Limited': { domains: ['mahaana.com'] },
  'AKD Investment Management Limited': { domains: ['akdinvestment.com'] },
  'Pak-Qatar Asset Management Company Limited': { domains: ['pqamc.com'] },
};
export const MUFAP_DOMAINS = ['mufap.com.pk'];
export const PSX_DOMAINS = ['dps.psx.com.pk', 'psx.com.pk'];
export const MUFAP_PAGE = 'https://www.mufap.com.pk/Industry/IndustryStatDaily?tab=1';

/** Limits per run, so a bad day costs a bounded number of model calls (each group is read twice). */
export const AI_MAX_FUND_GROUPS = 6;
export const AI_MAX_PSX_GROUPS = 3;
export const AI_PSX_GROUP = 8;
export const AI_FUND_GROUP = 8;
/** The same caller does not ask the model again within this window (a double tap, a retry). */
export const AI_COOLDOWN_MS = 10 * 60_000;
/** A live read the user asked for ("read every price from the official sites now"): a shorter wait. */
export const AI_LIVE_COOLDOWN_MS = 2 * 60_000;

const norm = (s) => String(s ?? '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const isWeekend = (iso) => { const d = new Date(`${iso}T00:00:00Z`).getUTCDay(); return d === 0 || d === 6; };
const prevWeekday = (iso) => { let t = Date.parse(`${iso}T00:00:00Z`) - DAY; while (isWeekend(isoDay(t))) t -= DAY; return isoDay(t); };
const lastWeekday = (iso) => (isWeekend(iso) ? prevWeekday(iso) : iso);

/**
 * The trading day a held stock's price should be for, now (PKT): today from 09:45 on a weekday, else the weekday
 * before. Weekends only — on a PSX holiday the model is asked and finds nothing newer, which costs a call, not a price.
 */
export function expectedPsxDay(nowMs) {
  const t = nowMs + PKT;
  const today = isoDay(t);
  const mins = new Date(t).getUTCHours() * 60 + new Date(t).getUTCMinutes();
  if (!isWeekend(today) && mins >= 9 * 60 + 45) return today;
  return prevWeekday(today);
}

/** Money-market / cash / liquid funds: their NAV is published a working day ahead. */
export const isMoneyMarket = (category, name = '') => /money market|cash|liquid/i.test(`${category ?? ''} ${name ?? ''}`);

const amount = (v) => { const n = Number(String(v ?? '').replace(/,/g, '').trim() || NaN); return n > 0 ? n : null; };
/**
 * What one unit is worth from a row of labelled prices { offer, redemption, nav }: the redemption price; the NAV only
 * where the page has no redemption price (`needRedemption`: never). null when the labels contradict each other (a
 * redemption above the offer or the NAV, a "NAV" equal to the offer): then another source or a later run has it.
 */
export function priceOf(row, { needRedemption = false } = {}) {
  const offer = amount(row?.offer); const redemption = amount(row?.redemption); const nav = amount(row?.nav);
  if (redemption) {
    if ((offer && redemption > offer) || (nav && redemption > nav * 1.0005)) return null;
    return { price: redemption, kind: 'repurchase', nav: nav ?? redemption };
  }
  if (needRedemption || !nav || nav === offer) return null;
  return { price: nav, kind: 'nav', nav };
}

/**
 * Could this be the fund's next price? `last`: { price, date } on file. A money-market fund earns about 0.03% a day, so
 * it may rise at most 0.3% + 0.08% per day passed (an offer price is 1-3.5% above) and fall 5% (a payout); others 15%.
 */
export function plausibleNav(price, date, last, category, name = '') {
  if (!(last?.price > 0)) return true;
  const change = price / last.price - 1;
  if (!isMoneyMarket(category, name)) return Math.abs(change) <= 0.15;
  const days = last.date ? Math.max(1, Math.round((Date.parse(date) - Date.parse(last.date)) / DAY)) : 10;
  return change >= -0.05 && change <= 0.003 + 0.0008 * days;
}
const nextWeekday = (iso) => { let t = Date.parse(`${iso}T00:00:00Z`) + DAY; while (isWeekend(isoDay(t))) t += DAY; return isoDay(t); };

/**
 * The NAV date a fund should have reached, now (PKT). Most funds: a working day's NAV is posted in its evening, so
 * after 21:00 that day (or the last weekday before a weekend), before 21:00 the weekday before. Money-market funds
 * are dated a working day ahead (Friday evening posts Monday's NAV: seen 2026-11-28 → 30 Nov), so after 20:00 on a
 * weekday the next weekday, else today (a weekend: Monday).
 */
export function expectedNavDay(nowMs, category = '', name = '') {
  const t = nowMs + PKT;
  const today = isoDay(t);
  const hour = new Date(t).getUTCHours();
  if (isMoneyMarket(category, name)) {
    if (isWeekend(today)) return nextWeekday(today);
    return hour >= 20 ? nextWeekday(today) : today;
  }
  if (isWeekend(today)) return lastWeekday(today);
  return hour >= 21 ? today : prevWeekday(today);
}

/** The host a URL names, lower case, without "www."; '' when it is not a URL. */
export function hostOf(url) {
  try { return new URL(String(url)).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}
const onDomain = (host, domains) => !!host && domains.some((d) => host === d || host.endsWith(`.${d}`));

/** The JSON object in a model answer (it may be wrapped in a ```json fence or prose). */
export function parseJson(text) {
  const s = String(text ?? '');
  const i = s.indexOf('{'); const j = s.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try { return JSON.parse(s.slice(i, j + 1)); } catch { return null; }
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const monthOf = (word) => MONTHS[String(word).toLowerCase().slice(0, 3)] ?? null;
const ymd = (y, m, d) => {
  const year = y < 100 ? 2000 + y : y;
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && year >= 2000 && year < 2100)) return null;
  const iso = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isoDay(Date.parse(`${iso}T00:00:00Z`)) === iso ? iso : null; // 31 Feb etc. → null
};

/**
 * A date as a Pakistani page prints it → 'YYYY-MM-DD'. Numeric dates are DAY FIRST (04-12-2026 = 4 December; a model
 * once read it as 4 April). Also "4-Dec-2026", "04 December 2026", "Dec 4, 2026" and ISO. null when it isn't a date.
 */
export function printedDate(text) {
  const s = String(text ?? '').trim();
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = s.match(/(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2,4})/);
  if (m) return ymd(+m[3], +m[2], +m[1]);
  m = s.match(/(\d{1,2})(?:st|nd|rd|th)?[\s\-/]*([A-Za-z]{3,9})[\s,\-/]*(\d{2,4})/);
  if (m && monthOf(m[2])) return ymd(+m[3], monthOf(m[2]), +m[1]);
  m = s.match(/([A-Za-z]{3,9})\.?[\s-]*(\d{1,2})(?:st|nd|rd|th)?,?[\s-]*(\d{4})/);
  if (m && monthOf(m[1])) return ymd(+m[3], monthOf(m[1]), +m[2]);
  return null;
}

/** The date of one model row: what the page printed (date_text, parsed by us) wins over the model's own ISO date. */
export function readDate(row) {
  const printed = printedDate(row?.date_text);
  if (printed) return printed;
  const iso = String(row?.date ?? '');
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null;
}

/** The page URL with a per-minute marker, so Google's fetcher opens the page as it is now, not a cached copy. */
export function freshUrl(url, nowMs = Date.now()) {
  try {
    const u = new URL(url);
    u.searchParams.set('fx', String(Math.floor(nowMs / 60_000)));
    return u.toString();
  } catch { return url; }
}
/** The URL as stored: without the freshness marker. */
export function cleanUrl(url) {
  try {
    const u = new URL(String(url));
    u.searchParams.delete('fx');
    return u.toString();
  } catch { return String(url ?? ''); }
}

const DATE_RULE = 'Copy the date exactly as the page prints it into "date_text" (Pakistani pages print the day first: 04-12-2026 is 4 December 2026).';

/** Every printed price under its own label; the code chooses (priceOf). Shared with amcReader.js. */
export const PRICE_RULE = [
  'For each fund read the column headings first, then copy each printed price into its own field: "offer" = the Offer / Sale',
  'price (what a buyer pays), "redemption" = the Redemption / Repurchase price (what a seller gets), "nav" = only a column',
  'headed NAV or Net Asset Value. Use null for a price the page has no column for; never put one price in another field.',
];

export function psxPrompt(symbols, nowMs = Date.now()) {
  return [
    'You are reading official Pakistan Stock Exchange (PSX) data. Open each page below (PSX\'s own data portal) and read the',
    'quote at the top: the current / last price, the change in rupees, the change in percent, and the date and time the page',
    'shows that price for.',
    ...symbols.map((s) => `- ${s}: ${freshUrl(`https://dps.psx.com.pk/company/${encodeURIComponent(s)}`, nowMs)}`),
    'Copy exactly what the page prints. Do not use any other website, do not calculate, round or estimate. If a page could not',
    'be opened or shows no price, use null for that symbol.',
    DATE_RULE,
    'Answer with JSON only, no prose, exactly: {"quotes": [{"symbol": "<symbol>", "price": <number|null>, "change": <number|null>,',
    '"change_pct": <number|null>, "date_text": "<date as printed>"|null, "date": "YYYY-MM-DD"|null, "source_url": "<the page you read>"}]}',
  ].join('\n');
}

export function fundPrompt(amc, names, site, nowMs = Date.now()) {
  const where = [
    // The page as it is now, and as Google last stored it (a fresh fetch can meet a bot check and come back empty).
    site?.page ? `the manager's official price page ${freshUrl(site.page, nowMs)} (if it shows no prices: ${site.page})` : null,
    site?.domains?.length ? `the manager's own website (${site.domains.join(', ')})` : null,
    `MUFAP's official daily NAV table ${freshUrl(MUFAP_PAGE, nowMs)}`,
  ].filter(Boolean);
  return [
    `Find the latest officially published unit prices (in PKR) of these Pakistani mutual funds managed by ${amc}.`,
    `Use ONLY official sources: ${where.join('; or ')}. Use Google Search only to find the official page, then open it.`,
    ...PRICE_RULE,
    'Copy the date those prices apply to (the validity / applicable / price date in the fund\'s own row)',
    'and give the exact URL of the official page you read them from. Do not use news sites, blogs or aggregators. Do not',
    'calculate, round or estimate. If you cannot find a fund on an official page, use null for it. When the page lists',
    'several dates for a fund, take the LATEST date and its prices.',
    DATE_RULE,
    'Funds:',
    ...names.map((n, i) => `${i + 1}. ${n}`),
    'Answer with JSON only, no prose, exactly: {"funds": [{"fund": "<name as listed above>", "offer": <number|null>, "redemption": <number|null>, "nav": <number|null>,',
    '"date_text": "<date as printed>"|null, "date": "YYYY-MM-DD"|null, "source_url": "<official page URL>"}]}',
  ].join('\n');
}

/** Did the model actually read or cite this host (url-context retrievals, search citations)? Unknown = trust the domain check. */
const sawHost = (hosts, host) => !hosts?.length || hosts.some((h) => h === host || h.endsWith(`.${host}`) || host.endsWith(`.${h}`));

/**
 * Two PSX reads → accepted quotes. `last`: Map<symbol, { close, date }> of the last close on file;
 * `after`: Map<symbol, 'YYYY-MM-DD'> the date the other sources reached (a price must be newer, or fill a gap).
 */
export function acceptPsx(a, b, symbols, { today, last = new Map(), after = new Map(), sameDay = false } = {}) {
  if (!Array.isArray(a?.json?.quotes) || !Array.isArray(b?.json?.quotes)) return [];
  const pick = (r, s) => r.json.quotes.find((q) => String(q?.symbol ?? '').toUpperCase() === s);
  const t = Date.parse(today);
  const out = [];
  for (const symbol of symbols) {
    const x = pick(a, symbol); const y = pick(b, symbol);
    const price = Number(x?.price); const date = readDate(x);
    if (!(price > 0) || !date) continue;
    if (Number(y?.price) !== price || readDate(y) !== date) continue;
    const age = (t - Date.parse(date)) / DAY;
    if (age < 0 || age > 7) continue;
    // A live read (asked for) may update the same session's price; otherwise it must be a newer day.
    if (after.get(symbol) && (sameDay ? date < after.get(symbol) : date <= after.get(symbol))) continue;
    const host = hostOf(cleanUrl(x?.source_url)) || 'dps.psx.com.pk';
    if (!onDomain(host, PSX_DOMAINS) || !(sawHost(a.hosts, host) || sawHost(b.hosts, host))) continue;
    const prev = last.get(symbol);
    if (prev?.close > 0) {
      // PSX's daily limit is 10% (or Rs 1 on cheap shares); a few days apart allows more.
      const gap = prev.date ? Math.max(1, Math.round((Date.parse(date) - Date.parse(prev.date)) / DAY)) : 1;
      const band = Math.min(0.11 * gap, 0.35);
      if (Math.abs(price - prev.close) > Math.max(prev.close * band, 1.05 * gap)) continue;
    }
    const change = Number.isFinite(Number(x?.change)) && x?.change !== null ? Number(x.change) : null;
    const pct = Number.isFinite(Number(x?.change_pct)) && x?.change_pct !== null ? Number(x.change_pct) : null;
    out.push({ symbol, price, change, change_pct: pct, as_of: date, source_url: `https://dps.psx.com.pk/company/${encodeURIComponent(symbol)}` });
  }
  return out;
}

/**
 * Two fund reads → accepted prices (priceOf). `last`: Map<normalised name, { price, date, category }>; `after`: Map<normalised name, date>.
 */
export function acceptFunds(a, b, names, amc, { today, last = new Map(), after = new Map() } = {}) {
  if (!Array.isArray(a?.json?.funds) || !Array.isArray(b?.json?.funds)) return [];
  const pick = (r, n) => r.json.funds.find((f) => norm(f?.fund) === norm(n));
  const allowed = [...(MANAGER_SITES[amc]?.domains ?? []), ...MUFAP_DOMAINS];
  const t = Date.parse(today);
  const out = [];
  for (const name of names) {
    const x = pick(a, name); const y = pick(b, name);
    const need = { needRedemption: !!MANAGER_SITES[amc]?.redemption && !onDomain(hostOf(x?.source_url), MUFAP_DOMAINS) };
    const p = priceOf(x, need); const q = priceOf(y, need); const date = readDate(x);
    if (!p || !date) continue;
    if (q?.price !== p.price || q.kind !== p.kind || readDate(y) !== date) continue;
    const age = (t - Date.parse(date)) / DAY;
    if (age > 10 || age < -5) continue;
    if (after.get(norm(name)) && date <= after.get(norm(name))) continue;
    const host = hostOf(x?.source_url);
    if (!onDomain(host, allowed) || !(sawHost(a.hosts, host) || sawHost(b.hosts, host))) continue;
    const prev = last.get(norm(name));
    if (!plausibleNav(p.price, date, prev, prev?.category, name)) continue;
    out.push({ name, amc, validity_date: date, ...p, source: onDomain(host, MUFAP_DOMAINS) ? 'mufap' : 'amc', source_url: cleanUrl(x.source_url).slice(0, 300) });
  }
  return out;
}

/** One question asked twice, in parallel → [{ json, hosts }, { json, hosts }]; a failed read becomes null. */
async function twice(research, prompt) {
  const one = async () => {
    const r = await research(prompt);
    return { json: parseJson(r?.text), hosts: (r?.hosts ?? []).map((h) => String(h).toLowerCase().replace(/^www\./, '')) };
  };
  return Promise.all([one(), one()]);
}

/**
 * What the other sources left missing or behind → read again through Gemini.
 *   stocks: [{ symbol, have: 'YYYY-MM-DD'|null, last: { close, date }|null }]
 *   funds:  [{ name, amc, category, have, last: { price }|null }]
 *   research(prompt) → Promise<{ text, hosts }>   (index.ts: Gemini with URL context + Google Search)
 * → { psx: [quote], funds: [row], groups: [{ kind, amc?, symbols?/names?, status, matched, error? }] }
 */
export async function aiFallback({ stocks = [], funds = [], research, now = Date.now(), live = false }) {
  const result = { psx: [], funds: [], groups: [] };
  if (!research || (!stocks.length && !funds.length)) return result;
  const today = isoDay(now + PKT);
  const jobs = [];

  for (const group of chunks(stocks, AI_PSX_GROUP).slice(0, AI_MAX_PSX_GROUPS)) {
    const symbols = group.map((s) => s.symbol);
    jobs.push((async () => {
      try {
        const [a, b] = await twice(research, psxPrompt(symbols, now));
        const ok = acceptPsx(a, b, symbols, {
          today,
          last: new Map(group.filter((s) => s.last).map((s) => [s.symbol, s.last])),
          after: new Map(group.filter((s) => s.have).map((s) => [s.symbol, s.have])),
          sameDay: live,
        });
        result.psx.push(...ok);
        result.groups.push({ kind: 'psx', symbols, status: 'ok', matched: ok.length });
      } catch (error) {
        result.groups.push({ kind: 'psx', symbols, status: 'unavailable', matched: 0, error: String(error?.message ?? error).slice(0, 200) });
      }
    })());
  }

  const byAmc = new Map();
  for (const f of funds) if (f.amc) byAmc.set(f.amc, [...(byAmc.get(f.amc) ?? []), f]);
  const fundGroups = [...byAmc].flatMap(([amc, list]) => chunks(list, AI_FUND_GROUP).map((g) => [amc, g])).slice(0, AI_MAX_FUND_GROUPS);
  for (const [amc, group] of fundGroups) {
    const names = group.map((f) => f.name);
    jobs.push((async () => {
      try {
        const [a, b] = await twice(research, fundPrompt(amc, names, MANAGER_SITES[amc], now));
        const ok = acceptFunds(a, b, names, amc, {
          today,
          last: new Map(group.filter((f) => f.last).map((f) => [norm(f.name), { ...f.last, category: f.category }])),
          after: new Map(group.filter((f) => f.have).map((f) => [norm(f.name), f.have])),
        });
        result.funds.push(...ok);
        result.groups.push({ kind: 'fund', amc, names, status: 'ok', matched: ok.length });
      } catch (error) {
        result.groups.push({ kind: 'fund', amc, names, status: 'unavailable', matched: 0, error: String(error?.message ?? error).slice(0, 200) });
      }
    })());
  }
  await Promise.all(jobs);
  return result;
}
