/** Username sign-in (supabase/functions/username-login/login.js) and "server busy" (src/lib/auth/serverBusy.js). Fakes only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usernameLogin, GENERIC, BUSY } from '../../supabase/functions/username-login/login.js';
import { isServerBusy, within, SERVER_BUSY } from '../../src/lib/auth/serverBusy.js';

const found = { data: { locked: false, email: 'someone@example.test' }, error: null };
const session = { access_token: 'a', refresh_token: 'r' };
function run({ checks = [found], auth = { data: { session }, error: null }, record } = {}) {
  const recorded = []; let n = 0; let signIns = 0;
  return usernameLogin({
    check: async () => checks[Math.min(n++, checks.length - 1)],
    signIn: async () => { signIns += 1; if (auth instanceof Error) throw auth; return auth; },
    record: record ?? (async (ok) => { recorded.push(ok); }),
  }).then((r) => ({ ...r, recorded, checks: n, signIns }));
}

test('right details: the session, and the success is recorded', async () => {
  const r = await run();
  assert.deepEqual([r.status, r.body, r.recorded], [200, session, [true]]);
});

test('wrong password and unknown username look the same, and count', async () => {
  const wrong = await run({ auth: { data: { session: null }, error: { status: 400, message: 'Invalid login credentials' } } });
  const unknown = await run({ checks: [{ data: { locked: false, email: null }, error: null }] });
  assert.deepEqual([wrong.status, wrong.body.error, wrong.recorded], [401, GENERIC, [false]]);
  assert.deepEqual([unknown.status, unknown.body, unknown.recorded], [wrong.status, wrong.body, [false]]);
});

test('a slow or failing server is never a failed attempt', async () => {
  for (const auth of [{ data: { session: null }, error: { status: 504 } }, { data: { session: null }, error: { status: 500 } },
    { data: { session: null }, error: { status: 0 } }, { data: { session: null }, error: { status: 408 } }, new Error('Signal timed out.')]) {
    const r = await run({ auth });
    assert.deepEqual([r.status, r.body.error, r.recorded], [503, BUSY, []]);
  }
});

test('the lookup is retried once, then reported as busy', async () => {
  const bad = { data: null, error: { message: 'timeout' } };
  assert.equal((await run({ checks: [bad, found] })).status, 200);
  const r = await run({ checks: [bad, bad] });
  assert.deepEqual([r.status, r.checks, r.signIns, r.recorded], [503, 2, 0, []]);
});

test('a locked username is not tried', async () => {
  const r = await run({ checks: [{ data: { locked: true, email: 'x@example.test' }, error: null }] });
  assert.deepEqual([r.status, r.signIns], [429, 0]);
});

test('a signed-in answer does not wait for the bookkeeping', async () => {
  assert.equal((await run({ record: () => new Promise(() => {}) })).status, 200);
});

test('server busy: 5xx and timeouts, not wrong details or being offline', async () => {
  assert.deepEqual([{ status: 504 }, { status: 500 }, { code: 'request_timeout' }, { busy: true }].map(isServerBusy), [true, true, true, true]);
  assert.deepEqual([{ status: 400 }, { status: 0 }, { status: 429 }, null].map(isServerBusy), [false, false, false, false]);
  assert.equal(await within(Promise.resolve(7), 50), 7);
  await assert.rejects(within(new Promise(() => {}), 10), (e) => isServerBusy(e) && e.friendly && e.message === SERVER_BUSY);
});
