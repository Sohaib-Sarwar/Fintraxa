/**
 * A manager's price page as the phone's own browser saw it (owner 2026-12-04: MCB's latest NAV, every refresh).
 *
 * mcbfunds.com answers every non-browser request with a Cloudflare "Just a moment" page (403) — our worker, Google's
 * fetcher and a plain request from a home connection alike — so the newest NAV is out of reach of the server. The phone
 * app loads the page in a hidden web view (a real browser, the same page a person opens; nothing is bypassed: if the
 * site asks for a human check, the read is simply skipped), copies its tables and text, and sends them with the refresh.
 * Here the held funds are found in that copy and checked before anything is kept:
 *   - the page is the manager's own (PHONE_PAGES host);
 *   - the date is printed next to the fund, or once for the whole page ("as on 07-Dec-2026"), read day first;
 *   - recent: at most 10 days old, at most 5 days ahead (money-market NAVs are forward-dated);
 *   - the price could follow the last one on file (plausibleNav);
 *   - where a row has several prices, only the NAV column is taken (by its header), never offer / redemption.
 *
 * UBL (2026-12-30): from 28 Dec 2026 ublfunds.com.pk answers only connections from inside Pakistan, and it sends an
 * incomplete certificate chain, so our servers cannot read it (Google's reader sometimes can: aiFallback.js), and
 * Android's web view refuses it until an APK carries the missing certificate (seen 2026-12-31: failed in ~3 s). Its
 * table prints no NAV column: the redemption price, dated "Applicable on", is what a holding is worth. The page also
 * shows an unrelated ETF ticker with its own date, so only a date in the fund's own row counts.
 * Plain JS, shared with the Node tests (scripts/psx/refresh-prices.test.mjs).
 */
import { printedDate, plausibleNav } from './aiFallback.js';

/** Managers the phone reads: MUFAP's manager name → the page and the hosts it may come from. */
export const PHONE_PAGES = {
  'MCB Investment Management Limited': { id: 'mcb', url: 'https://www.mcbfunds.com/daily-funds-mobile/', hosts: ['mcbfunds.com'] },
  'UBL Fund Managers Limited': {
    id: 'ubl', url: 'https://www.ublfunds.com.pk/resources-tools/fund-performance-tools/latest-fund-prices/', hosts: ['ublfunds.com.pk'],
    redemption: true,
  },
};

const DAY = 86_400_000;
const norm = (s) => String(s ?? '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const num = (s) => {
  const m = String(s ?? '').replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : NaN;
};
const hostOk = (url, hosts) => {
  try { const h = new URL(String(url)).hostname.toLowerCase().replace(/^www\./, ''); return hosts.some((d) => h === d || h.endsWith(`.${d}`)); } catch { return false; }
};
/** The fund named in a cell: the same name, or the name followed by a unit class / plan suffix. */
const namesFund = (cell, name) => { const c = norm(cell); const n = norm(name); return !!n && (c === n || (c.startsWith(n) && c.length - n.length <= 12)); };

/** A date printed for the whole page: "NAV as on 07-Dec-2026", "Prices as of …", "Dated …". */
export function pageDate(text) {
  const m = String(text ?? '').match(/(?:as\s+(?:on|of|at)|dated|valid(?:ity)?\s*(?:date)?|date)\s*[:-]?\s*([0-9]{1,2}[\s/.-][A-Za-z0-9]{1,9}[\s/.,-]*[0-9]{2,4})/i);
  return m ? printedDate(m[1]) : null;
}

/** Tables with a redemption price and its date, and no NAV column (UBL): per wanted name { nav, date } from its own row. */
function fromRedemptionTables(tables, names) {
  const found = new Map();
  for (const rows of Array.isArray(tables) ? tables : []) {
    let priceIdx = -1; let dateIdx = -1;
    for (const raw of Array.isArray(rows) ? rows : []) {
      const cells = (Array.isArray(raw) ? raw : []).map((c) => String(c ?? '').trim());
      const at = cells.findIndex((c) => /^applicable on/i.test(c));
      if (at >= 0) { dateIdx = at; priceIdx = cells.findIndex((c) => /^redemption price/i.test(c)); continue; }
      if (priceIdx < 0) continue;
      const name = names.find((n) => norm(cells[0]) === norm(n));
      if (!name || found.has(name)) continue;
      const v = num(cells[priceIdx]); const date = printedDate(cells[dateIdx]);
      if (v > 0 && date) found.set(name, { nav: v, date });
    }
  }
  return found;
}

