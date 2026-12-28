// Sign in with a username instead of an email.
//
// Supabase Auth signs in by email. This function finds the email behind a
// username with the service role (it never reaches the browser), signs in on
// the user's behalf and returns the session for supabase.auth.setSession().
//
// Every failure (unknown username, wrong password) gets the same message and
// status, so usernames cannot be probed. Failed attempts are counted per
// username in fx_private.login_attempts: five in 15 minutes lock that username
// for a while (all requests reach Auth from this function's address, so Auth's
// own per-IP limits cannot do this job). Deployed with verify_jwt = false: it
// is the sign-in itself. A server failure is a 503, never a failed attempt (login.js).
import { createClient } from 'npm:@supabase/supabase-js@2.98.0';
import { GENERIC, usernameLogin } from './login.js';

const ALLOWED_ORIGINS = (Deno.env.get('FX_ALLOWED_ORIGINS') ?? Deno.env.get('MF_ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const USERNAME = /^[a-z0-9][a-z0-9._]{1,22}[a-z0-9]$/;

function cors(origin: string | null) {
  const allow = !ALLOWED_ORIGINS.length || (origin && ALLOWED_ORIGINS.includes(origin)) ? (origin ?? '*') : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function key(legacy: string, modern: string): string {
  const v = Deno.env.get(legacy);
  if (v) return v;
  try {
    const keys = JSON.parse(Deno.env.get(modern) ?? '{}');
    return keys.default ?? (Object.values(keys)[0] as string) ?? '';
  } catch {
    return '';
  }
}

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get('origin')), 'Content-Type': 'application/json' };
  const reply = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);

  let body: { username?: unknown; password?: unknown };
  try { body = await req.json(); } catch { return reply({ error: 'Enter your username and password' }, 400); }
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!username || !password) return reply({ error: 'Enter your username and password' }, 400);
  if (!USERNAME.test(username) || password.length > 200) return reply({ error: GENERIC }, 401);

  // Bounded, so a stalled database gives an answer instead of a spinner (worst case 8 + 8 + 15 s).
  const bounded = (ms: number) => ({
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, signal: AbortSignal.timeout(ms) }) },
  });
  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, key('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'), bounded(8_000));
  const anon = createClient(url, key('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS'), bounded(15_000));

  const answer = await usernameLogin({
    check: async () => await admin.rpc('username_login_check', { p_username: username }),
    signIn: (email: string) => anon.auth.signInWithPassword({ email, password }),
    record: async (ok: boolean) => await admin.rpc('username_login_record', { p_username: username, p_ok: ok }),
    // deno-lint-ignore no-explicit-any
    background: (work: Promise<unknown>) => (globalThis as any).EdgeRuntime?.waitUntil(work),
    log: (where: string, message: string) => console.error('[username-login]', where, message),
  });
  return reply(answer.body, answer.status);
});
