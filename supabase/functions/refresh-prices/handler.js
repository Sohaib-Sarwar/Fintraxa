/**
 * refresh-prices: latest prices for held stocks and funds, now.
 *
 *   1. what is held (market_refresh_targets: stocks with shares, funds with units on hand now, from the
 *      ledger at every run, so a fund bought today is included and one redeemed is not) — one user's
 *      holdings when a user taps Refresh, everyone's when the schedule runs it (userId null)
 *   2. the market-data worker's POST /v1/quotes, in parallel:
 *        psx            one company page per held symbol
 *        mufap tab=1/3  only the held funds' rows of MUFAP's two tables
 *        amc            the held funds' rows of their managers' own price pages (UBL, Meezan, …)
 *   3. per fund, the newest price of the three (MUFAP wins a tie: it is the industry reference)
 *   4. market_refresh_save → psx_price_history / mf_nav_history, which every page reads
 *   5. the run, logged in market_refresh_runs, with each step's timing
 *
 * MUFAP has been refusing datacenter addresses with a Cloudflare challenge. MUFAP's table is
 * compiled from what each fund manager reports, and the managers publish the same prices on
 * their own websites, usually hours earlier; so a fund's price no longer depends on MUFAP
 * answering. A fund whose manager is not in the worker's registry still waits for MUFAP.
 *
 * Holdings are worked out at every run from the trades and the ledger, so a stock or fund bought
 * later is included and one sold out is not. A fund is looked up by the exact name, category and
 * manager its MUFAP link (mf_funds.mufap_slug) has in the published fund list, not by the name
 * Fintraxa stores, which can be a statement's spelling.
 *
 * Managers whose pages are behind a bot challenge (MCB / Alhamra) are read through Gemini's URL-context tool —
 * Google's fetcher opens the manager's own page; only a NAV both reads agree on, recent and plausible, is kept
 * (amcReader.js). When neither MUFAP nor a manager answers, the price published in the service's MUFAP file
 * (scraped whenever MUFAP lets it through) is the last resort. Per fund the newest date wins.
 *
 * Every step is sent to the caller as it happens (one JSON object per line), so Settings can show
 * the progress live. Plain JS, shared with the Node tests (scripts/psx/refresh-prices.test.mjs).
 */
import { READ_VIA_AI, readManagersViaAi } from './amcReader.js';
import { PHONE_PAGES, matchPhonePage, pageFor } from './phonePage.js';
import { aiFallback, plausibleNav, expectedPsxDay, expectedNavDay, AI_COOLDOWN_MS, AI_LIVE_COOLDOWN_MS } from './aiFallback.js';

export const STALE_RUN_MS = 2 * 60_000;    // a "running" row older than this was abandoned
export const ABANDONED_MS = 5 * 60_000;    // past the platform's own time limit: that run is over
export const MIN_GAP_MS = 20_000;          // one refresh per user per 20 s
// 15 per worker call (its cap is 40): a symbol may need its page, a retry and /etf/, plus one /screener, and
// Cloudflare allows 50 subrequests per call (2026-11-22). Calls run in parallel, so smaller batches cost no time.
export const BATCH = 15;

/** Newest NAV of a fund across MUFAP's tab=1 (NAV) and tab=3 (prices) rows; see app/mufap/parsers.py. */
export function pickFund(t1, t3) {
  if (!t1 && !t3) return null;
  const d1 = t1?.validity_date ?? null; const d3 = t3?.validity_date ?? null;
  const useT3 = t3 && (!t1 || (d3 && (!d1 || d3 > d1)));
  const date = useT3 ? d3 : d1;
  const nav = useT3 ? t3.nav : t1.nav;
  // The repurchase price is what a holding is worth, but only when it is for that same day.
  const repurchase = t3 && d3 === date ? t3.repurchase_price : null;
  return { nav_date: date, price: repurchase || nav, kind: repurchase ? 'repurchase' : 'nav', nav, source: 'mufap' };
}

/** Same day: a redemption price (what a holding is worth) beats a NAV. */
const betterKind = (a, b) => a.kind !== 'repurchase' && b.kind === 'repurchase';

/** The later-dated of two picks (the first on a tie, unless only the second is a redemption price). */
export function newerOf(a, b) {
  if (!a?.nav_date) return b?.nav_date ? b : a ?? b ?? null;
  if (!b?.nav_date) return a;
  if (a.nav_date === b.nav_date && betterKind(a, b)) return b;
  return b.nav_date > a.nav_date ? b : a;
}

