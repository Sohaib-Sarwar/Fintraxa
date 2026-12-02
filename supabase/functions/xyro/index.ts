// Edge Function entry: auth, daily allowance, CORS and the Gemini stream. Logic lives in handler.js (plain JS, shared
// with the Node tests). verify_jwt is on: only signed-in users reach this, and the user is checked again here.
import { createClient } from '@supabase/supabase-js';
import {
  BASE, LIMITS, HttpError, todayPkt, prepareChat, publicError, generate, answerText, parseJson,
  prepareInsights, checkInsights, prepareNews, checkNews, prepareScan, checkScan, chatModels,
} from './handler.js';

const ALLOWED_ORIGINS = (Deno.env.get('MF_ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const GEMINI_KEY = Deno.env.get('GEMINI_API_KEY') ?? '';
const PREFERRED = Deno.env.get('XYRO_MODEL') ?? Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite';

function cors(origin: string | null) {
  const allow = !ALLOWED_ORIGINS.length || (origin && ALLOWED_ORIGINS.includes(origin)) ? (origin ?? '*') : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Expose-Headers': 'x-xyro-usage, x-xyro-model',
    'Vary': 'Origin',
  };
}

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    return keys.default ?? Object.values(keys)[0] as string;
  } catch {
    return '';
  }
}

const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });

Deno.serve(async (req) => {
  const base = cors(req.headers.get('origin'));
  const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { ...base, 'Content-Type': 'application/json', ...extra } });
  const fail = (status: number, reason: string, message: string) => json(status, { error: { code: status, reason, message } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: base });
  if (req.method !== 'POST') return fail(405, 'method', 'Method not allowed.');
  if (Number(req.headers.get('content-length') ?? 0) > 8_000_000) return fail(413, 'too_large', 'That request is too large.');

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: auth } = await admin.auth.getUser(token);
  const user = auth?.user;
  if (!user) return fail(401, 'auth', 'Sign in again to use Xyro.');
  if (!GEMINI_KEY) return fail(503, 'not_configured', 'Xyro is not available right now.');

  const body = await req.json().catch(() => null);
  const action = String(body?.action ?? '');
  const today = todayPkt();

  try {
    if (action === 'models') {
      const res = await fetch(`${BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': GEMINI_KEY }, signal: AbortSignal.timeout(10_000) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { const e = publicError(res.status, data); return json(e.status, e.body); }
      return json(200, { models: chatModels(data) });
    }
    if (!(action in LIMITS)) return fail(400, 'bad_request', 'Unknown action.');

    // Validate first, then spend one unit of today's allowance.
    const plan = action === 'chat' ? prepareChat(body, PREFERRED)
      : action === 'insights' ? prepareInsights(body, PREFERRED, today)
        : action === 'news' ? prepareNews(body, PREFERRED, today)
          : prepareScan(body, PREFERRED, today);
    const limit = LIMITS[action as keyof typeof LIMITS];
    const { data: used, error } = await admin.rpc('ai_usage_take', { p_user: user.id, p_action: action, p_limit: limit });
    if (error) throw new HttpError(503, 'unavailable', 'Xyro is not available right now.');
    if (used === null) return fail(429, 'daily_limit', `You have used today's ${limit} Xyro ${action === 'chat' ? 'questions' : 'requests'}. It resets at midnight.`);
    const usage = { 'x-xyro-usage': `${used}/${limit}` };

    if (action === 'chat') {
      const { model, request } = plan as ReturnType<typeof prepareChat>;
      const res = await fetch(`${BASE}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
        body: JSON.stringify(request),
      });
      if (!res.ok || !res.body) {
        const e = publicError(res.status, await res.json().catch(() => ({})));
        return json(e.status, e.body, usage);
      }
      return new Response(res.body, { status: 200, headers: { ...base, ...usage, 'x-xyro-model': model, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } });
    }

    const p = plan as { models: string[]; request: unknown };
    const { json: answer, model } = await generate({ key: GEMINI_KEY, models: p.models, request: p.request });
    const meta = { model, usage: usage['x-xyro-usage'], at: new Date().toISOString() };
    if (action === 'insights') {
      const facts = body.facts;
      const out = checkInsights(parseJson(answerText(answer)), facts, body.topic);
      return json(200, { ...out, ...meta }, usage);
    }
    if (action === 'news') {
      const out = checkNews(answer, (plan as ReturnType<typeof prepareNews>).holdings, today);
      return json(200, { ...out, ...meta }, usage);
    }
    const out = checkScan(parseJson(answerText(answer)), (plan as ReturnType<typeof prepareScan>).categories, today);
    return json(200, { ...out, ...meta }, usage);
  } catch (err) {
    if (err instanceof HttpError) return fail(err.status, err.reason, err.message);
    console.error('xyro', action, String((err as Error)?.message ?? err).slice(0, 200));
    return fail(500, 'error', 'Xyro could not finish that. Try again.');
  }
});
