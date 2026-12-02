/**
 * The connection to Fintraxa's AI function (Edge Function `xyro`): its URL and the signed-in user's session headers.
 * Every AI feature (chat, insights, news, document scan) goes through it; the Gemini key lives only on the server.
 */
import { supabase } from '../supabase';
import { mapError, XyroError } from './gemini';

const URL_BASE = import.meta.env.VITE_SUPABASE_URL;
const PUBLIC_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;
export const XYRO_ENDPOINT = `${URL_BASE}/functions/v1/xyro`;
export const XYRO_ORIGIN = URL_BASE;

/** { endpoint, headers } with a fresh access token (supabase-js refreshes it when it is about to expire). */
export async function xyroConnection() {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new XyroError('auth', 'Sign in again to use Xyro.');
  return { endpoint: XYRO_ENDPOINT, headers: { Authorization: `Bearer ${token}`, apikey: PUBLIC_KEY } };
}

/** One JSON call: insights, news or scan. Throws XyroError with a plain message. */
export async function callXyro(action, payload = {}, { signal } = {}) {
  const conn = await xyroConnection();
  let res;
  try {
    res = await fetch(conn.endpoint, {
      method: 'POST', signal,
      headers: { ...conn.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...payload }),
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new XyroError('network', 'Could not reach Xyro. Check your connection and try again.');
  }
  let body = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) throw mapError(res.status, body);
  return body;
}
