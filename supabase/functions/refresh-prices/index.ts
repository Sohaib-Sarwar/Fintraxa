// Edge Function entry: auth, CORS, the streamed response. Logic lives in handler.js (plain JS,
// shared with the Node tests).
//
// Two callers:
//   * the app (Settings > Market prices), with the signed-in user's JWT: that user's holdings,
//     streamed back one JSON object per line as each step finishes.
//   * pg_cron, with the x-cron-secret header (checked against Vault by snapshot_verify_cron_secret,
//     as portfolio-snapshot does): everyone's holdings, answered with the finished run.
// verify_jwt is off because the cron call has no JWT; both paths authenticate here.
import { createClient } from '@supabase/supabase-js';
import { refresh } from './handler.js';
import { aiFallback } from './aiFallback.js';
import { readerPrompt } from './amcReader.js';

const QUOTES_URL = Deno.env.get('MARKET_QUOTES_URL') ?? 'https://pk-finance-cron.pk-microservice.workers.dev/v1/quotes';
const FUNDS_URL = Deno.env.get('MARKET_FUNDS_URL') ?? 'https://nirkh.vercel.app/api/mufap/funds.json';
const SERVER_BUSY = 'Server not responding. Please try again shortly.';
const ALLOWED_ORIGINS = (Deno.env.get('MF_ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);

function cors(origin: string | null) {
  const allow = !ALLOWED_ORIGINS.length || (origin && ALLOWED_ORIGINS.includes(origin)) ? (origin ?? '*') : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function key(legacyName: string, listName: string): string {
  const legacy = Deno.env.get(legacyName);
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get(listName) ?? '{}');
    return keys.default ?? Object.values(keys)[0] as string;
  } catch {
    return '';
  }
}

async function quotes(body: unknown) {
  const res = await fetch(QUOTES_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    // Pages 25 s, a retry pass, then /screener: up to ~85 s when PSX is slow (2026-11-22).
    signal: AbortSignal.timeout(100_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error ?? `market service answered ${res.status}`);
  return json;
}

type FundRow = { slug: string; fund_name: string; category: string; amc?: string; nav?: number | null; repurchase_price?: number | null; validity_date?: string | null };
/** slug → MUFAP's fund name, category, manager and last published price, from the service's fund list (the same slugs mf_funds links to). */
async function mufapIndex() {
  const res = await fetch(FUNDS_URL, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) return new Map();
  const body = await res.json();
  return new Map((body?.data ?? []).map((r: FundRow) => [r.slug, {
    fund_name: r.fund_name, category: r.category, amc: r.amc ?? null, nav: r.nav ?? null, repurchase_price: r.repurchase_price ?? null, validity_date: r.validity_date ?? null,
  }]));
}

/**
 * Gemini with the URL-context tool (Google's fetcher opens the page named in the prompt): reads the official price
 * page of a manager behind a bot challenge (amcReader.js). The key is the Edge Function secret GEMINI_API_KEY.
 */
const GEMINI_KEY = Deno.env.get('GEMINI_API_KEY') ?? '';
const GEMINI_MODEL = Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite';
type GoogleFlags = { limited?: boolean; search?: boolean };
async function generate(prompt: string, flags: GoogleFlags = {}): Promise<string> {
  let last: Error | null = null;
  // The lite model first; the full one when the lite one is overloaded (503) — not on a 429 (the key's quota is shared).
  for (const model of [...new Set([GEMINI_MODEL, 'gemini-3.5-flash'])]) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ url_context: {} }], generationConfig: { temperature: 0 } }),
      signal: AbortSignal.timeout(45_000),
    }).catch((e) => { last = e as Error; return null; });
    if (!res) continue;
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      last = new Error(`Gemini ${res.status}: ${String(body?.error?.message ?? '').slice(0, 160)}`);
      if (res.status === 429) { flags.limited = true; break; }
      continue;
    }
    const meta = body?.candidates?.[0]?.urlContextMetadata?.urlMetadata ?? [];
    if (meta.length && !meta.some((m: { urlRetrievalStatus?: string }) => m.urlRetrievalStatus === 'URL_RETRIEVAL_STATUS_SUCCESS')) throw new Error('The page could not be read.');
    return (body?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
  }
  throw last ?? new Error('Gemini did not answer.');
}
const aiReader = GEMINI_KEY ? generate : null;

/**
 * The last-resort reader (aiFallback.js): Gemini with URL context AND Google Search, so it can open PSX's company pages,
 * a manager's price page or MUFAP's table, and find a manager's page it is not given. Returns the text and the hosts it
 * actually read (url-context retrievals) or cited (search sources), which aiFallback checks against the official domains.
 * Attempts, in order: the lite model with both tools; on a 503 (overloaded) the full model; on a 429 with Google Search
 * (its grounding quota is separate and smaller: seen 2026-12-04, URL-context calls fine, search ones 429) the same model
 * with URL context only — every prompt names the official page (PSX company page, manager's page, MUFAP's table). A 429
 * with URL context only is the key's own quota: stop.
 */
