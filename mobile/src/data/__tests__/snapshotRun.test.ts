/**
 * requestSnapshotRun: the phone's recompute requests stay bounded (free Supabase plan) — one at a time, a minute
 * apart counted from the end of a run, no chasing a pending date a finished run could not clear, and a forced
 * request (new prices) never reuses a run that read the old ones.
 */
// jest.mock calls below are hoisted above this import by babel-jest.
import { requestSnapshotRun, resetSnapshotRunState, SNAPSHOT_RUN_GAP_MS, SNAPSHOT_SAME_PENDING_MS } from '../queries';

const mockInvoke = jest.fn();
const mockInvalidate = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: (...a: unknown[]) => mockInvoke(...a) } } }));
jest.mock('@/lib/queryClient', () => ({ queryClient: { invalidateQueries: (...a: unknown[]) => mockInvalidate(...a) } }));
jest.mock('@/lib/auth', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/env', () => ({ env: {} }));

let now = 1_000_000;
beforeEach(() => {
  resetSnapshotRunState();
  mockInvoke.mockReset().mockResolvedValue({ error: null });
  mockInvalidate.mockReset();
  now = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(() => jest.restoreAllMocks());

test('a finished run re-reads the snapshots', async () => {
  await expect(requestSnapshotRun()).resolves.toBe(true);
  expect(mockInvoke).toHaveBeenCalledWith('portfolio-snapshot', { body: { mode: 'user' } });
  expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ['snapshots'] });
});

test('concurrent requests share one run', async () => {
  const a = requestSnapshotRun({ pending: '2026-11-30' });
  const b = requestSnapshotRun();
  await Promise.all([a, b]);
  expect(mockInvoke).toHaveBeenCalledTimes(1);
});

test('at most one run a minute, counted from the end of the last run', async () => {
  let finish: (v: { error: null }) => void = () => {};
  mockInvoke.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
  const first = requestSnapshotRun();
  now += 5 * 60_000; // a slow run: 5 minutes
  finish({ error: null });
  await first;
  now += SNAPSHOT_RUN_GAP_MS - 1;
  await expect(requestSnapshotRun()).resolves.toBe(false);
  now += 1;
  await expect(requestSnapshotRun()).resolves.toBe(true);
  expect(mockInvoke).toHaveBeenCalledTimes(2);
});

test('a pending date a finished run did not clear is not chased for ten minutes; a new date is', async () => {
  await requestSnapshotRun({ pending: '2026-11-30' });
  now += SNAPSHOT_RUN_GAP_MS;
  await expect(requestSnapshotRun({ pending: '2026-11-30' })).resolves.toBe(false);
  await expect(requestSnapshotRun({ pending: '2026-10-01' })).resolves.toBe(true); // an earlier change: run
  now += SNAPSHOT_RUN_GAP_MS;
  await requestSnapshotRun({ pending: '2026-11-30' }).then((r) => expect(r).toBe(true)); // settled is now 10-01
  now += SNAPSHOT_SAME_PENDING_MS;
  await expect(requestSnapshotRun({ pending: '2026-11-30' })).resolves.toBe(true);
  expect(mockInvoke).toHaveBeenCalledTimes(4);
});

test('a failed run does not re-read and does not loop', async () => {
  mockInvoke.mockResolvedValueOnce({ error: new Error('down') });
  await expect(requestSnapshotRun({ pending: '2026-11-30' })).resolves.toBe(false);
  expect(mockInvalidate).not.toHaveBeenCalled();
  await expect(requestSnapshotRun({ pending: '2026-11-30' })).resolves.toBe(false); // within the minute
  mockInvoke.mockRejectedValueOnce(new Error('offline'));
  now += SNAPSHOT_RUN_GAP_MS;
  await expect(requestSnapshotRun()).resolves.toBe(false);
  expect(mockInvoke).toHaveBeenCalledTimes(2);
});

test('force (new prices) skips the gap and queues after a run in flight', async () => {
  let finish: (v: { error: null }) => void = () => {};
  mockInvoke.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
  const first = requestSnapshotRun();
  const forced = requestSnapshotRun({ force: true });
  expect(mockInvoke).toHaveBeenCalledTimes(1);
  finish({ error: null });
  await first;
  await expect(forced).resolves.toBe(true);
  expect(mockInvoke).toHaveBeenCalledTimes(2);
});

test('several forced requests during a run share one follow-up run', async () => {
  let finish: (v: { error: null }) => void = () => {};
  mockInvoke.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
  const first = requestSnapshotRun();
  const f1 = requestSnapshotRun({ force: true });
  const f2 = requestSnapshotRun({ force: true });
  const f3 = requestSnapshotRun({ force: true });
  finish({ error: null });
  await Promise.all([first, f1, f2, f3]);
  expect(mockInvoke).toHaveBeenCalledTimes(2);
});
