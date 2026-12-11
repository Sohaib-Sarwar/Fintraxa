/**
 * Staying signed in (owner, 2026-12-11: "closing or locking the app is not signing out; the balance and other screens
 * instantly"). startAuth paints from the stored session at once and then confirms it with the server:
 *  - refreshed → the fresh session; revoked → signed out; offline → the stored session stays (no sign-in screen).
 * Plus auto-lock (fingerprint off → stays signed in) and the fingerprint-unlock switch-over after a fingerprint
 * sign-in. The policy itself is tested in scripts/psx/session-policy.test.mjs.
 */
import type { Session } from '@supabase/supabase-js';
import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';
import { adoptFingerprintUnlock, autoLock, startAuth, useAuth } from '../auth';
import { useApp } from '../store';

const mockGetItem = jest.fn<Promise<string | null>, [string]>();
const mockGetSession = jest.fn();
const mockSignOut = jest.fn(async (_o?: unknown) => ({ error: null }));
const mockEnableKey = jest.fn(async () => true);

jest.mock('../supabase', () => ({
  encryptedStorage: { getItem: (k: string) => mockGetItem(k) },
  supabase: {
    auth: {
      storageKey: 'sb-test-auth-token',
      getSession: () => mockGetSession(),
      onAuthStateChange: jest.fn(),
      signOut: (o: unknown) => mockSignOut(o),
      stopAutoRefresh: jest.fn(),
    },
  },
  setSignedInProbe: jest.fn(),
  wipeStoredSession: jest.fn(async () => {}),
}));
jest.mock('../queryClient', () => ({ claimCache: jest.fn(async () => {}), forgetCache: jest.fn(async () => {}) }));
jest.mock('../vault', () => ({
  closeVault: jest.fn(),
  disableBiometricKey: jest.fn(async () => {}),
  enableBiometricKey: () => mockEnableKey(),
}));
jest.mock('../env', () => ({
  env: { supabaseUrl: 'https://example.supabase.co', supabaseKey: 'sb_publishable_test', marketApi: 'https://example.test/api', webApp: 'https://example.test' },
  isExpoGo: true, isWeb: false, appVersion: '1.0.0',
}));

const session = (token: string, uid = 'u1') => ({
  access_token: token, refresh_token: `r-${token}`, expires_at: 1, token_type: 'bearer', user: { id: uid },
}) as unknown as Session;

beforeEach(() => {
  jest.clearAllMocks();
  useAuth.setState({ ready: false, session: null, user: null, locked: false, notice: null });
  useApp.getState().set({ biometricEnabled: false, biometricUser: null });
});

test('the stored session is shown before the server answers, then replaced by the refreshed one', async () => {
  mockGetItem.mockResolvedValue(JSON.stringify(session('old')));
  let answer!: (v: unknown) => void;
  mockGetSession.mockReturnValue(new Promise((r) => { answer = r; }));
  const started = startAuth();
  await new Promise((r) => setTimeout(r, 0));
  expect(useAuth.getState()).toMatchObject({ ready: true, user: { id: 'u1' } });
  expect(useAuth.getState().session?.access_token).toBe('old');
  answer({ data: { session: session('fresh') }, error: null });
  await started;
  expect(useAuth.getState().session?.access_token).toBe('fresh');
});

test('offline (the refresh could not reach the server): stays signed in on the stored session', async () => {
  mockGetItem.mockResolvedValue(JSON.stringify(session('old')));
  mockGetSession.mockResolvedValue({ data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) });
  await startAuth();
  expect(useAuth.getState()).toMatchObject({ ready: true, user: { id: 'u1' } });
  expect(useAuth.getState().session?.access_token).toBe('old');
});

test('the server refused the session (revoked, password changed): signed out', async () => {
  mockGetItem.mockResolvedValue(JSON.stringify(session('old')));
  mockGetSession.mockResolvedValue({ data: { session: null }, error: new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found') });
  await startAuth();
  expect(useAuth.getState()).toMatchObject({ ready: true, session: null, user: null });
});

test('nothing stored: signed out, and an offline start does not invent a session', async () => {
  mockGetItem.mockResolvedValue(null);
  mockGetSession.mockResolvedValue({ data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) });
  await startAuth();
  expect(useAuth.getState()).toMatchObject({ ready: true, session: null });
});

test('a stored value that is not a usable session is ignored', async () => {
  mockGetItem.mockResolvedValue('{"code_verifier":"x"}');
  mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
  await startAuth();
  expect(useAuth.getState()).toMatchObject({ ready: true, session: null });
});

test('auto-lock: fingerprint off keeps the user signed in; fingerprint on locks without signing out', async () => {
  useAuth.setState({ ready: true, session: session('t'), user: { id: 'u1' } as Session['user'] });
  await autoLock();
  expect(useAuth.getState()).toMatchObject({ locked: false, user: { id: 'u1' } });
  useApp.getState().set({ biometricEnabled: true });
  await autoLock();
  expect(useAuth.getState().locked).toBe(true);
  expect(useAuth.getState().session).not.toBeNull();
  expect(mockSignOut).not.toHaveBeenCalled();
});

test('after a fingerprint sign-in, fingerprint unlock is switched on once', async () => {
  mockGetSession.mockResolvedValue({ data: { session: session('t', 'u9') }, error: null });
  expect(await adoptFingerprintUnlock()).toBe(true);
  expect(useApp.getState()).toMatchObject({ biometricEnabled: true, biometricUser: 'u9' });
  expect(await adoptFingerprintUnlock()).toBe(false); // already on: no second prompt
  expect(mockEnableKey).toHaveBeenCalledTimes(1);
});
