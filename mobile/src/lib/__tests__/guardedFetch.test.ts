/**
 * While the app shows a signed-in user, a data request carrying only the publishable key (supabase-js's fallback
 * when the session could not be refreshed) is refused as a network error, so RLS's empty answers can never replace
 * the cached figures (2026-12-11). Auth calls, signed-out use and real user tokens pass through.
 */
import { env } from '../env';
import { guardedFetch, setSignedInProbe } from '../supabase';

jest.mock('expo-crypto', () => ({}));
jest.mock('../env', () => ({
  env: { supabaseUrl: 'https://example.supabase.co', supabaseKey: 'sb_publishable_test', marketApi: 'https://example.test/api', webApp: 'https://example.test' },
  isExpoGo: true, isWeb: false, appVersion: '1.0.0',
}));

const fetchMock = jest.fn(async (_i?: unknown, _o?: unknown) => new Response('[]'));
beforeAll(() => { (globalThis as { fetch: unknown }).fetch = fetchMock; });
beforeEach(() => fetchMock.mockClear());

const anon = { headers: new Headers({ Authorization: `Bearer ${env.supabaseKey}`, apikey: env.supabaseKey }) };
const user = { headers: new Headers({ Authorization: 'Bearer user.jwt.token', apikey: env.supabaseKey }) };
const rest = `${env.supabaseUrl}/rest/v1/mf_ledger_entries?select=*`;

test('signed in: an anonymous data request is refused, a user one goes through', async () => {
  setSignedInProbe(() => true);
  await expect(guardedFetch(rest, anon)).rejects.toThrow(TypeError);
  await expect(guardedFetch(`${env.supabaseUrl}/functions/v1/refresh-prices`, { headers: {} })).rejects.toThrow(/Network request failed/);
  await expect(guardedFetch(rest, user)).resolves.toBeInstanceOf(Response);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('auth endpoints and signed-out use are never blocked', async () => {
  setSignedInProbe(() => true);
  await guardedFetch(`${env.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, anon);
  setSignedInProbe(() => false);
  await guardedFetch(`${env.supabaseUrl}/functions/v1/username-login`, anon);
  await guardedFetch(rest, anon);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
