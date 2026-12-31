// Edge Function entry for the daily fund-price emails (integrations/price-email/Code.gs, hourly, in a Gmail that only
// receives the forwarded price emails). No shared password: the script sends the Google identity token of the account it
// runs in, checked here against Google's public keys, then against the one allowed account and script
// (market_private.price_mail through price_mail_access). Until that script's client id (the token's `aud`) is set there,
// nothing is saved: the answer is only what would have been (trial run). verify_jwt is off: the token is Google's.
import { createClient } from '@supabase/supabase-js';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { handleEmail } from './handler.js';

const GOOGLE_KEYS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const MAX_BODY = 200_000; // a real price email is about 20 KB of rows
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

function key(legacyName: string, listName: string): string {
  const legacy = Deno.env.get(legacyName);
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get(listName) ?? '{}');
    return keys.default ?? Object.values(keys)[0] as string;
  } catch { return ''; }
}

// Refused before the body is read: it is dropped at once, so a large upload cannot hold the connection open.
const refuse = async (req: Request, error: string, status: number) => {
  await req.body?.cancel().catch(() => {});
  return json({ error }, status);
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return refuse(req, 'Not found.', 404);
  if (Number(req.headers.get('Content-Length') ?? 0) > MAX_BODY) return refuse(req, 'Too large.', 413);
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return refuse(req, 'Not allowed.', 401);
  // deno-lint-ignore no-explicit-any
  let who: any;
  try {
    who = (await jwtVerify(token, GOOGLE_KEYS, { issuer: ['https://accounts.google.com', 'accounts.google.com'], algorithms: ['RS256'], maxTokenAge: '2h' })).payload;
    if (who.email_verified !== true || !who.email || typeof who.aud !== 'string') throw new Error('no verified account');
  } catch (e) {
    console.warn('[price-email] token refused:', (e as Error).message);
    return refuse(req, 'Not allowed.', 401);
  }
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, key('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'), { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: access, error: aErr } = await admin.rpc('price_mail_access', { p_email: who.email, p_client: who.aud });
  if (aErr) { console.error('[price-email]', aErr.message); return refuse(req, 'Not available. It will be tried again.', 503); }
  if (access !== 'live' && access !== 'trial') return refuse(req, 'Not allowed.', 401);
  if (access === 'trial') console.log('[price-email] trial run, script', who.aud);

  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: 'Too large.' }, 413);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = JSON.parse(raw); } catch { return json({ error: 'Not JSON.' }, 400); }
  const text = (v: unknown, n: number) => String(v ?? '').slice(0, n);
  const mail = {
    from: text(b?.from, 200), subject: text(b?.subject, 200), auth: text(b?.auth, 3000),
    notes: (Array.isArray(b?.notes) ? b.notes : []).slice(0, 10).map((n: unknown) => text(n, 160)),
    rows: (Array.isArray(b?.rows) ? b.rows : []).slice(0, 600).filter(Array.isArray).map((r: unknown[]) => r.slice(0, 20).map((c) => text(c, 200))),
  };
  try {
    const out = await handleEmail({ mail, admin, dry: access !== 'live' });
    console.log('[price-email]', JSON.stringify(out));
    return json(out);
  } catch (e) {
    console.error('[price-email]', (e as Error).message);
    return json({ error: 'Could not save the prices. It will be tried again.' }, 500);
  }
});
