/**
 * Xyro on the server: every AI call in Fintraxa goes through this Edge Function with the project's own Gemini key
 * (Edge Function secret GEMINI_API_KEY). The browser never holds a key. Actions:
 *
 *   chat      the assistant's answer, streamed (SSE). The app builds the grounded prompt from the user's own data
 *             (src/lib/xyro/context.js); the server adds its policy and forwards the stream.
 *   insights  structured suggestions for one topic (portfolio | dividends | opportunities) from facts the app computed
 *             exactly (src/lib/ai/facts.js). JSON schema output, then a grounding check: an item that quotes a number
 *             not present in the facts is dropped, so the model can explain figures but never invent them.
 *   news      recent and upcoming news for the user's PSX holdings, grounded with Google Search, with sources.
 *   scan      a receipt, bill or bank alert (image or PDF) → a transaction draft for the user to confirm.
 *   models    the chat models the key can use.
 *
 * Every counted call takes one unit of the user's daily allowance (public.ai_usage_take, LIMITS below).
 * Plain JS with injected fetch, shared with the Node tests (scripts/psx/xyro-function.test.mjs).
 */

export const BASE = 'https://generativelanguage.googleapis.com/v1beta';
/** Calls per user per day (PKT). The key is shared, so one account must not be able to spend it. */
export const LIMITS = { chat: 150, insights: 60, news: 20, scan: 40 };
/** Fastest first; a busy or retired model falls through to the next. (2.5 models were retired for new keys, 2026-12.) */
export const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash'];
export const TOPICS = ['portfolio', 'dividends', 'opportunities'];
export const TONES = ['good', 'watch', 'risk', 'idea'];
export const SCAN_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];
const MAX_SYSTEM = 300_000;
const MAX_TURN = 60_000;
const MAX_FACTS = 40_000;
const MAX_FILE_B64 = 7_000_000; // ≈ 5 MB file

