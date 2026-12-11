/**
 * Leaked-password check (src/lib/auth/pwnedPassword.js): k-anonymity request, local match, fail-open.
 * No network: fetch is faked.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sha1Hex, countInRange, pwnedCount, assertNotPwned, PWNED_MESSAGE, PWNED_RANGE_URL } from '../../src/lib/auth/pwnedPassword.js';

// SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8 (the API's own documented example).
const PREFIX = '5BAA6';
const SUFFIX = '1E4C9B93F3F0682250B6CF8331B7EE68FD8';
const fakeFetch = (body, { ok = true, calls = [] } = {}) => async (url, init) => { calls.push({ url, init }); return { ok, text: async () => body }; };

test('SHA-1 matches the known vector, uppercase', async () => {
  assert.equal(await sha1Hex('password'), PREFIX + SUFFIX);
});

test('only the 5-character prefix is sent, with padding requested', async () => {
  const calls = [];
  await pwnedCount('password', { fetchImpl: fakeFetch('', { calls }) });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${PWNED_RANGE_URL}${PREFIX}`);
  assert.equal(calls[0].init.headers['Add-Padding'], 'true');
  assert.ok(!calls[0].url.includes(SUFFIX) && !JSON.stringify(calls[0].init).includes(SUFFIX), 'the rest of the hash stays on the device');
});

test('a leaked password is counted and refused with a friendly error', async () => {
  const body = `0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n${SUFFIX}:9545824\r\nFFFF0000000000000000000000000000000:0`;
  assert.equal(await pwnedCount('password', { fetchImpl: fakeFetch(body) }), 9545824);
  await assert.rejects(assertNotPwned('password', { fetchImpl: fakeFetch(body) }), (e) => e.friendly === true && e.message === PWNED_MESSAGE);
});

test('a password not in the range passes; padding lines (count 0) never count', async () => {
  assert.equal(countInRange(`${SUFFIX}:0\nABC:3`, SUFFIX), 0);
  assert.equal(await pwnedCount('password', { fetchImpl: fakeFetch('ABC:3') }), 0);
  await assertNotPwned('password', { fetchImpl: fakeFetch('ABC:3') });
});

test('service down, error status or timeout: skipped (null), never blocks', async () => {
  assert.equal(await pwnedCount('password', { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }), null);
  assert.equal(await pwnedCount('password', { fetchImpl: fakeFetch('', { ok: false }) }), null);
  const hang = (_u, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  assert.equal(await pwnedCount('password', { fetchImpl: hang, timeoutMs: 20 }), null);
  await assertNotPwned('password', { fetchImpl: fakeFetch('', { ok: false }) });
});

test('a custom SHA-1 (the phone passes expo-crypto, lowercase hex) is used', async () => {
  const calls = [];
  await pwnedCount('password', { sha1: async () => (PREFIX + SUFFIX).toLowerCase(), fetchImpl: fakeFetch('', { calls }) });
  assert.equal(calls[0].url, `${PWNED_RANGE_URL}${PREFIX}`);
});

test('every place a password is set runs the check, and the CSP allows the API', () => {
  const root = new URL('../../', import.meta.url);
  const src = (p) => readFileSync(new URL(p, root), 'utf8');
  const store = src('src/store/authStore.js');
  assert.match(store, /signUp: async[\s\S]{0,200}assertNotPwned\(password\)/);
  assert.match(store, /updatePassword: async \(password\) => \{\s*await assertNotPwned\(password\)/);
  assert.match(src('src/lib/profile/useProfile.js'), /assertNotPwned\(next\)[\s\S]{0,600}updateUser\(\{ password: next \}\)/);
  assert.match(src('mobile/src/lib/auth.ts'), /export async function signUp[\s\S]{0,120}assertNotPwned\(password\)/);
  assert.match(src('vercel.json'), /connect-src[^;"]*https:\/\/api\.pwnedpasswords\.com/);
});
