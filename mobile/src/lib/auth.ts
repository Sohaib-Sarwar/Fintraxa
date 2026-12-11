/**
 * Auth state and actions. Email sign-in goes straight to Supabase; usernames go through the existing
 * `username-login` Edge Function (lockout and safe errors are enforced there, as on the web).
 * Links in emails (confirm, reset) open the web app, which already handles them — no extra Supabase
 * redirect setting is needed for the phone.
 */
import { isAuthRetryableFetchError, type Session, type User } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { autoLockAction, signOutNotice } from '@core/session/policy.js';
import { env } from './env';
import { assertNotPwned } from './pwnedPassword';
import { claimCache, forgetCache } from './queryClient';
import { useApp } from './store';
import { encryptedStorage, setSignedInProbe, supabase, wipeStoredSession } from './supabase';
import { closeVault, disableBiometricKey, enableBiometricKey } from './vault';

type AuthState = {
  ready: boolean;
  session: Session | null;
  user: User | null;
  locked: boolean;
  /** Why the user landed on the sign-in screen, when it wasn't their choice. */
  notice: { title: string; text: string } | null;
  /** "Use password" on the lock screen: the sign-in screen opens straight on the password box. */
  wantPassword: boolean;
  setNotice: (n: { title: string; text: string } | null) => void;
  setLocked: (l: boolean) => void;
};

export const useAuth = create<AuthState>((set) => ({
  ready: false,
  session: null,
  user: null,
  locked: false,
  notice: null,
  wantPassword: false,
  setNotice: (notice) => set({ notice }),
  setLocked: (locked) => set({ locked }),
}));

setSignedInProbe(() => !!useAuth.getState().session);

let subscribed = false;
/** True while this app is signing out on purpose — any other SIGNED_OUT means the server ended the session. */
let signingOut = false;

/** supabase-js's own storage key for the session (sb-<ref>-auth-token). */
const storageKey = () => (supabase.auth as unknown as { storageKey: string }).storageKey;

/**
 * The stored session exactly as saved, without asking the server — enough to paint the signed-in app from the
 * encrypted cache at once (owner, 2026-12-11: "the balance and other screens instantly"). Never used as a bearer
 * token: every request takes its token from `supabase.auth.getSession()`, which refreshes first when needed.
 */
async function storedSession(): Promise<Session | null> {
  try {
    const raw = await encryptedStorage.getItem(storageKey());
    const s = raw ? (JSON.parse(raw) as Session & { currentSession?: Session }) : null;
    const sess = s?.currentSession ?? s;
    return sess?.refresh_token && sess.user?.id ? sess : null;
  } catch {
    return null;
  }
}

/**
 * Called once the vault is open: publishes the stored session at once, then confirms it with the server (a token
 * refresh when the access token has expired — about an hour) and follows changes.
 *  - Refreshed → the fresh session replaces it.
 *  - The server refused the refresh token (signed out everywhere, password changed, session removed) → supabase-js
 *    removes it and emits SIGNED_OUT → sign-in screen with the reason.
 *  - No connection → the stored session stays published (the cache paints, writes wait); supabase-js keeps it and
 *    its auto-refresh retries once the phone is online again. Before 2026-12-11 an offline start showed sign-in.
 */
export async function startAuth() {
  if (!subscribed) {
    subscribed = true;
    supabase.auth.onAuthStateChange((event, session) => {
      // The refresh token was revoked or expired on the server (signed out of all devices elsewhere, password
      // changed, session removed): say so on the sign-in screen instead of dropping the user there silently.
      if (event === 'SIGNED_OUT' && !signingOut && useAuth.getState().session) useAuth.setState({ notice: signOutNotice('revoked') });
      // INITIAL_SESSION is startAuth's own read below; publishing its interim null would flash the sign-in screen.
      if (event === 'INITIAL_SESSION') return;
      publish(session).catch(() => {});
    });
  }
  const stored = useAuth.getState().session ? null : await storedSession();
  if (stored) await publish(stored);
  const { data, error } = await supabase.auth.getSession();
  if (!data.session && error && isAuthRetryableFetchError(error) && (stored || useAuth.getState().session)) {
    if (!useAuth.getState().ready) useAuth.setState({ ready: true });
    return; // offline: keep what is shown; auto-refresh brings the session back to life
  }
  await publish(data.session);
}

/**
 * Publishes the session. A different account than the one whose data is cached on this phone first wipes that
 * cache (claimCache), so another user's figures can never paint — the cache now survives automatic sign-outs.
 */
async function publish(session: Session | null) {
  if (session?.user.id) await claimCache(session.user.id).catch(() => {});
  useAuth.setState({ session, user: session?.user ?? null, ready: true });
}

const looksLikeEmail = (s: string) => /@/.test(s);

/** Plain-language errors (plan §6.1); never raw server text. */
export function authMessage(e: unknown): string {
  const err = e as { message?: string; status?: number; friendly?: boolean };
  if (err?.friendly && err.message) return err.message;
  const m = String(err?.message ?? '');
  if (/invalid login credentials/i.test(m)) return 'That email and password don’t match. Try again or reset your password.';
  if (/email not confirmed/i.test(m)) return 'Confirm your email first — we sent you a link when you signed up.';
  if (/network|fetch|timed? ?out/i.test(m)) return 'No connection. Check your internet and try again.';
  if (/rate limit|too many/i.test(m)) return 'Too many attempts. Wait a minute and try again.';
  if (/already registered|already exists/i.test(m)) return 'An account with this email already exists. Sign in instead.';
  if (/password should be|weak password/i.test(m)) return 'Choose a stronger password: at least 8 characters.';
  return 'Something went wrong. Please try again.';
}