export class HttpError extends Error {
  constructor(status, reason, message) { super(message); this.status = status; this.reason = reason; }
}
const bad = (message) => new HttpError(400, 'bad_request', message);
const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** Today in Pakistan (the app's day). */
export const todayPkt = (now = Date.now()) => new Date(now + 5 * 3_600_000).toISOString().slice(0, 10);
const dayDiff = (a, b) => (Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The model chain for a request: a valid requested model first, then the defaults. */
export function modelChain(requested, preferred = MODELS[0]) {
  const ok = (m) => typeof m === 'string' && /^gemini-[\w.-]{1,60}$/.test(m);
  return [...new Set([requested, preferred, ...MODELS].filter(ok))];
}

// ─── chat ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Added to every chat: Xyro answers about money and this app, so the key cannot be used as a free general chatbot. */
export const CHAT_POLICY = [
  'Server policy (Fintraxa):',
  '- You only help with the user\'s own finances, investing and personal-finance concepts, Pakistan\'s markets and taxes, and how to use Fintraxa.',
  '  Decline anything else in one friendly line and offer a money question instead.',
  '- Educational information only, never personalised investment advice; for buy/sell questions describe what the data shows and say so in one line.',
].join('\n');

/** Clean the chat request the app sent: text only, bounded sizes, no tools. → { model, request } */
export function prepareChat(body, preferred) {
  const r = body?.request;
  if (!isObj(r)) throw bad('Missing request.');
  const system = String(r.systemInstruction?.parts?.[0]?.text ?? '');
  if (!system || system.length > MAX_SYSTEM) throw bad('The data summary is missing or too large.');
  const contents = (Array.isArray(r.contents) ? r.contents : []).slice(-40).map((c) => ({
    role: c?.role === 'model' ? 'model' : 'user',
    parts: [{ text: String(c?.parts?.[0]?.text ?? '').slice(0, MAX_TURN) }],
  })).filter((c) => c.parts[0].text);
  if (!contents.length || contents.at(-1).role !== 'user') throw bad('A question is needed.');
  const g = isObj(r.generationConfig) ? r.generationConfig : {};
  const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
  const t = g.thinkingConfig;
  const thinking = isObj(t) && ['minimal', 'low', 'medium', 'high'].includes(t.thinkingLevel) ? { thinkingLevel: t.thinkingLevel }
    : isObj(t) && Number.isInteger(t.thinkingBudget) && t.thinkingBudget >= 0 && t.thinkingBudget <= 2048 ? { thinkingBudget: t.thinkingBudget } : null;
  return {
    model: modelChain(body.model, preferred)[0],
    request: {
      systemInstruction: { parts: [{ text: system }, { text: CHAT_POLICY }] },
      contents,
      generationConfig: {
        temperature: num(g.temperature, 0, 1, 0.2), topP: num(g.topP, 0, 1, 0.9), maxOutputTokens: num(g.maxOutputTokens, 64, 4096, 2048),
        ...(thinking ? { thinkingConfig: thinking } : {}),
      },
    },
  };
}

/**
 * Google's error → what the app may see. Problems with the server's key are not the user's to fix, so they become
 * 503 "not available"; a thinking-setting refusal keeps Google's words (the app retries without it).
 */
export function publicError(status, body) {
  const msg = String(body?.error?.message ?? '');
  const detail = JSON.stringify(body?.error?.details ?? '');
  if ((status === 400 && /api key|API_KEY/i.test(msg + detail)) || status === 401 || status === 403) {
    return { status: 503, body: { error: { code: 503, reason: 'not_configured', message: 'Xyro is not available right now.' } } };
  }
  if (status === 400 && /thinking/i.test(msg)) return { status: 400, body: { error: { code: 400, reason: 'thinking', message: msg.slice(0, 300) } } };
  if (status === 429) return { status: 429, body: { error: { code: 429, reason: 'busy', message: 'The AI service is busy. Try again in a minute.' } } };
  if (status === 404) return { status: 404, body: { error: { code: 404, reason: 'model', message: 'That model is not available.' } } };
  if (status >= 500) return { status: 503, body: { error: { code: 503, reason: 'unavailable', message: 'The AI service is busy right now.' } } };
  return { status: 400, body: { error: { code: 400, reason: 'request', message: msg ? msg.slice(0, 300) : 'The request was not accepted.' } } };
}

// ─── one-shot JSON calls (insights, news, scan) ─────────────────────────────────────────────────────────────────────

/**
 * POST generateContent down the model chain: a busy (429/5xx) or missing (404) model gives way to the next one, and a
 * model that is only briefly overloaded (503) gets one more try after a short pause. The error reported is the most
 * useful one seen (busy / quota beats "model not found", which only means a retired fallback).
 * → { json, model }  (json = Google's response body)
 */
export async function generate({ key, models, request, fetchImpl = globalThis.fetch, timeoutMs = 45_000, pauseMs = 1500 }) {
  let last = null;
  const keep = (e) => { if (!last || last.status === 404 || e.status !== 404) last = e; };
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let res;
      try {
        res = await fetchImpl(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        keep({ status: 503, body: {} });
        break;
      }
      const body = await res.json().catch(() => ({}));
      if (res.ok) return { json: body, model };
      console.warn(`gemini ${model} ${res.status}: ${String(body?.error?.message ?? '').slice(0, 200)}`);
      keep({ status: res.status, body });
      if (res.status === 503 && attempt === 0) { await new Promise((r) => setTimeout(r, pauseMs)); continue; }
      break;
    }
    if (![404, 429, 500, 502, 503, 504].includes(last?.status)) break;
  }
  const e = publicError(last?.status ?? 503, last?.body ?? {});
  throw new HttpError(e.status, e.body.error.reason, e.body.error.message);
}

/** The text of a generateContent answer (thoughts left out). */
export function answerText(json) {
  if (json?.promptFeedback?.blockReason) return '';
  return (json?.candidates?.[0]?.content?.parts ?? []).map((p) => (p.thought ? '' : p.text ?? '')).join('');
}

/** The first JSON object in a text (models sometimes wrap it in a code fence). */
export function parseJson(text) {
  const s = String(text ?? '');
  const i = s.indexOf('{'); const j = s.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try { return JSON.parse(s.slice(i, j + 1)); } catch { return null; }
}

// ─── insights ───────────────────────────────────────────────────────────────────────────────────────────────────────

const INSIGHT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    headline: { type: 'STRING', description: 'One sentence: the most useful thing to know.' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          detail: { type: 'STRING' },
          tone: { type: 'STRING', enum: TONES },
          symbols: { type: 'ARRAY', items: { type: 'STRING' } },
          ask: { type: 'STRING', description: 'A short follow-up question the user could ask Xyro.' },
        },
        required: ['title', 'detail', 'tone'],
      },
    },
  },
  required: ['headline', 'items'],
};

