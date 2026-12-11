/**
 * App start-up and session lifecycle (plan §6.2, §8; banking-grade rules 2026-11-26 — @core/session/policy.js):
 *   prefs hydrated → (fingerprint on? system prompt : silent) → vault open → session read → ready.
 *
 * While signed in:
 *  - Idle in the app for the Auto-lock time (min 1 min, default 5) → lock behind the fingerprint; without fingerprint
 *    unlock the phone app stays signed in and the phone web signs out (policy `autoLockAction`). No countdown window
 *    (owner, 2026-11-28). Any touch, key or scroll counts (lib/activity.ts) — also inside Modal windows and, on the
 *    web build, anywhere in the document.
 *  - Away in the background for the Auto-lock time (0 = at once) → the same on return. Screens the app opened
 *    itself (file / photo picker, fingerprint prompt, a link) are not "away" for up to 10 min (holdSession).
 *  - Phone web only: 12 hours since the user last signed in → sign in again (the token's own sign-in time). The
 *    phone app has no overall limit (owner, 2026-12-11).
 * Starting the app (owner, 2026-12-11: "closing or locking the app is not signing out"): the phone app keeps the
 * session — fingerprint lock first when it is on — and ends it only after 30 days unused without fingerprint unlock;
 * the phone web keeps it on a reload of the same tab used within the Auto-lock time.
 * Every automatic sign-out ends THIS device's session only (lib/auth.ts signOut, scope 'local').
 */
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { authTimeFromToken, maxSessionMs, onColdStart, onReturn, phoneIdleMs, sessionState } from '@core/session/policy.js';
import { holdUntil, lastActiveAt, markActive } from '@/lib/activity';
import { autoLock, endSession, startAuth, useAuth } from '@/lib/auth';
import { restartedForUpdate } from '@/lib/otaUpdates';
import { useApp } from '@/lib/store';
import { revokeInBackground, startDiscarding, stopDiscarding, supabase, takeStoredSessions, wipeStoredSession } from '@/lib/supabase';
import { openVault, resetVault, type OpenResult } from '@/lib/vault';

export type Boot = 'starting' | 'locked' | 'ready';
export { markActive } from '@/lib/activity';

const TICK_MS = 5_000;
const isWeb = Platform.OS === 'web';

/** Web build: true when this tab already ran the app (a reload or a restored tab), false for a new tab / launch. */
function webSameTab(): boolean {
  if (!isWeb) return false;
  try {
    const seen = globalThis.sessionStorage?.getItem('fx.tab') === '1';
    globalThis.sessionStorage?.setItem('fx.tab', '1');
    return seen;
  } catch {
    return false;
  }
}

/** After an invalidated fingerprint (new finger enrolled / biometrics removed): back to password sign-in. */
export async function handleInvalidated() {
  await wipeStoredSession();
  await resetVault();
  useApp.getState().set({ biometricEnabled: false, biometricUser: null });
  useAuth.setState({ session: null, user: null, locked: false, notice: { title: 'Fingerprint unlock turned off', text: 'Your fingerprints changed, so fingerprint unlock was turned off. Sign in with your password to turn it back on.' } });
  await openVault({ biometric: false });
  await startAuth();
}

/** `onVerified` runs once the fingerprint is accepted, before the lock screen goes (the sign-in curtain goes up). */
export async function unlock(onVerified?: () => void): Promise<OpenResult> {
  const r = await openVault({ biometric: true });
  if (r === 'ok') {
    onVerified?.();
    useAuth.setState({ locked: false });
    await startAuth();
    supabase.auth.startAutoRefresh();
  } else if (r === 'invalidated') {
    await handleInvalidated();
  }
  return r;
}

/** One check of the open session against the policy (also run on returning to the app). */
function checkSession() {
  const { session, locked } = useAuth.getState();
  if (!session || locked) return;
  const now = Date.now();
  const { autoLockMinutes } = useApp.getState();
  // A screen the app opened (picker, prompt) is in front: the user hasn't gone anywhere.
  if (holdUntil() > now) { markActive(); return; }
  // No warning window (warnMs 0): the session locks / ends when the idle limit is reached.
  const st = sessionState({
    now, lastActive: lastActiveAt(), idleMs: phoneIdleMs(autoLockMinutes), warnMs: 0,
    authAt: authTimeFromToken(session.access_token), maxMs: maxSessionMs({ web: isWeb }),
  });
  if (st.state === 'expired') { endSession().catch(() => {}); return; }
  if (st.state === 'idle') autoLock().catch(() => {});
}