export async function signIn(identifier: string, password: string) {
  const id = identifier.trim();
  if (looksLikeEmail(id)) {
    const { error } = await supabase.auth.signInWithPassword({ email: id.toLowerCase(), password });
    if (error) throw error;
    return;
  }
  const { data, error } = await supabase.functions.invoke('username-login', { body: { username: id.toLowerCase(), password } });
  if (error) {
    let message = 'Sign-in is unavailable right now. Try your email instead.';
    try { message = (await (error as { context?: Response }).context?.json())?.error || message; } catch { /* network: keep default */ }
    throw Object.assign(new Error(message), { friendly: true });
  }
  const { error: setErr } = await supabase.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
  if (setErr) throw setErr;
}

export async function signUp(fullName: string, email: string, password: string) {
  await assertNotPwned(password); // leaked-password check (free plan: done here, not by Supabase Auth)
  const { data, error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: { data: { full_name: fullName.trim() }, emailRedirectTo: `${env.webApp}/auth` },
  });
  if (error) throw error;
  return { needsConfirmation: !data.session };
}

export async function sendReset(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: `${env.webApp}/auth` });
  if (error) throw error;
}

/**
 * Sign out of THIS device: revoke this session on the server when possible, then wipe it here — a normal sign-out,
 * not "forget this device" (owner, 2026-11-15): the encrypted cache and this user's local marks stay, so signing back
 * in paints at once. They are wiped the moment a different account signs in (`publish` → `claimCache`), or from
 * Android's Settings › Apps › Fintraxa › Storage › Clear storage. `keepData: false` is the explicit wipe.
 *
 * `scope: 'local'` (2026-11-26): supabase-js defaults to 'global', which revoked the user's sessions on every device —
 * the phone closing or timing out signed them out of the web app mid-use. `everywhere` is the explicit "Sign out of
 * all devices".
 */
export async function signOut({ keepData = true, everywhere = false }: { keepData?: boolean; everywhere?: boolean } = {}) {
  const uid = useAuth.getState().user?.id;
  signingOut = true;
  const { error } = await supabase.auth.signOut({ scope: everywhere ? 'global' : 'local' }).catch((e) => ({ error: e }));
  await wipeStoredSession();
  if (!keepData) {
    await forgetCache();
    if (uid) useApp.getState().forgetUser(uid);
    // The home-screen widget forgets the figures too (it keeps its settings).
    await import('@/features/widget/storage').then((m) => m.clearData()).catch(() => {});
    await import('@/features/widget/native').then((m) => m.refreshWidgets()).catch(() => {});
  }
  if (useApp.getState().biometricEnabled) {
    await disableBiometricKey().catch(() => {});
    useApp.getState().set({ biometricEnabled: false, biometricUser: null });
  }
  useAuth.setState({ session: null, user: null, locked: false });
  signingOut = false;
  if (error) console.warn('[auth] server sign-out failed; local session removed');
}

/** Sign out of every device and browser (Me › Security). */
export async function signOutEverywhere() {
  await signOut({ everywhere: true });
  useAuth.setState({ notice: signOutNotice('everywhere') });
}

/**
 * End the session for a reason the user didn't choose (the phone web's 12-hour limit; the phone app has none).
 * Silent (owner, 2026-12-01: no "Signed out for your security" notification on the phone): the sign-in screen opens.
 */
export async function endSession() {
  if (!useAuth.getState().session) return;
  await signOut();
}

/**
 * Auto-lock (idle or away for the Auto-lock time), policy `autoLockAction`: with fingerprint unlock on, lock (the
 * fingerprint releases the session key again — no sign-in, no network); with it off, the phone app stays signed in
 * (owner, 2026-12-11: "locking the app is not signing out") and the phone web signs out. No notice (2026-12-01).
 */
export async function autoLock() {
  if (!useAuth.getState().session || useAuth.getState().locked) return;
  const action = autoLockAction({ web: Platform.OS === 'web', biometric: useApp.getState().biometricEnabled });
  if (action === 'lock') lockNow();
  else if (action === 'signOut') await signOut();
}

/**
 * After a fingerprint sign-in (the sign-in page) with fingerprint unlock still off: turn it on, so from now on the
 * app stays signed in and the fingerprint only unlocks it (owner, 2026-12-11). One system prompt (the Keystore
 * stores the session key behind the fingerprint). Not on the web build; a refusal leaves things as they were.
 */
export async function adoptFingerprintUnlock(): Promise<boolean> {
  const app = useApp.getState();
  const uid = (await supabase.auth.getSession()).data.session?.user.id;
  if (Platform.OS === 'web' || app.biometricEnabled || !uid) return false;
  const ok = await enableBiometricKey().catch(() => false);
  if (ok) {
    app.set({ biometricEnabled: true, biometricUser: uid });
    app.markBiometricAsked(uid);
  }
  return ok;
}

export function lockNow() {
  if (!useApp.getState().biometricEnabled) return;
  supabase.auth.stopAutoRefresh();
  closeVault();
  useAuth.setState({ locked: true });
}

export function firstName(user: User | null, profileName?: string | null): string {
  const full = profileName || (user?.user_metadata?.full_name as string) || (user?.user_metadata?.name as string) || '';
  const first = String(full).trim().split(/\s+/)[0]
    || String(user?.email ?? '').split('@')[0].replace(/[._\d]+/g, ' ').trim().split(' ')[0];
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : '';
}