/** Rows of every table → per wanted name { nav, date } (date null when the row prints none). */
function fromTables(tables, names) {
  const found = new Map();
  for (const rows of Array.isArray(tables) ? tables : []) {
    if (!Array.isArray(rows)) continue;
    let navIdx = -1; let dateIdx = -1;
    for (const raw of rows) {
      const cells = (Array.isArray(raw) ? raw : []).map((c) => String(c ?? '').trim());
      // A header row: names the NAV column (and maybe a date column). Offer / redemption columns are never taken.
      const nav = cells.findIndex((c) => !/date|offer|redemption|repurchase|sale/i.test(c) && /^net asset value|\bnav\b/i.test(c));
      if (nav >= 0 && cells.every((c) => !(num(c) > 0) || /\bnav\b|date/i.test(c))) {
        navIdx = nav; dateIdx = cells.findIndex((c) => /date|validity|as on|as of/i.test(c));
        continue;
      }
      if (navIdx < 0) continue;
      const name = names.find((n) => cells.slice(0, 3).some((c) => namesFund(c, n)));
      if (!name || found.has(name)) continue;
      const v = num(cells[navIdx]);
      if (!(v > 0)) continue;
      const date = (dateIdx >= 0 ? printedDate(cells[dateIdx]) : null) ?? cells.map(printedDate).find(Boolean) ?? null;
      found.set(name, { nav: v, date });
    }
  }
  return found;
}

/** The page's text → per wanted name { nav, date }: the number labelled NAV right after the fund's name. */
function fromText(text, names) {
  const found = new Map();
  const s = String(text ?? '');
  const flat = s.replace(/\s+/g, ' ');
  for (const name of names) {
    const words = String(name).split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!words.length) continue;
    const at = flat.search(new RegExp(words.join('[^A-Za-z0-9]+'), 'i'));
    if (at < 0) continue;
    const seg = flat.slice(at, at + 260);
    const nav = seg.match(/\bNAV\b[^0-9]{0,24}([0-9][0-9,]*\.[0-9]+)/i);
    if (!nav) continue;
    found.set(name, { nav: num(nav[1]), date: printedDate(seg.slice(name.length)) });
  }
  return found;
}

/** The page, of those the phone sent, that belongs to this manager (null = it did not read one). */
export const pageFor = (pages, amc) => (pages ?? []).find((p) => hostOk(p?.url, PHONE_PAGES[amc]?.hosts ?? [])) ?? null;

/**
 * observed: { url, title, tables: string[][][], text } from the phone (one page);
 * funds: [{ name (MUFAP's), alt (Fintraxa's), amc, category }]; last: Map<normalised name, { price }>.
 * → { rows: [{ name, amc, validity_date, price, kind: 'nav', nav, source_url }], status, matched, requested, error? }
 */
export function matchPhonePage(observed, funds, { today, last = new Map() } = {}) {
  const amc = funds[0]?.amc;
  const def = PHONE_PAGES[amc];
  const requested = funds.length;
  if (!def || !observed) return { rows: [], status: 'none', matched: 0, requested };
  if (observed.error) return { rows: [], status: 'unavailable', matched: 0, requested, error: observed.error };
  if (!hostOk(observed.url, def.hosts)) return { rows: [], status: 'unavailable', matched: 0, requested, error: 'Not the manager’s page.' };
  if (/just a moment|attention required|verify you are human/i.test(`${observed.title ?? ''} ${String(observed.text ?? '').slice(0, 400)}`)) {
    return { rows: [], status: 'unavailable', matched: 0, requested, error: 'The site asked for a human check.' };
  }
  const names = funds.flatMap((f) => [f.name, f.alt].filter(Boolean));
  const tables = def.redemption ? fromRedemptionTables(observed.tables, names) : fromTables(observed.tables, names);
  const text = def.redemption ? new Map() : fromText(observed.text, names);
  const whole = def.redemption ? null : pageDate(observed.text) ?? pageDate(observed.title);
  const t = Date.parse(today);
  const rows = [];
  for (const f of funds) {
    const hit = [f.name, f.alt].filter(Boolean).map((n) => tables.get(n) ?? text.get(n)).find(Boolean);
    if (!hit) continue;
    const date = hit.date ?? whole;
    if (!(hit.nav > 0) || !date) continue;
    const age = (t - Date.parse(date)) / DAY;
    if (age > 10 || age < -5) continue;
    const prev = last.get(norm(f.name));
    if (!plausibleNav(hit.nav, date, prev, f.category, f.name)) continue;
    rows.push({ name: f.name, amc, validity_date: date, price: hit.nav, kind: def.redemption ? 'repurchase' : 'nav', nav: hit.nav, source_url: def.url });
  }
  return { rows, status: 'ok', matched: rows.length, requested };
}