const SHARED_RULES = [
  'You are Xyro, the analyst inside Fintraxa, a personal finance app for an investor in Pakistan (PKR, PSX shares, mutual funds).',
  'You receive FACTS that the app computed exactly from the user\'s own records and the published market data.',
  'Rules:',
  '- Use only FACTS. Quote figures exactly as written there (amounts as "Rs 1,234,567", percentages as given). Never calculate, round differently, estimate or invent a number; if a point needs a number that is not in FACTS, make the point without it.',
  '- Name holdings by their symbol or fund name from FACTS only.',
  '- A minus sign in FACTS marks a loss. When you call something a loss, drop the minus (write "a loss of Rs 14,755", never "a loss of -Rs 14,755").',
  '- Be concrete: write the figure itself ("a P/E of 7.29", "a dividend yield of 9.23%", "58.2% of the portfolio"), never vague words like "its percentage" or "the billion figure".',
  '- Plain, specific, calm language. No hype, no emoji, no exclamation marks. Each detail 1-2 sentences. Short company names (Meezan Bank, not Meezan Bank Limited).',
  '- tone: good = working well; watch = worth keeping an eye on; risk = a real concentration or loss risk; idea = something to research.',
  '- Educational only, not personalised investment advice: say "consider", "worth researching", never "buy" or "sell".',
];

const TOPIC_RULES = {
  portfolio: [
    'Task: review this portfolio\'s health and diversification in 4-5 items.',
    'Cover, where FACTS support it: concentration in one holding or one sector (diversification.score is 0-100, higher is better spread), the mix between shares, mutual funds and savings, sectors with no exposure, the biggest gains and losses, and holdings whose dividend yield or P/E stands out.',
  ],
  dividends: [
    'Task: explain the user\'s dividend income in 3-5 items.',
    'Cover, where FACTS support it: each announced dividend that is coming (when, how much after tax, and that shares must be held through the last cum date to be entitled), the total expected, the income received in the last 12 months and which stocks drive it, and dividend yields worth noting.',
    'If nothing is announced, say so plainly and focus on the past 12 months and yields.',
  ],
  opportunities: [
    'Task: suggest 3-5 ideas worth researching that would make this portfolio better diversified.',
    'Pick only from FACTS.candidates (shares) and FACTS.fundCandidates (funds). They were screened by the app: KSE-100 members with a P/E of at most 15 and a dividend yield of 4% to 20% and enough trading volume, in sectors the user does not hold; funds in categories the user does not hold, by 1-year return.',
    'For each idea: the title is the symbol and short name (e.g. "FFC: Fauji Fertilizer"); the detail says which gap it fills (a sector or asset class the user does not hold), quotes its P/E, dividend yield and 1-year change from FACTS, and names one thing to check. Put the symbol in symbols. tone is always "idea". ask is a short question about the user’s own portfolio.',
  ],
};