const RESEARCH_MODELS = [...new Set([GEMINI_MODEL, 'gemini-3.5-flash'])];
const hostOf = (u: string) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
async function research(prompt: string, flags: GoogleFlags = {}): Promise<{ text: string; hosts: string[] }> {
  let last: Error | null = null;
  let search = true;
  for (let i = 0; i < RESEARCH_MODELS.length; i++) {
    const model = RESEARCH_MODELS[i];
    const tools = search ? [{ url_context: {} }, { google_search: {} }] : [{ url_context: {} }];
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], tools, generationConfig: { temperature: 0 } }),
      signal: AbortSignal.timeout(40_000),
    }).catch((e) => { last = e as Error; return null; });
    if (!res) continue;
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      last = new Error(`Gemini ${res.status}: ${String(body?.error?.message ?? '').slice(0, 160)}`);
      if (res.status === 429) {
        if (!search) { flags.limited = true; break; }
        flags.search = true;
        search = false; i--; // same model, URL context only
      }
      continue;
    }
    const cand = body?.candidates?.[0] ?? {};
    const hosts = new Set<string>();
    const meta = cand?.urlContextMetadata?.urlMetadata ?? [];
    for (const m of meta) {
      if (m?.urlRetrievalStatus === 'URL_RETRIEVAL_STATUS_SUCCESS') hosts.add(hostOf(m.retrievedUrl ?? ''));
    }
    for (const c of cand?.groundingMetadata?.groundingChunks ?? []) {
      const t = String(c?.web?.title ?? '').toLowerCase().replace(/^www\./, '');
      if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(t)) hosts.add(t);
      const h = hostOf(c?.web?.uri ?? '');
      if (h && !h.endsWith('vertexaisearch.cloud.google.com')) hosts.add(h);
    }
    hosts.delete('');
    // Nothing read and nothing cited: whatever it answered came from no page.
    if (!hosts.size && (meta.length || !search)) throw new Error('The official page could not be read.');
    const text = (cand?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
    return { text, hosts: [...hosts] };
  }
  throw last ?? new Error('Gemini did not answer.');
}
const aiResearch = GEMINI_KEY ? research : null;
/** AI passes (fallback / live read) per user per Pakistan day; the phone shows "AI reads today N / limit". */
const AI_PRICE_LIMIT = Number(Deno.env.get('AI_PRICE_LIMIT') ?? 20);

