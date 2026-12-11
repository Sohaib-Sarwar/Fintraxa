/** Phone leaked-password check: expo-crypto SHA-1 into the shared (@core) module; only the hash prefix is sent. */
import { assertNotPwned, PWNED_MESSAGE } from '../pwnedPassword';

jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA1: 'SHA-1' },
  CryptoEncoding: { HEX: 'hex' },
  // Lowercase hex, as expo-crypto returns it. jest.mock factories may not use imports: require lazily.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  digestStringAsync: async (_alg: string, text: string) => require('crypto').createHash('sha1').update(text, 'utf8').digest('hex'),
}));

const SUFFIX = '1E4C9B93F3F0682250B6CF8331B7EE68FD8'; // SHA-1("password") = 5BAA6 + SUFFIX

test('a leaked password is refused; only the prefix is requested', async () => {
  const urls: string[] = [];
  const fetchImpl = (async (url: string) => { urls.push(url); return { ok: true, text: async () => `${SUFFIX}:42` }; }) as unknown as typeof fetch;
  await expect(assertNotPwned('password', fetchImpl)).rejects.toMatchObject({ message: PWNED_MESSAGE, friendly: true });
  expect(urls).toEqual(['https://api.pwnedpasswords.com/range/5BAA6']);
});

test('an unknown password, or no connection, passes', async () => {
  const clean = (async () => ({ ok: true, text: async () => 'ABC:1' })) as unknown as typeof fetch;
  await expect(assertNotPwned('password', clean)).resolves.toBeUndefined();
  const offline = (async () => { throw new TypeError('Network request failed'); }) as unknown as typeof fetch;
  await expect(assertNotPwned('password', offline)).resolves.toBeUndefined();
});