/** → { model, request } for an insights topic. */
export function prepareInsights(body, preferred, today = todayPkt()) {
  const topic = body?.topic;
  if (!TOPICS.includes(topic)) throw bad('Unknown topic.');
  if (!isObj(body.facts)) throw bad('Missing facts.');
  const facts = JSON.stringify(body.facts);
  if (facts.length > MAX_FACTS) throw bad('Too many facts.');
  return {
    models: modelChain(body.model, preferred),
    request: {
      systemInstruction: { parts: [{ text: [...SHARED_RULES, ...TOPIC_RULES[topic], `Today is ${today}.`].join('\n') }] },
      contents: [{ role: 'user', parts: [{ text: `FACTS\n${facts}` }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 2048, responseMimeType: 'application/json', responseSchema: INSIGHT_SCHEMA },
    },
  };
}

/** Every number in a value (strings like "Rs 1,234.50" or "12.5%" included). */
export function numbersOf(value, out = []) {
  if (typeof value === 'number' && Number.isFinite(value)) out.push(value);
  else if (typeof value === 'string') for (const m of value.matchAll(/-?\d[\d,]*(?:\.\d+)?/g)) out.push(Number(m[0].replace(/,/g, '')));
  else if (Array.isArray(value)) value.forEach((v) => numbersOf(v, out));
  else if (isObj(value)) Object.values(value).forEach((v) => numbersOf(v, out));
  return out;
}

/**
 * Numbers in a sentence that FACTS do not contain. Counts, days and years (whole numbers under 100 that are not a
 * percentage or an amount, 1990-2100, and 100 itself as in "out of 100") are ignored; anything else must match a
 * fact: within 0.06 for small figures (rounding of a percentage) or 0.5% for amounts. Signs are ignored ("a loss of
 * 4.2%" for -4.2).
 */
export function ungrounded(text, factNumbers) {
  const facts = factNumbers.map((n) => Math.abs(n));
  const s = String(text ?? '');
  const out = [];
  for (const m of s.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const raw = m[0];
    const n = Number(raw.replace(/,/g, ''));
    if (!Number.isFinite(n)) continue;
    const whole = !raw.includes('.');
    const percent = /^\s?(%|percent)/i.test(s.slice(m.index + raw.length, m.index + raw.length + 9));
    const money = /Rs\.?\s?-?$/i.test(s.slice(Math.max(0, m.index - 5), m.index));
    if (whole && !percent && !money && (n < 100 || n === 100 || (n >= 1990 && n <= 2100))) continue;
    const ok = facts.some((f) => (n < 1000 ? Math.abs(f - n) <= 0.06 || (whole && Math.abs(f - n) < 0.5) : Math.abs(f - n) <= Math.max(1, f * 0.005)));
    if (!ok) out.push(raw);
  }
  return out;
}

/** The model's JSON → the checked insight shown in the app. → { headline, items, dropped } */
export function checkInsights(raw, facts, topic) {
  const factNumbers = numbersOf(facts);
  const known = symbolsOf(facts);
  let dropped = 0;
  const items = [];
  for (const it of (Array.isArray(raw?.items) ? raw.items : []).slice(0, 8)) {
    const title = str(it?.title, 90);
    const detail = str(it?.detail, 420);
    if (!title || !detail) { dropped += 1; continue; }
    if (ungrounded(`${title} ${detail}`, factNumbers).length) { dropped += 1; continue; }
    const tone = topic === 'opportunities' ? 'idea' : TONES.includes(it?.tone) ? it.tone : 'watch';
    const symbols = [...new Set((Array.isArray(it?.symbols) ? it.symbols : []).map((s) => str(s, 60))
      .map((s) => (known.has(s) && s !== s.toLowerCase() ? s : known.has(s.toUpperCase()) ? s.toUpperCase() : null)).filter(Boolean))].slice(0, 4);
    const ask = str(it?.ask, 140);
    items.push({ title, detail, tone, symbols, ...(ask ? { ask } : {}) });
    if (items.length === 6) break;
  }
  let headline = str(raw?.headline, 220);
  if (!headline || ungrounded(headline, factNumbers).length) headline = items[0]?.title ?? '';
  return { headline, items, dropped };
}

/** Symbols and fund names that appear in FACTS (anything under a key named symbol or name). */
export function symbolsOf(value, out = new Set()) {
  if (Array.isArray(value)) value.forEach((v) => symbolsOf(v, out));
  else if (isObj(value)) {
    for (const [k, v] of Object.entries(value)) {
      if ((k === 'symbol' || k === 'name') && typeof v === 'string') { out.add(v); out.add(v.toUpperCase()); } else symbolsOf(v, out);
    }
  }
  return out;
}

// ─── news ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** → { models, request, holdings } for recent and upcoming news on held companies. */
export function prepareNews(body, preferred, today = todayPkt()) {
  const holdings = (Array.isArray(body?.holdings) ? body.holdings : [])
    .map((h) => ({ symbol: str(h?.symbol, 12).toUpperCase(), name: str(h?.name, 90) }))
    .filter((h) => /^[A-Z0-9]{1,12}$/.test(h.symbol)).slice(0, 8);
  if (!holdings.length) throw bad('No holdings to look up.');
  const list = holdings.map((h) => `- ${h.symbol}: ${h.name || h.symbol} (listed on the Pakistan Stock Exchange)`).join('\n');
  const prompt = [
    `Today is ${today}. Search the web for news about these companies listed on the Pakistan Stock Exchange:`,
    list,
    'Find, for each company where something exists: news from the last 30 days (financial results, dividends or bonus shares, board decisions, big contracts, regulatory or sector news that names the company) and events scheduled in the next 45 days (board meetings, AGMs, book closures, result dates).',
    'Use only what the search results say. Skip a company when nothing relevant and recent is found. Do not give opinions or advice.',
    'Answer with JSON only, exactly: {"items":[{"symbol":"<symbol>","kind":"news"|"upcoming","date":"YYYY-MM-DD"|null,"title":"<short headline>","summary":"<one or two plain sentences>","source":"<publisher name>"}]}',
    'At most 10 items, newest first, upcoming events first.',
  ].join('\n');
  return {
    holdings,
    models: modelChain(body.model, preferred),
    request: { contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.2, maxOutputTokens: 2048 } },
  };
}

/** Google's grounded answer → { items, sources, queries }; items only for the user's symbols and in the date window. */
export function checkNews(json, holdings, today = todayPkt()) {
  const allowed = new Set(holdings.map((h) => h.symbol));
  const parsed = parseJson(answerText(json));
  const items = [];
  for (const it of (Array.isArray(parsed?.items) ? parsed.items : [])) {
    const symbol = str(it?.symbol, 12).toUpperCase();
    const title = str(it?.title, 140);
    const summary = str(it?.summary, 360);
    if (!allowed.has(symbol) || !title) continue;
    const date = ISO.test(String(it?.date ?? '')) ? it.date : null;
    if (date && (dayDiff(date, today) < -45 || dayDiff(date, today) > 60)) continue;
    const kind = it?.kind === 'upcoming' && (!date || date >= today) ? 'upcoming' : 'news';
    items.push({ symbol, kind, date, title, summary, source: str(it?.source, 60) || null });
    if (items.length === 10) break;
  }
  const meta = json?.candidates?.[0]?.groundingMetadata ?? {};
  const seen = new Set();
  const sources = [];
  for (const c of meta.groundingChunks ?? []) {
    const uri = c?.web?.uri; const title = str(c?.web?.title, 80);
    if (!uri || !/^https:\/\//.test(uri) || seen.has(title || uri)) continue;
    seen.add(title || uri);
    sources.push({ title: title || new URL(uri).host, uri });
    if (sources.length === 8) break;
  }
  const queries = (meta.webSearchQueries ?? []).map((q) => str(q, 100)).filter(Boolean).slice(0, 4);
  return { items, sources, queries };
}

// ─── scan ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const SCAN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    readable: { type: 'BOOLEAN' },
    kind: { type: 'STRING', enum: ['receipt', 'bill', 'invoice', 'bank_alert', 'other'] },
    direction: { type: 'STRING', enum: ['expense', 'income'] },
    amount: { type: 'NUMBER', nullable: true },
    currency: { type: 'STRING', nullable: true },
    date: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD' },
    date_text: { type: 'STRING', nullable: true, description: 'The transaction date exactly as printed' },
    merchant: { type: 'STRING', nullable: true },
    category: { type: 'STRING', nullable: true },
    note: { type: 'STRING', nullable: true },
    items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, amount: { type: 'NUMBER' } }, required: ['name', 'amount'] } },
    confidence: { type: 'NUMBER' },
  },
  required: ['readable', 'kind', 'direction', 'confidence'],
};

