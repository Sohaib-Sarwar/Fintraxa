/**
 * Leaked-password check (Have I Been Pwned, k-anonymity range API).
 *
 * Supabase's own "leaked password protection" is a Pro-plan setting; on the free plan the app checks instead,
 * everywhere a password is set (sign-up, reset, change). The password never leaves the device: it is hashed here
 * (SHA-1, as the API requires) and only the first 5 hex characters are sent; the API answers with every leaked
 * hash suffix under that prefix (padded with decoys, `Add-Padding`), and the match is made locally.
 *
 * If the service cannot be reached the check is skipped (null), so an outage never blocks a sign-up.
 * The phone app uses this module (@core) with its own SHA-1 (expo-crypto): mobile/src/lib/pwnedPassword.ts.
 */

export const PWNED_RANGE_URL = 'https://api.pwnedpasswords.com/range/';
export const PWNED_MESSAGE = 'This password has appeared in a data breach. Choose a different one.';
const TIMEOUT_MS = 4000;

/** SHA-1 of the UTF-8 text, uppercase hex (Web Crypto: browsers and Node). */
export async function sha1Hex(text) {
  const buf = await globalThis.crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** How often `suffix` appears in a range response ("SUFFIX:COUNT" lines; padding lines have count 0). */
export function countInRange(body, suffix) {
  for (const line of String(body).split('\n')) {
    const [s, n] = line.trim().split(':');
    if (s && s.toUpperCase() === suffix) return Number(n) || 0;
  }
  return 0;
}

/**
 * Times the password appears in known breaches: 0 = not found, null = could not check (offline, timeout, error).
 * @param {string} password
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number, sha1?: (text: string) => Promise<string> }} [o]  sha1: uppercase hex
 */
export async function pwnedCount(password, { fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS, sha1 = sha1Hex } = {}) {
  if (!password) return 0;
  try {
    const hash = String(await sha1(password)).toUpperCase();
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetchImpl(`${PWNED_RANGE_URL}${hash.slice(0, 5)}`, { headers: { 'Add-Padding': 'true' }, signal: ctrl?.signal });
      if (!res.ok) return null;
      return countInRange(await res.text(), hash.slice(5));
    } finally { if (timer) clearTimeout(timer); }
  } catch {
    return null;
  }
}

/** Throws a friendly error when the password is known to be leaked; passes when it is not, or cannot be checked. */
export async function assertNotPwned(password, opts) {
  if ((await pwnedCount(password, opts)) > 0) throw Object.assign(new Error(PWNED_MESSAGE), { friendly: true, code: 'pwned_password' });
}