Deno.serve(async (req) => {
  const base = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: base });
  if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: { ...base, 'Content-Type': 'application/json' } });

  const url = Deno.env.get('SUPABASE_URL')!;
  // Every database call is bounded: a stalled database fails the run with a reason instead of leaving it hanging.
  const bounded = (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(30_000) });
  const admin = createClient(url, key('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'), { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: bounded } });
  const jsonHeaders = { ...base, 'Content-Type': 'application/json' };

  // ── scheduled: everyone's holdings ──
  const cronSecret = req.headers.get('x-cron-secret');
  if (cronSecret) {
    const verify = async () => await admin.rpc('snapshot_verify_cron_secret', { p_secret: cronSecret });
    let { data: ok, error: vErr } = await verify();
    if (vErr) ({ data: ok, error: vErr } = await verify());
    if (vErr) {
      console.error('[refresh-prices] scheduled run: database unavailable', vErr.message);
      return new Response(JSON.stringify({ error: SERVER_BUSY }), { status: 503, headers: jsonHeaders });
    }
    if (ok !== true) return new Response(JSON.stringify({ error: 'Not allowed' }), { status: 401, headers: jsonHeaders });
    // Health check of the AI fallback (operators only: cron secret): read a few given prices through the same checks,
    // save nothing, and show what the model read and from where. Body: { probe: 'ai', stocks: [sym], funds: [{ name, amc, category }] }.
    const body = await req.json().catch(() => ({}));
    if (body?.probe === 'ai') {
      if (!aiResearch) return new Response(JSON.stringify({ error: 'No GEMINI_API_KEY' }), { status: 503, headers: jsonHeaders });
      const reads: unknown[] = [];
      const traced = async (prompt: string) => { const r = await research(prompt); reads.push({ hosts: r.hosts, text: r.text.slice(0, 600) }); return r; };
      const t = Date.now();
      const result = await aiFallback({
        research: traced, now: t,
        stocks: (body.stocks ?? []).slice(0, 3).map((s: string) => ({ symbol: String(s).toUpperCase(), have: null, last: null })),
        funds: (body.funds ?? []).slice(0, 3).map((f: { name: string; amc: string; category?: string }) => ({ name: f.name, amc: f.amc, category: f.category ?? '', have: null, last: null })),
      });
      return new Response(JSON.stringify({ ms: Date.now() - t, result, reads }), { headers: jsonHeaders });
    }
    // Which copy of a page has the prices now (operators only): each URL read once by the URL-context reader, nothing saved.
    // Body: { probe: 'page', urls: [url], names: [fund name], ask?: question about the page instead of the prices }.
    if (body?.probe === 'page') {
      if (!aiReader) return new Response(JSON.stringify({ error: 'No GEMINI_API_KEY' }), { status: 503, headers: jsonHeaders });
      const names = (body.names ?? []).slice(0, 8).map(String);
      const reads = await Promise.all((body.urls ?? []).slice(0, 4).map(async (u: string) => {
        const prompt = body.ask ? `Open ${u} and answer from that page only, copying text exactly as printed: ${String(body.ask).slice(0, 600)}` : readerPrompt(String(u), names);
        try { return { url: u, text: (await generate(prompt)).slice(0, 2500) }; } catch (e) { return { url: u, error: String((e as Error).message) }; }
      }));
      return new Response(JSON.stringify({ reads }), { headers: jsonHeaders });
    }
    try {
      const run = await refresh({ userId: null, admin, quotes, mufapIndex, generate: aiReader, research: aiResearch });
      return new Response(JSON.stringify({ id: run?.id, status: run?.status, psx: run?.psx_updated, funds: run?.mufap_updated, ms: run?.duration_ms }), { headers: jsonHeaders });
    } catch (err) {
      const status = (err as { status?: number })?.status === 429 ? 429 : 500;
      console.error('[refresh-prices] scheduled run', (err as Error).message);
      return new Response(JSON.stringify({ error: String((err as Error).message) }), { status, headers: jsonHeaders });
    }
  }

  // ── a signed-in user: their holdings, streamed ──
  const asUser = createClient(url, key('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS'), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' }, fetch: bounded },
  });
  const { data: auth, error: authErr } = await asUser.auth.getUser();
  // The sign-in service not answering is not an expired session.
  if (!auth?.user && authErr && (!authErr.status || authErr.status >= 500)) {
    return new Response(JSON.stringify({ error: SERVER_BUSY }), { status: 503, headers: jsonHeaders });
  }
  if (!auth?.user) return new Response(JSON.stringify({ error: 'Sign in again.' }), { status: 401, headers: jsonHeaders });

  // What to refresh (the phone's refresh window): { scope: 'all' | 'psx' | 'funds', live: boolean }. Empty body = all.
  const opts = await req.json().catch(() => ({}));
  const scope = ['psx', 'funds'].includes(opts?.scope) ? opts.scope : 'all';
  const live = opts?.live === true;
  // A manager's price page as the phone's browser saw it (phonePage.js): kept small, checked in the handler.
  // `pages` (several managers); app versions before 2026-12-30 send one `page`.
  // deno-lint-ignore no-explicit-any
  const copy = (p: any) => ({
    url: p.url.slice(0, 300), ...(p.error ? { error: String(p.error).slice(0, 160) } : {}), title: String(p.title ?? '').slice(0, 300), text: String(p.text ?? '').slice(0, 150_000),
    tables: Array.isArray(p.tables) ? p.tables.slice(0, 40).map((t: unknown) => (Array.isArray(t) ? t.slice(0, 400).map((r: unknown) => (Array.isArray(r) ? r.slice(0, 16).map((c: unknown) => String(c ?? '').slice(0, 120)) : [])) : [])) : [],
  });
  const pages = (Array.isArray(opts?.pages) ? opts.pages : [opts?.page]).filter((p: unknown) => !!p && typeof p === 'object' && typeof (p as { url?: unknown }).url === 'string').slice(0, 3).map(copy);

  const enc = new TextEncoder();
  // The run belongs to the server, not to the connection: closing the app or losing signal stops the progress lines,
  // not the refresh (waitUntil keeps it alive to save the prices and close its row).
  let open = true;
  let reported = false;
  const stream = new ReadableStream({
    cancel() { open = false; },
    start(controller) {
      const emit = (event: { type?: string }) => {
        if (event?.type === 'error') reported = true;
        if (!open) return;
        try { controller.enqueue(enc.encode(`${JSON.stringify(event)}\n`)); } catch { open = false; }
      };
      const work = (async () => { try {
        // Per request: Google's 429s (shown on the phone) and the user's daily allowance of AI passes.
        const google: GoogleFlags = {};
        const takeAi = async () => {
          const { data: used, error } = await admin.rpc('ai_usage_take', { p_user: auth.user.id, p_action: 'prices', p_limit: AI_PRICE_LIMIT });
          if (error) throw error;
          return used === null ? null : { used, limit: AI_PRICE_LIMIT };
        };
        await refresh({
          userId: auth.user.id, admin, quotes, emit, mufapIndex, scope, live, takeAi, google, pages,
          generate: aiReader ? (p: string) => generate(p, google) : null,
          research: aiResearch ? (p: string) => research(p, google) : null,
        });
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 429) emit({ type: 'busy', message: String((err as Error).message) });
        // The handler reports errors of a started run; one that could not even start is reported here.
        else {
          console.error('[refresh-prices] user run', (err as Error)?.message);
          if (!reported) emit({ type: 'error', message: SERVER_BUSY } as { type: string });
        }
      } finally {
        if (open) { open = false; try { controller.close(); } catch { /* already gone */ } }
      } })();
      // deno-lint-ignore no-explicit-any
      (globalThis as any).EdgeRuntime?.waitUntil(work);
    },
  });
  return new Response(stream, { headers: { ...base, 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } });
});