/** → { models, request, categories } for a receipt / bill / bank alert. */
export function prepareScan(body, preferred, today = todayPkt()) {
  const f = body?.file;
  const mime = String(f?.mime ?? '').toLowerCase();
  const data = String(f?.data ?? '');
  if (!SCAN_TYPES.includes(mime)) throw bad('Use a photo (JPG, PNG, WebP, HEIC) or a PDF.');
  if (!data || data.length > MAX_FILE_B64 || !/^[A-Za-z0-9+/=\s]+$/.test(data.slice(0, 200))) throw bad('The file is empty or larger than 5 MB.');
  const clean = (list) => [...new Set((Array.isArray(list) ? list : []).map((c) => str(c, 40)).filter(Boolean))].slice(0, 60);
  const categories = { expense: clean(body?.categories?.expense), income: clean(body?.categories?.income) };
  const prompt = [
    `Today is ${today}. Read this document (a receipt, bill, invoice or bank / wallet alert, usually from Pakistan).`,
    'Copy only what it prints. readable = false if it is not a financial document or the total cannot be read.',
    'direction: expense for money paid out, income for money received (salary credit, transfer in, refund).',
    'amount: the final total actually paid or received (after tax and discounts), as a plain number. currency as printed (PKR if Rs).',
    'date_text: the transaction date exactly as printed (e.g. "01/12/2026"). date: the same as YYYY-MM-DD; dates in Pakistan are written day/month/year, so 01/12/2026 is 2026-12-01. null if not printed.',
    'merchant: the shop, biller or sender name. note: a short description, e.g. "Groceries at Imtiaz" or "K-Electric bill, Nov".',
    `category: the best match from this list for an expense: ${categories.expense.join(' | ') || '(none)'}; for income: ${categories.income.join(' | ') || '(none)'}. null if none fits.`,
    'items: up to 8 line items with their amounts, if listed. confidence: 0 to 1, how sure you are of amount and date.',
  ].join('\n');
  return {
    categories,
    models: modelChain(body.model, preferred),
    request: {
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mime, data: data.replace(/\s+/g, '') } }, { text: prompt }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 1024, responseMimeType: 'application/json', responseSchema: SCAN_SCHEMA },
    },
  };
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/**
 * A printed date → YYYY-MM-DD, read the way Pakistani documents write it: day first ("01/12/2026" = 1 December),
 * or with a month name ("1 Dec 2026", "Dec 1, 2026"). null when it cannot be read; the model's own date is then used.
 */
