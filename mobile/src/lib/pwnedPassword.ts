/**
 * Leaked-password check for the phone: the web's module (src/lib/auth/pwnedPassword.js, via @core) with SHA-1 from
 * expo-crypto (native on the phone, WebCrypto on /m) — Hermes has no crypto.subtle. Only the first 5 hex characters of
 * the hash are sent to Have I Been Pwned; an unreachable service skips the check.
 */
import * as Crypto from 'expo-crypto';
import { assertNotPwned as assertCore, PWNED_MESSAGE } from '@core/auth/pwnedPassword.js';

export { PWNED_MESSAGE };

export const sha1Hex = (text: string): Promise<string> =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA1, text, { encoding: Crypto.CryptoEncoding.HEX });

/** Throws a friendly error when the password is known to be leaked; passes when it is not, or cannot be checked. */
export const assertNotPwned = (password: string, fetchImpl?: typeof fetch): Promise<void> =>
  assertCore(password, { sha1: sha1Hex, ...(fetchImpl ? { fetchImpl } : {}) });
