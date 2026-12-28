/**
 * Telling "the server is slow" apart from "your details are wrong" (2026-12-29: the database stalled for a few
 * minutes, sign-ins timed out with 504, and the page said to check the details). Shared by web and phone (@core).
 */
export const SERVER_BUSY = 'Server not responding. Please try again shortly.';
/** How long a sign-in may take before the page says so. Longer than username-login's own worst case (31 s). */
export const SIGN_IN_TIMEOUT_MS = 40_000;

/** A server-side failure or timeout. Offline (status 0) and refused details (4xx) are not. */
export function isServerBusy(error) {
  if (!error) return false;
  return error.busy === true || Number(error.status) >= 500 || error.code === 'request_timeout';
}

/** `promise`, or a "server busy" error after `ms`. The work is not cancelled: a late sign-in still counts. */
export function within(promise, ms = SIGN_IN_TIMEOUT_MS) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(SERVER_BUSY), { busy: true, friendly: true })), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