/** A fund's row in the published MUFAP file as a pick (its validity date; repurchase when given, else NAV). */
export function publishedPick(m) {
  const price = m?.repurchase_price > 0 ? m.repurchase_price : m?.nav > 0 ? m.nav : null;
  if (!price || !/^\d{4}-\d{2}-\d{2}$/.test(String(m?.validity_date ?? ''))) return null;
  return { nav_date: m.validity_date, price, kind: m.repurchase_price > 0 ? 'repurchase' : 'nav', nav: m.nav ?? price, source: 'mufap' };
}

/** MUFAP's pick, or the manager's own price when it is for a later day (or MUFAP has none). */
export function pickNewest(mufap, amc) {
  const fromAmc = amc?.validity_date && amc.price > 0
    ? { nav_date: amc.validity_date, price: amc.price, kind: amc.kind === 'repurchase' ? 'repurchase' : 'nav', nav: amc.nav ?? amc.price, source: 'amc', source_url: amc.source_url ?? null }
    : null;
  if (!mufap?.nav_date) return fromAmc ?? mufap ?? null;
  if (!fromAmc) return mufap;
  return newerOf(mufap, fromAmc);
}

/** The newest shared price on file of a fund; a redemption price first on the same day. */
const newestStored = (rows, id) => (rows ?? []).filter((r) => r.fund_id === id)
  .reduce((a, b) => (!a || b.nav_date > a.nav_date || (b.nav_date === a.nav_date && a.price_kind !== 'repurchase' && b.price_kind === 'repurchase') ? b : a), null);

/** The last shared price on file per fund → Map<normalised MUFAP name, { price, date, category }> (plausibleNav). */
async function lastPrices(admin, list) {
  const out = new Map();
  if (!list.length) return out;
  const { data } = await admin.from('mf_nav_history').select('fund_id, price, nav_date, price_kind').in('fund_id', list.map((f) => f.id))
    .is('user_id', null).order('nav_date', { ascending: false }).limit(list.length * 8);
  for (const f of list) {
    const p = newestStored(data, f.id);
    if (p) out.set(fundNorm(f.mufapName), { price: Number(p.price), date: p.nav_date, category: f.mufapCategory });
  }
  return out;
}