/** Remember when the app was last used (persisted), so a fresh start can tell a reload from a closed app. */
const persistActive = () => useApp.getState().set({ lastActiveAt: lastActiveAt() });

export function useSession(): Boot {
  const hydrated = useApp((s) => s.hydrated);
  const ready = useAuth((s) => s.ready);
  const locked = useAuth((s) => s.locked);
  const started = useRef(false);

  useEffect(() => {
    if (!hydrated || started.current) return;
    started.current = true;
    const { biometricEnabled, lastActiveAt: lastUse, autoLockMinutes, holdUntil: held } = useApp.getState();
    const sameTab = webSameTab();
    const decide = (updating: boolean) => onColdStart({
      web: isWeb, now: Date.now(), lastActiveAt: lastUse, autoLockMinutes, holdUntil: held, sameTab, updating, biometric: biometricEnabled,
    });
    useApp.getState().set({ holdUntil: 0 });
    if (biometricEnabled) {
      // A fresh start asks for the fingerprint — the phone app always (it stays signed in; the fingerprint releases
      // the session key, owner 2026-12-11), the phone web unless it is the same tab reloading, used moments ago.
      if (!isWeb || decide(false) === 'end') { useAuth.setState({ locked: true }); return; }
      openVault({ biometric: false }).then(() => startAuth()).catch(() => useAuth.setState({ ready: true }));
      return;
    }
    // Phone app without fingerprint unlock: closing is not signing out (owner, 2026-12-11) — the session continues,
    // read straight from the encrypted store with no network on the way (startAuth publishes it at once). It ends
    // here only after 30 days unused (policy PHONE_DORMANT_MS). Phone web: a fresh tab ends it (a browser).
    // Ending: stored sessions are taken out as they are read (supabase-js starts signed out, no token refresh, no
    // network) and revoked on the server in the background, so the sign-in page never waits (owner, 2026-11-28).
    restartedForUpdate().then(async (updating) => {
      const end = decide(updating) === 'end';
      if (end) startDiscarding();
      await openVault({ biometric: false });
      const taken = end ? await takeStoredSessions() : [];
      await startAuth();
      stopDiscarding();
      revokeInBackground(taken);
    }).catch(() => { stopDiscarding(); useAuth.setState({ ready: true }); });
  }, [hydrated]);

  // The idle clock starts when a session begins or the app is unlocked — never earlier, so time spent on the
  // landing or lock screen can't sign you out the moment you get in.
  useEffect(() => useAuth.subscribe((st, prev) => {
    if ((st.session && !prev.session) || (prev.locked && !st.locked)) markActive();
  }), []);

  const leftAt = useRef<number | null>(null);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const { autoLockMinutes } = useApp.getState();
      if (state === 'background') {
        leftAt.current = Date.now();
        persistActive();
        if (autoLockMinutes === 0 && holdUntil() <= Date.now()) autoLock();
      } else if (state === 'active') {
        const verdict = onReturn({ now: Date.now(), leftAt: leftAt.current, autoLockMinutes, holdUntil: holdUntil() });
        leftAt.current = null;
        if (verdict === 'lock') { autoLock(); return; }
        markActive();
        checkSession(); // the 12-hour limit may have passed while away
      }
    });
    const timer = setInterval(() => {
      checkSession();
      // Remember the last use now and then, so a killed app (or a reloaded tab) still knows when it was last touched.
      if (Math.abs(lastActiveAt() - useApp.getState().lastActiveAt) > 15_000) persistActive();
    }, TICK_MS);

    // Web build: every pointer, key, wheel and scroll anywhere in the document is activity (react-native-web's
    // onTouchStart misses mouse and keyboard use), and leaving the page records the last use.
    const doc = isWeb ? globalThis.document : null;
    const win = isWeb ? globalThis.window : null;
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
    let lastDocMark = 0;
    const onDoc = () => { const t = Date.now(); if (t - lastDocMark > 1000) { lastDocMark = t; markActive(); } };
    events.forEach((e) => doc?.addEventListener(e, onDoc, { capture: true, passive: true }));
    win?.addEventListener('pagehide', persistActive);
    return () => {
      sub.remove();
      clearInterval(timer);
      events.forEach((e) => doc?.removeEventListener(e, onDoc, { capture: true }));
      win?.removeEventListener('pagehide', persistActive);
    };
  }, []);

  if (locked) return 'locked';
  return ready ? 'ready' : 'starting';
}