export function printedDate(text) {
  const t = String(text ?? '').trim().toLowerCase();
  const iso = (y, m, d) => {
    const yy = y < 100 ? 2000 + y : y;
    const dt = new Date(Date.UTC(yy, m - 1, d));
    return dt.getUTCFullYear() === yy && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
  };
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3})[a-z]*[,\s-]+(\d{2,4})$/);
  if (m && MONTHS[m[2]]) return iso(+m[3], MONTHS[m[2]], +m[1]);
  m = t.match(/^([a-z]{3})[a-z]*[\s-]+(\d{1,2})(?:st|nd|rd|th)?,?[\s-]+(\d{2,4})$/);
  if (m && MONTHS[m[1]]) return iso(+m[3], MONTHS[m[1]], +m[2]);
  return null;
}

/** The model's reading → a draft the app can prefill, or { readable: false }. */
export function checkScan(raw, categories, today = todayPkt()) {
  if (!raw || raw.readable === false) return { readable: false };
  const amount = Number(raw.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) return { readable: false };
  const direction = raw.direction === 'income' ? 'income' : 'expense';
  // The printed text wins over the model's conversion (models read 01/12 as 12 January).
  let date = printedDate(raw.date_text) ?? (ISO.test(String(raw.date ?? '')) ? raw.date : null);
  if (date && (dayDiff(date, today) > 1 || dayDiff(date, today) < -400)) date = null;
  const names = direction === 'income' ? categories.income : categories.expense;
  const category = names.find((n) => n.toLowerCase() === String(raw.category ?? '').trim().toLowerCase()) ?? null;
  const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, 8)
    .map((i) => ({ name: str(i?.name, 60), amount: Number(i?.amount) }))
    .filter((i) => i.name && Number.isFinite(i.amount));
  return {
    readable: true,
    kind: ['receipt', 'bill', 'invoice', 'bank_alert'].includes(raw.kind) ? raw.kind : 'other',
    direction, amount: Math.round(amount * 100) / 100, currency: str(raw.currency, 8) || 'PKR', date,
    merchant: str(raw.merchant, 60) || null, category, note: str(raw.note, 120) || null, items,
    confidence: Math.min(1, Math.max(0, Number(raw.confidence) || 0)),
  };
}

// ─── models ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Google's models list → chat models [{ id, label }]. */
export function chatModels(json) {
  return (json?.models ?? [])
    .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m) => ({ id: String(m.name).replace(/^models\//, ''), label: m.displayName || String(m.name).replace(/^models\//, '') }))
    .filter((m) => /^gemini-/i.test(m.id));
}