const fundKey = (name, category) => `${String(name ?? '').trim().toLowerCase()}|${String(category ?? '').trim().toLowerCase()}`;
/** The worker's fundNorm: "Al-Ameen …" and "Al Ameen …" are the same fund. */
export const fundNorm = (s) => String(s ?? '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/** Several capped requests to one source, merged into one answer shaped like a single one. */
async function batched(quotes, list, body, key) {
  if (!list.length) return null;
  const parts = await Promise.all(chunks(list, BATCH).map((part) => quotes({ ...body, [key]: part })));
  if (parts.length === 1) return parts[0];
  const merged = { ...parts[0] };
  for (const field of ['quotes', 'funds', 'managers', 'unsupported']) {
    if (parts.some((p) => Array.isArray(p?.[field]))) merged[field] = parts.flatMap((p) => p?.[field] ?? []);
  }
  if (merged.unsupported) merged.unsupported = [...new Set(merged.unsupported)];
  const statuses = parts.map((p) => p?.status).filter(Boolean);
  if (statuses.length) merged.status = statuses.includes('ok') ? 'ok' : statuses[0];
  return merged;
}

/**
 * A manager's site that failed (UBL answers 502 / 522 on and off, 2026-12-29) is asked once more, only when one of its
 * held funds is still behind the day its price should be for. A refusal ("blocked") is never retried.
 */
export async function retryManagers(r, funds, quotes, nowMs) {
  const down = new Set((r?.managers ?? []).filter((m) => m.status === 'unavailable').map((m) => m.amc));
  const behind = funds.filter((f) => down.has(f.amc) && (f.published?.nav_date ?? '') < expectedNavDay(nowMs, f.mufapCategory, f.mufapName));
  if (!behind.length) return r;
  const again = await batched(quotes, behind.map((f) => ({ name: f.mufapName, amc: f.amc })), { source: 'amc' }, 'funds').catch(() => null);
  const back = new Set((again?.managers ?? []).filter((m) => m.status === 'ok').map((m) => m.amc));
  if (!back.size) return r;
  return {
    ...r, status: 'ok',
    funds: [...(r.funds ?? []), ...(again.funds ?? [])],
    managers: [...r.managers.filter((m) => !back.has(m.amc)), ...again.managers.filter((m) => back.has(m.amc)).map((m) => ({ ...m, retried: true }))],
  };
}

/**
 * deps: { userId (null = everyone's holdings, the scheduled run), admin (service-role client),
 *         quotes(body) → Promise<json>, emit(event), now(),
 *         mufapIndex() → Promise<Map<slug, { fund_name, category, amc, nav, repurchase_price, validity_date }>>,
 *         generate(prompt) → Promise<string> (Gemini with URL context; absent = managers behind a challenge wait),
 *         research(prompt) → Promise<{ text, hosts }> (Gemini with URL context + Google Search: the last-resort reader of
 *         official pages for whatever is still missing or behind, aiFallback.js; absent = no AI fallback),
 *         scope: 'all' | 'psx' | 'funds' (what to refresh; the phone's refresh window),
 *         live: true = also read EVERY held price from its official page (PSX / the fund manager's site), not only what
 *         is missing or behind; only a newer price is saved,
 *         pages: [{ url, title, tables, text }] = managers' price pages as the phone's browser saw them (phonePage.js),
 *         takeAi() → Promise<{ used, limit } | null>: takes one unit of the user's daily AI allowance (null = used up),
 *         google: { limited, search } set by index.ts when Google answered 429 (shown on the phone) }
 * Returns the finished run row.
 */
export async function refresh({ userId = null, admin, quotes, emit = () => {}, now = () => Date.now(), mufapIndex = async () => new Map(), generate = null, research = null, scope = 'all', live = false, takeAi = null, google = null, pages = [] }) {
  scope = ['psx', 'funds'].includes(scope) ? scope : 'all';
  live = live === true;
  const t0 = now();
  const since = (t) => now() - t;
  const scheduled = userId === null;

  // One at a time (per user, or for the schedule); a double tap gets the run in progress.
  let lastQ = admin.from('market_refresh_runs').select('id, status, requested_at');
  lastQ = scheduled ? lastQ.is('user_id', null) : lastQ.eq('user_id', userId);
  const { data: last } = await lastQ.order('requested_at', { ascending: false }).limit(1).maybeSingle();
  if (last) {
    const age = now() - Date.parse(last.requested_at);
    if ((last.status === 'running' && age < STALE_RUN_MS) || age < MIN_GAP_MS) {
      const err = new Error(last.status === 'running' ? 'A refresh is already running.' : 'Prices were refreshed a few seconds ago.');
      err.status = 429;
      throw err;
    }
  }

  // Runs cut off by the platform or a stalled database stay "running" for ever: close this caller's (writes only then).
  try {
    let stuck = admin.from('market_refresh_runs').update({ status: 'failed', finished_at: new Date(now()).toISOString(), details: { error: 'The refresh was interrupted.' } })
      .eq('status', 'running').lt('requested_at', new Date(now() - ABANDONED_MS).toISOString());
    stuck = scheduled ? stuck.is('user_id', null) : stuck.eq('user_id', userId);
    await stuck;
  } catch { /* tidying up never stops a refresh */ }

  const { data: run, error: runErr } = await admin.from('market_refresh_runs')
    .insert({ user_id: userId, kind: scheduled ? 'scheduled' : 'user' }).select('id, requested_at').single();
  if (runErr) throw runErr;
  emit({ type: 'start', run_id: run.id, at: run.requested_at });

  const details = { steps: [], request: { scope, live } };
  const step = (name, started, extra = {}) => { const s = { name, ms: since(started), ...extra }; details.steps.push(s); return s; };

  try {
    const tH = now();
    const { data: targets, error: tErr } = await admin.rpc('market_refresh_targets', { p_user: userId });
    if (tErr) throw tErr;
    const symbols = scope === 'funds' ? [] : targets?.psx ?? [];
    // MUFAP's own name, category and manager for each held fund, from its link; Fintraxa's as a fallback.
    const heldFunds = scope === 'psx' ? [] : targets?.funds ?? [];
    const index = heldFunds.length ? await mufapIndex().catch(() => new Map()) : new Map();
    const funds = heldFunds.map((f) => {
      const m = f.slug ? index.get(f.slug) : null;
      // The manager comes from Fintraxa's own fund record when MUFAP's list doesn't give one (late feed, fund not
      // listed), so the managers' own price pages are always asked — no dependence on MUFAP (owner, 2026-11-22).
      return { ...f, mufapName: m?.fund_name ?? f.name, mufapCategory: m?.category ?? f.category ?? '', amc: m?.amc ?? f.amc_name ?? null, published: publishedPick(m) };
    });
    emit({ type: 'holdings', ...step('holdings', tH), psx: symbols, funds: funds.map((f) => f.name) });

    // The phone's own read of a manager's page (MCB: a bot check, UBL: open only inside Pakistan). Checked; phonePage.js.
    const phone = { rows: [], managers: [] };
    if (pages.length) {
      const tP = now();
      for (const amc of Object.keys(PHONE_PAGES)) {
        const page = pageFor(pages, amc);
        const list = page ? funds.filter((f) => f.amc === amc) : [];
        if (!list.length) continue;
        const lastP = await lastPrices(admin, list);
        const r = matchPhonePage(page, list.map((f) => ({ id: f.id, name: f.mufapName, alt: f.name, amc, category: f.mufapCategory })), {
          today: new Date(now() + 5 * 3_600_000).toISOString().slice(0, 10), last: lastP,
        });
        phone.rows.push(...r.rows);
        phone.managers.push({ amc, id: PHONE_PAGES[amc].id, via: 'phone', status: r.status, matched: r.matched, requested: r.requested, url: PHONE_PAGES[amc].url, ...(r.error ? { error: r.error } : {}) });
        emit({ type: 'source', source: 'amc_phone', ...step('amc_phone', tP, { status: r.status, matched: r.matched, requested: r.requested }) });
      }
    }
    const phoneHas = new Set(phone.rows.map((r) => `${fundNorm(r.name)}|${r.amc}`));

    // ── fetch, in parallel; each source reports as soon as it lands ──
    const tF = now();
    const wanted = funds.map((f) => ({ name: f.mufapName, category: f.mufapCategory }));
    const managed = funds.filter((f) => f.amc).map((f) => ({ name: f.mufapName, amc: f.amc }));
    const psxJob = batched(quotes, symbols, { source: 'psx' }, 'symbols').then((r) => {
      if (!r) return null;
      const ok = (r.quotes ?? []).filter((q) => q.status === 'ok');
      emit({ type: 'source', source: 'psx', ...step('psx', tF, { requested: symbols.length, ok: ok.length }), quotes: r.quotes ?? [] });
      return r;
    });
    const tab = (n) => batched(quotes, wanted, { source: 'mufap', tab: n }, 'funds').then((r) => {
      if (!r) return null;
      emit({ type: 'source', source: `mufap_tab${n}`, ...step(`mufap_tab${n}`, tF, { status: r.status, matched: (r.funds ?? []).length }), status: r.status, error: r.error ?? null });
      return r;
    });
    const amcJob = (async () => {
      const r = await batched(quotes, managed.filter((f) => !READ_VIA_AI[f.amc] && !phoneHas.has(`${fundNorm(f.name)}|${f.amc}`)), { source: 'amc' }, 'funds');
      return retryManagers(r, funds.filter((f) => !phoneHas.has(`${fundNorm(f.mufapName)}|${f.amc}`)), quotes, now());
    })().then((r) => {
      if (!r) return null;
      emit({ type: 'source', source: 'amc', ...step('amc', tF, { status: r.status, matched: (r.funds ?? []).length, requested: managed.length }), status: r.status, managers: r.managers ?? [] });
      return r;
    });
    // Managers behind a bot challenge: their own page, read through Gemini's URL context (checked; amcReader.js).
    // Skipped for the funds the phone already read from the page itself.
    const viaAi = managed.filter((f) => READ_VIA_AI[f.amc] && !phoneHas.has(`${fundNorm(f.name)}|${f.amc}`));
    const aiJob = (async () => {
      if (!viaAi.length || !generate) return null;
      const lastByName = await lastPrices(admin, funds.filter((f) => READ_VIA_AI[f.amc]));
      const r = await readManagersViaAi(viaAi, { generate, today: new Date(now() + 5 * 3_600_000).toISOString().slice(0, 10), last: lastByName, nowMs: now() });
      emit({ type: 'source', source: 'amc_ai', ...step('amc_ai', tF, { matched: r.funds.length, requested: viaAi.length }), managers: r.managers });
      return r;
    })();
    const names = ['psx', 'mufap_tab1', 'mufap_tab3', 'amc', 'amc_ai'];
    const settled = await Promise.allSettled([psxJob, tab(1), tab(3), amcJob, aiJob]);
    const [psxRes, t1Res, t3Res, amcRes, aiRes] = settled.map((s) => (s.status === 'fulfilled' ? s.value : { failed: String(s.reason?.message ?? s.reason) }));
    settled.forEach((s, i) => {
      if (s.status === 'rejected') emit({ type: 'source', source: names[i], status: 'unavailable', error: String(s.reason?.message ?? s.reason) });
    });

    // ── shape the rows to save ──
    const psxRows = (psxRes?.quotes ?? []).filter((q) => q.status === 'ok' && q.price > 0 && q.as_of)
      .map((q) => ({ symbol: q.symbol, day: q.as_of, close: q.price, change: q.change, change_pct: q.change_pct }));
    const byKey = (res) => new Map((res?.funds ?? []).map((r) => [fundKey(r.name, r.category), r]));
    const m1 = byKey(t1Res); const m3 = byKey(t3Res);
    // Per fund the newest of the managers' readings (worker, phone, Gemini); the first on a tie.
    const mA = new Map();
    for (const r of [...(amcRes?.funds ?? []), ...phone.rows, ...(aiRes?.funds ?? [])]) {
      const k = `${fundNorm(r.name)}|${r.amc}`;
      if (!mA.has(k) || (r.validity_date ?? '') > (mA.get(k).validity_date ?? '') || (r.validity_date === mA.get(k).validity_date && betterKind(mA.get(k), r))) mA.set(k, r);
    }
    const fundRows = [];
    const fundResults = funds.map((f) => {
      const k = fundKey(f.mufapName, f.mufapCategory);
      const picked = pickNewest(newerOf(pickFund(m1.get(k), m3.get(k)), f.published), f.amc ? mA.get(`${fundNorm(f.mufapName)}|${f.amc}`) : null);
      if (picked?.nav_date && picked.price > 0) {
        fundRows.push({
          fund_id: f.id, nav_date: picked.nav_date, price: picked.price, kind: picked.kind,
          source: picked.source, slug: picked.source === 'amc' ? (picked.source_url ?? f.slug) : f.slug,
        });
      }
      return { id: f.id, name: f.name, amc: f.amc, amc_code: f.amc_code ?? null, ...(picked ?? { status: 'not_found' }) };
    });

    // ── last resort: Gemini reads the official pages for whatever is still missing or behind (aiFallback.js) ──
    const ai = await fillWithAi({ admin, userId, scheduled, research, now, emit, step, symbols, funds, psxRows, fundRows, fundResults, live, takeAi, google });

    await refuseJumps(admin, funds, fundRows, fundResults);

    const tS = now();
    emit({ type: 'saving', psx: psxRows.length, funds: fundRows.length });
    const { data: saved, error: sErr } = await admin.rpc('market_refresh_save', { p_user: userId, p_psx: psxRows, p_funds: fundRows });
    if (sErr) throw sErr;
    step('save', tS, saved);

    await reportStored(admin, fundResults);
    // Behind, and its manager's site never answered this run: said so in the report, not counted as updated.
    const sites = [...(amcRes?.managers ?? []), ...phone.managers, ...(aiRes?.managers ?? [])];
    const silent = (amc) => sites.some((m) => m.amc === amc) && !sites.some((m) => m.amc === amc && m.status === 'ok');
    funds.forEach((f, i) => {
      const r = fundResults[i];
      if (silent(f.amc) && r.nav_date && r.nav_date < expectedNavDay(now(), f.mufapCategory, f.mufapName)) r.unreached = true;
    });

    const mufapStatus = [t1Res?.status, t3Res?.status].filter(Boolean);
    const psxOk = !symbols.length || new Set(psxRows.map((r) => r.symbol)).size === symbols.length;
    const savedIds = new Set(fundRows.map((r) => r.fund_id));
    const fundsOk = funds.every((f) => savedIds.has(f.id));
    const status = psxOk && fundsOk ? 'ok' : (psxRows.length || fundRows.length) ? 'partial' : 'failed';
    const aiQuote = new Map(ai.psx.map((q) => [q.symbol, q]));
    const quoted = new Set((psxRes?.quotes ?? []).map((q) => String(q.symbol).toUpperCase()));
    details.psx = [
      ...(psxRes?.quotes ?? []).map((q) => {
        const a = aiQuote.get(String(q.symbol).toUpperCase());
        if (a) return { symbol: q.symbol, status: 'ok', price: a.price, change_pct: a.change_pct, as_of: a.as_of, as_of_text: 'PSX company page, read by Google AI', via: 'ai', source_url: a.source_url };
        return { symbol: q.symbol, status: q.status, price: q.price ?? null, change_pct: q.change_pct ?? null, as_of: q.as_of ?? null, as_of_text: q.as_of_text ?? null };
      }),
      // The worker did not answer at all: every held symbol is still reported, read by AI or not.
      ...symbols.filter((s) => !quoted.has(s)).map((s) => {
        const a = aiQuote.get(s);
        return a ? { symbol: s, status: 'ok', price: a.price, change_pct: a.change_pct, as_of: a.as_of, as_of_text: 'PSX company page, read by Google AI', via: 'ai', source_url: a.source_url }
          : { symbol: s, status: 'unavailable', price: null, change_pct: null, as_of: null, as_of_text: null };
      }),
    ];
    // Only when the model was considered (a JSON null would read as set to the cooldown query).
    if (ai.details) details.ai = ai.details;
    details.funds = fundResults;
    details.mufap = {
      status: mufapStatus.includes('ok') ? 'ok' : mufapStatus[0] ?? (funds.length ? 'unavailable' : 'none'),
      error: [t1Res, t3Res].map((r) => r?.error ?? r?.failed).find(Boolean) ?? null,
      ray: [t1Res, t3Res].map((r) => r?.ray).find(Boolean) ?? null,
    };
    details.amc = {
      status: amcRes?.status ?? (managed.length ? 'unavailable' : 'none'),
      managers: [...(amcRes?.managers ?? []), ...phone.managers, ...(aiRes?.managers ?? [])],
      unsupported: (amcRes?.unsupported ?? []).filter((a) => !(READ_VIA_AI[a] && aiRes?.managers?.length)),
      error: amcRes?.failed ?? aiRes?.failed ?? null,
    };

    const finished = {
      finished_at: new Date(now()).toISOString(), status, duration_ms: since(t0),
      psx_requested: symbols.length, psx_updated: new Set(psxRows.map((r) => r.symbol)).size,
      mufap_requested: funds.length, mufap_updated: funds.filter((f) => savedIds.has(f.id)).length, details,
    };
    const close = () => admin.from('market_refresh_runs').update(finished).eq('id', run.id).select('*').single();
    let { data: row, error: cErr } = await close();
    if (cErr) ({ data: row, error: cErr } = await close()); // the prices are saved; the row must not stay "running"
    emit({ type: 'done', run: row ?? { id: run.id, ...finished } });
    return row ?? { id: run.id, ...finished };
  } catch (error) {
    const message = String(error?.message ?? error);
    details.error = message;
    await admin.from('market_refresh_runs').update({ finished_at: new Date(now()).toISOString(), status: 'failed', duration_ms: since(t0), details }).eq('id', run.id);
    emit({ type: 'error', message });
    throw error;
  }
}

/**
 * The last gate before saving, for every source: a price that cannot follow the one on file (plausibleNav; e.g. a page
 * that swapped its columns) is not saved, and the fund keeps its stored price (reportStored). Stored prices older than
 * 10 days are no guide. Changes both lists in place.
 */
async function refuseJumps(admin, funds, fundRows, fundResults) {
  try {
    if (!fundRows.length) return;
    const last = await lastPrices(admin, funds);
    for (let i = fundRows.length - 1; i >= 0; i--) {
      const r = fundRows[i]; const f = funds.find((x) => x.id === r.fund_id); const prev = last.get(fundNorm(f.mufapName));
      if (!prev || r.nav_date <= prev.date || Date.parse(r.nav_date) - Date.parse(prev.date) > 10 * 86_400_000) continue;
      if (plausibleNav(r.price, r.nav_date, prev, f.mufapCategory, f.mufapName)) continue;
      console.warn('[refresh-prices] price refused', f.name, r.nav_date, r.price, 'after', prev.price);
      fundRows.splice(i, 1);
      const k = fundResults.findIndex((x) => x.id === f.id && x.nav_date === r.nav_date && x.price === r.price);
      if (k >= 0) fundResults[k] = { id: f.id, name: f.name, amc: f.amc, amc_code: f.amc_code ?? null, status: 'refused', refused: { nav_date: r.nav_date, price: r.price } };
    }
  } catch { /* no stored prices to compare with: the sources' own checks stand */ }
}

/**
 * A fund whose sources gave an older price than the one already on file (another refresh got it first) is reported at the
 * price the app shows, not the older one. Changes `results` in place; never fails a run whose prices are saved.
 */
async function reportStored(admin, results) {
  try {
    if (!results.length) return;
    const { data } = await admin.from('mf_nav_history').select('fund_id, nav_date, price, price_kind, source, source_ref')
      .in('fund_id', results.map((r) => r.id)).is('user_id', null).order('nav_date', { ascending: false }).limit(results.length * 8);
    for (const r of results) {
      const s = newestStored(data, r.id);
      if (!s || (r.nav_date && (s.nav_date < r.nav_date || (s.nav_date === r.nav_date && !betterKind(r, { kind: s.price_kind }))))) continue;
      delete r.status; delete r.via;
      Object.assign(r, { nav_date: s.nav_date, price: Number(s.price), nav: Number(s.price), kind: s.price_kind, source: s.source, source_url: s.source === 'amc' ? s.source_ref : null, stored: true });
    }
  } catch { /* the report keeps what this run read */ }
}

/**
 * After every other source: what is still missing, or older than the day it should be for (expectedPsxDay /
 * expectedNavDay), and not already newer in the database (an earlier refresh), is read again by Gemini from the
 * official pages (aiFallback.js). Accepted prices are added to psxRows / fundRows (same save, same checks in SQL) and
 * to the fund results. One AI pass per caller per AI_COOLDOWN_MS. Never throws: the run keeps what it had.
 * → { psx: [accepted quote], details: { … } | null }
 */
export async function fillWithAi({ admin, userId, scheduled, research, now, emit, step, symbols, funds, psxRows, fundRows, fundResults, live = false, takeAi = null, google = null }) {
  const none = { psx: [], details: null };
  if (!research || (!symbols.length && !funds.length)) return none;
  const tA = now();
  try {
    const nowMs = now();
    const wantDay = expectedPsxDay(nowMs);
    // Per fund: money-market NAVs are dated a working day ahead (expectedNavDay).
    const wantNav = (f) => expectedNavDay(nowMs, f.mufapCategory, f.mufapName);
    const have = new Map();
    for (const r of psxRows) if (!have.get(r.symbol) || r.day > have.get(r.symbol)) have.set(r.symbol, r.day);
    const picked = new Map(fundResults.map((r) => [r.id, r.nav_date ?? null]));
    // Live (asked for): every held price is read from its official page. Otherwise only what is missing or behind.
    let stocks = live ? [...symbols] : symbols.filter((s) => !have.get(s) || have.get(s) < wantDay);
    let behind = funds.filter((f) => f.amc && (live || !picked.get(f.id) || picked.get(f.id) < wantNav(f)));
    if (!stocks.length && !behind.length) return none;

    // What the database already has (an earlier refresh, the nightly capture): newer there = nothing to ask.
    const lastClose = new Map();
    if (stocks.length) {
      const { data } = await admin.from('psx_price_history').select('symbol, price_date, close')
        .in('symbol', stocks).order('price_date', { ascending: false }).limit(stocks.length * 6);
      for (const r of data ?? []) if (!lastClose.has(r.symbol)) lastClose.set(r.symbol, { close: Number(r.close), date: r.price_date });
    }
    const lastNav = new Map();
    if (behind.length) {
      const { data } = await admin.from('mf_nav_history').select('fund_id, nav_date, price, price_kind')
        .in('fund_id', behind.map((f) => f.id)).is('user_id', null).order('nav_date', { ascending: false }).limit(behind.length * 6);
      for (const f of behind) { const r = newestStored(data, f.id); if (r) lastNav.set(f.id, { price: Number(r.price), date: r.nav_date }); }
    }
    const later = (a, b) => (!a ? b ?? null : !b ? a : a > b ? a : b);
    if (!live) {
      stocks = stocks.filter((s) => (later(have.get(s), lastClose.get(s)?.date) ?? '') < wantDay);
      behind = behind.filter((f) => (later(picked.get(f.id), lastNav.get(f.id)?.date) ?? '') < wantNav(f));
      if (!stocks.length && !behind.length) return none;
    }

    // A double tap or a retry does not ask the model again for a while.
    // Only runs where the model was actually asked (`groups` set) count — a skipped run does not extend the wait.
    // A live read the user asked for waits less than the automatic one.
    let recent = admin.from('market_refresh_runs').select('id').not('details->ai->groups', 'is', null)
      .gte('requested_at', new Date(nowMs - (live ? AI_LIVE_COOLDOWN_MS : AI_COOLDOWN_MS)).toISOString());
    recent = scheduled ? recent.is('user_id', null) : recent.eq('user_id', userId);
    const { data: tried } = await recent.limit(1);
    if (tried?.length) {
      const details = { at: new Date(nowMs).toISOString(), skipped: 'cooldown', asked: { psx: stocks.length, funds: behind.length } };
      emit({ type: 'source', source: 'ai', ...step('ai', tA, { skipped: 'cooldown' }) });
      return { psx: [], details };
    }

    // The user's daily allowance of AI passes (ai_usage 'prices'); the schedule has none.
    let usage = null;
    if (takeAi) {
      usage = await takeAi();
      if (!usage) {
        const details = { at: new Date(nowMs).toISOString(), skipped: 'daily_limit', asked: { psx: stocks.length, funds: behind.length } };
        emit({ type: 'source', source: 'ai', ...step('ai', tA, { skipped: 'daily_limit' }) });
        return { psx: [], details };
      }
    }
    emit({ type: 'ai_start', live, usage, psx: stocks, funds: behind.map((f) => f.name) });
    const r = await aiFallback({
      research, now: nowMs, live,
      stocks: stocks.map((s) => ({ symbol: s, have: later(have.get(s), lastClose.get(s)?.date), last: lastClose.get(s) ?? null })),
      funds: behind.map((f) => ({ name: f.mufapName, amc: f.amc, category: f.mufapCategory, have: later(picked.get(f.id), lastNav.get(f.id)?.date), last: lastNav.get(f.id) ?? null })),
    });

    for (const q of r.psx) {
      // The official page's read replaces another source's price for the same session (one row per symbol and day).
      for (let i = psxRows.length - 1; i >= 0; i--) if (psxRows[i].symbol === q.symbol && psxRows[i].day === q.as_of) psxRows.splice(i, 1);
      psxRows.push({ symbol: q.symbol, day: q.as_of, close: q.price, change: q.change, change_pct: q.change_pct });
    }
    const fundNorm = (s) => String(s ?? '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
    for (const row of r.funds) {
      const f = behind.find((x) => x.amc === row.amc && fundNorm(x.mufapName) === fundNorm(row.name));
      if (!f) continue;
      fundRows.push({ fund_id: f.id, nav_date: row.validity_date, price: row.price, kind: row.kind, source: row.source, slug: row.source_url });
      const i = fundResults.findIndex((x) => x.id === f.id);
      if (i >= 0) {
        const { status: _drop, ...base } = fundResults[i];
        fundResults[i] = { ...base, nav_date: row.validity_date, price: row.price, kind: row.kind, nav: row.nav, source: row.source, source_url: row.source_url, via: 'ai' };
      }
    }
    const details = {
      at: new Date(nowMs).toISOString(), live, expected: { psx: wantDay, funds: Object.fromEntries(behind.map((f) => [f.name, wantNav(f)])) },
      asked: { psx: stocks.length, funds: behind.length }, matched: { psx: r.psx.length, funds: r.funds.length }, groups: r.groups,
      usage, google: google?.limited || google?.search ? { ...google } : undefined,
    };
    emit({ type: 'source', source: 'ai', ...step('ai', tA, { requested: stocks.length + behind.length, matched: r.psx.length + r.funds.length }), groups: r.groups });
    return { psx: r.psx, details };
  } catch (error) {
    const message = String(error?.message ?? error).slice(0, 200);
    emit({ type: 'source', source: 'ai', status: 'unavailable', error: message });
    return { psx: [], details: { at: new Date(now()).toISOString(), error: message } };
  }
}
