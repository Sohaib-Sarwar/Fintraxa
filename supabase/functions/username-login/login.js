/**
 * The username sign-in itself (index.ts wires it to Supabase). Plain JS, shared with scripts/auth/username-login.test.mjs.
 *
 * Only a refusal by Auth (wrong password) counts towards the lockout. A slow or failing server is not the user's
 * mistake: it answers 503 and records nothing. Before 2026-12-29 a database stall was reported as "Incorrect username
 * or password" and counted, so five tries during an outage locked the account for 15 minutes.
 */
export const GENERIC = 'Incorrect username or password.';
export const BUSY = 'Server not responding. Please try again shortly.';
export const LOCKED = 'Too many attempts. Please try again in 15 minutes.';
export const RATE_LIMITED = 'Too many attempts. Please wait a minute.';

/** Auth looked at the details and refused them (4xx other than a timeout or a rate limit). */
export function refused(error) {
  const s = Number(error?.status);
  return s >= 400 && s < 500 && s !== 408 && s !== 429;
}

/**
 * deps: check() → { data: { locked, email }, error }, signIn(email) → { data: { session }, error },
 *       record(ok) → Promise, background(promise) (keeps running after the answer).
 * → { status, body }
 */
export async function usernameLogin({ check, signIn, record, background = () => {}, log = () => {} }) {
  const busy = (where, error) => { log(where, error?.message ?? String(error)); return { status: 503, body: { error: BUSY } }; };
  try {
    let found = await check();
    if (found.error) found = await check(); // read-only: one retry
    if (found.error) return busy('check', found.error);
    if (found.data?.locked) return { status: 429, body: { error: LOCKED } };
    if (!found.data?.email) { await record(false); return { status: 401, body: { error: GENERIC } }; }

    const { data, error } = await signIn(found.data.email);
    if (error) {
      if (Number(error.status) === 429) return { status: 429, body: { error: RATE_LIMITED } };
      if (!refused(error)) return busy('sign-in', error);
      await record(false);
      return { status: 401, body: { error: GENERIC } };
    }
    if (!data?.session) return busy('sign-in', new Error('no session returned'));

    // Signed in: the bookkeeping must not hold the answer back.
    background(Promise.resolve(record(true)).catch((e) => log('record', e?.message)));
    return { status: 200, body: { access_token: data.session.access_token, refresh_token: data.session.refresh_token } };
  } catch (error) {
    return busy('unexpected', error);
  }
}
