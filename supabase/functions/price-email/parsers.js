/**
 * The daily fund-price emails of three managers → one row per fund (owner, 2026-12-31).
 *
 * Input: the email's table rows as cells (integrations/price-email/Code.gs sends nothing else of the body), its
 * subject, and the "applicable for" notes. Each layout is read strictly by its own headings; anything unexpected is
 * left out, and an email that no longer looks like itself throws, so nothing is saved from it. The price is always
 * the REDEMPTION (repurchase) price; Al Meezan prints only a NAV for its no-load funds, which is what they redeem at.
 * Plain JS, shared with the Node tests (scripts/psx/price-email.test.mjs).
 */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const norm = (s) => String(s ?? '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const clean = (s) => String(s ?? '').replace(/[\s\u00a0]+/g, ' ').trim();

/** "31-DEC-26", "19-SEP-2012", "29 Dec 2026", "December 21, 2026" → ISO day, else null. */
export function day(s) {
  const t = clean(s);
  let m = t.match(/^(\d{1,2})[- ]([A-Za-z]{3,9})[- ](\d{4}|\d{2})$/);
  let [d, mon, y] = m ? [m[1], m[2], m[3]] : [];
  if (!m) { m = t.match(/^([A-Za-z]{3,9}) (\d{1,2}), ?(\d{4})$/); if (!m) return null; [mon, d, y] = [m[1], m[2], m[3]]; }
  const k = MONTHS.indexOf(mon.slice(0, 3).toLowerCase());
  if (k < 0) return null;
  const iso = `${y.length === 2 ? `20${y}` : y}-${String(k + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const back = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(back.getTime()) && back.toISOString().slice(0, 10) === iso ? iso : null;
}

/** A printed unit price. NBP's email breaks a digit off now and then ("1 0.8503"), so spaces inside a cell go. */
export function price(s) {
  const t = String(s ?? '').replace(/[\s\u00a0]/g, '');
  return /^(\d{1,3}(,\d{3})+|\d+)\.\d{2,4}$/.test(t) ? Number(t.replace(/,/g, '')) : null;
}

/** The redemption price of a row, or null when its prices contradict each other (redemption above the offer, or far below). */
const redemptionOf = (offer, red) => (red > 0 && (offer === null || (red <= offer + 1e-6 && red >= offer * 0.9)) ? red : null);

/** UBL prints codes, not names. The inception date must match as well, so a reused code is never taken for the old fund. */
export const UBL_FUNDS = {
  ULPF: ['UBL Liquidity Plus Fund', '2009-06-21'], UGSF: ['UBL Government Securities Fund', '2011-07-27'],
  UMMF: ['UBL Money Market Fund', '2010-10-14'], UGIF: ['UBL Growth & Income Fund', '2006-03-02'],
  UIOF: ['UBL Income Opportunity Fund', '2013-03-29'], USF: ['UBL Stock Advantage Fund', '2006-08-04'],
  UAAF: ['UBL Asset Allocation Fund', '2013-08-20'], UFSF: ['UBL Financial Sector Fund', '2018-04-06'],
  UCF: ['UBL Cash Fund', '2019-09-23'], ULF: ['UBL Liquidity Fund', '2025-08-25'],
  'USSP-X': ['UBL Special Savings Plan X', '2023-03-29'],
  AICF: ['Al Ameen Islamic Cash Fund', '2012-09-19'], AISF: ['Al Ameen Islamic Sovereign Fund', '2010-11-07'],
  ASSF: ['Al Ameen Shariah Stock Fund', '2006-12-24'], AIAIF: ['Al Ameen Islamic Aggressive Income Fund', '2007-10-20'],
  AIAAF: ['Al Ameen Islamic Asset Allocation Fund', '2013-12-11'], AIEF: ['Al Ameen Islamic Energy Fund', '2019-12-13'],
  'AIAIP-I': ['Al Ameen Islamic Aggressive Income Plan I', '2020-04-16'], 'AICP-I': ['Al Ameen Islamic Cash Plan I', '2020-05-29'],
  AIIF: ['Al Ameen Islamic Income Fund', '2023-05-29'], AIMMF: ['Al Ameen Islamic Money Market Fund', '2026-11-06'],
};

/** Code, inception date, category, "Price Applicable Date", Offer, Redemption, then returns (%). */
function ubl({ rows }) {
  const t = rows.flat().flatMap((c) => String(c).split(/\n+/)).map(clean).filter(Boolean);
  const at = (re) => t.findIndex((x) => re.test(x));
  const [date, offerAt, red] = [at(/^price applicable date$/i), at(/^offer\b/i), at(/^redemption\b/i)];
  if (date < 0 || offerAt <= date || red <= offerAt || red > date + 6) throw new Error('UBL: the price headings changed');
  const out = [];
  for (let i = red + 1; i < t.length; i++) {
    const def = Object.hasOwn(UBL_FUNDS, t[i]) ? UBL_FUNDS[t[i]] : null;
    if (!def || day(t[i + 1]) !== def[1]) continue;
    // The category is one cell; the applicable date follows it, then exactly two prices.
    const k = [i + 3, i + 2, i + 4].find((x) => day(t[x]));
    const [offer, p] = k ? [price(t[k + 1]), price(t[k + 2])] : [];
    if (offer && redemptionOf(offer, p)) out.push({ name: def[0], nav_date: day(t[k]), price: p, kind: 'repurchase' });
  }
  return out;
}

/** Al Meezan's email names → MUFAP's, where they differ. */
const MEEZAN_NAMES = {
  mdifmeezansehlaccountplan: 'Meezan Daily Income Fund (Meezan Sehl Account Plan) (MSHP)',
  mdifmeezanmunafaplani: 'Meezan Daily Income Fund (Meezan Munafa Plan I)',
  mdifmeezansupersaverplan: 'Meezan Daily Income Fund (Meezan Super Saver Plan) (MSSP)',
  meezandailyincomefundmdipi: 'Meezan Daily Income Fund (MDIP I)',
  meezandailyincomefundmmmp: 'Meezan Daily Income Fund (Meezan Mahana Munafa Plan)',
  mgsfmeezangovernmentsecuritiesplani: 'Meezan Government Securities Fund Plan I',
  mdaafmeezandividendyieldplanmdyp: 'Meezan Dynamic Asset Allocation Fund (Meezan Dividend Yield Plan)',
};

/** Name, launch date, "Validity Date", Repurchase, Offer, NAV: columns found by their headings. */
function meezan({ rows }) {
  let col = null;
  const out = [];
  for (const raw of rows) {
    const r = raw.map(clean);
    const f = (re) => r.findIndex((c) => re.test(c));
    if (f(/^validity date$/i) >= 0) {
      col = { date: f(/^validity date$/i), red: f(/^repurchase\b/i), offer: f(/^offer\b/i), nav: f(/^nav\b/i), end: f(/^mtd\b/i) };
      if (Object.values(col).some((i) => i < 0)) throw new Error('Al Meezan: the price headings changed');
      continue;
    }
    const on = col && day(r[col.date]);
    if (!on || r.length <= col.end) continue;
    const [red, offer, nav] = [price(r[col.red]), price(r[col.offer]), price(r[col.nav])];
    const p = red ? redemptionOf(offer, red) : offer ? null : nav;
    const name = r[0].replace(/\*+$/, '').trim();
    if (p) out.push({ name: MEEZAN_NAMES[norm(name)] ?? name, nav_date: on, price: p, kind: red ? 'repurchase' : 'nav' });
  }
  return out;
}

/** Fund, Offer, Redemption / Repurchase. One date for the email (subject = body); funds with ** or *** have their own note. */
function nbp({ rows, subject, notes }) {
  const on = day(String(subject).match(/\bNAV\s+(\S+)\s*$/i)?.[1]);
  const body = notes.map((n) => day(String(n).match(/as on\s+([A-Za-z]+ \d{1,2}, ?\d{4})/i)?.[1])).find(Boolean);
  if (!on || on !== body) throw new Error('NBP: the date in the subject and in the email differ');
  const marked = new Map();
  for (const n of notes) {
    const m = String(n).match(/(?:^|[^*])(\*{2,3})\s*Applicable for\s+([A-Za-z]+ \d{1,2}, ?\d{4})/i);
    if (m) marked.set(m[1].length, day(m[2]));
  }
  const out = [];
  let open = false;
  let seen = false;
  for (const raw of rows) {
    const r = raw.map(clean);
    if (/^fund name$/i.test(r[0] ?? '')) { open = /^offer price$/i.test(r[1] ?? '') && /^redemption/i.test(r[2] ?? ''); seen ||= open; continue; }
    if (!open || r.length < 3) continue;
    const p = redemptionOf(price(r[1]), price(r[2]));
    if (!p || (!price(r[1]) && r[1] !== '-')) continue;
    const stars = r[0].match(/\*+$/)?.[0].length ?? 0;
    const date = stars ? marked.get(stars) : on;
    const name = r[0].replace(/\*+$/, '').trim();
    if (date) out.push({ name: name.replace(/^NBP INCOME FUND OF FUND - /i, ''), nav_date: date, price: p, kind: 'repurchase' });
  }
  if (!seen) throw new Error('NBP: the price headings changed');
  return out;
}

/** Sender → manager, its mail domains, the subject of its price emails, its layout, and the fewest funds a whole email has. */
export const SENDERS = {
  'ublfmfundprices@ublfunds.com': { amc: 'UBL Fund Managers Limited', domains: ['ublfunds.com'], subject: /^UBL Fund Prices$/i, parse: ubl, min: 12 },
  'newsletters@almeezangroup.com': { amc: 'Al Meezan Investment Management Limited', domains: ['almeezangroup.com'], subject: /^Fund Prices and Performance/i, parse: meezan, min: 20 },
  'no-reply@nbpfunds.net': { amc: 'NBP Fund Management Limited', domains: ['nbpfunds.net', 'nbpfunds.com'], subject: /^NBP Fund Management Limited NAV\b/i, parse: nbp, min: 20 },
};
