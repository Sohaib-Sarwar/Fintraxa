// The "no transactions" notice (web src/lib/mf/noActivity.js; the app keeps a copy in
// mobile/src/features/upload/noActivity.ts — this test also checks the copy says the same).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { noActivityView } from '../../src/lib/mf/noActivity.js';

const ok = { section_key: 'k', fund: 'Example Money Market Fund', unit_class: 'GROWTH UNITS', opening: '12.5000', closing: '12.5000', value: '6250.00', value_date: '2026-12-10', status: 'ok', message: null };
const period = { periodFrom: '2026-12-01', periodTo: '2026-12-10' };

test('statements with transactions get no notice', () => {
  assert.equal(noActivityView({ events: 2 }, 0), null);
  assert.equal(noActivityView({ events: 0 }, 1), null);
  assert.equal(noActivityView(null, 0), null);
});

test('no activity with matching units is a calm notice with each fund', () => {
  const v = noActivityView({ events: 0, no_activity: true, balances: [ok], issues: [], period }, 0);
  assert.equal(v.tone, 'ok');
  assert.equal(v.title, 'No transactions in this statement');
  assert.equal(v.from, '2026-12-01');
  assert.deepEqual(v.funds.map((f) => [f.units, f.value, f.ok]), [['12.5000', '6250.00', true]]);
  assert.deepEqual(v.notes, []);
});

test('a units gap or a misread is a warning that carries the reason', () => {
  const gap = { ...ok, status: 'missing', message: 'This statement starts on 1 Dec 2026 with 12.5000 units; your records have 0.0000 before that day.' };
  const v = noActivityView({ events: 0, no_activity: false, balances: [gap], issues: [], period }, 0);
  assert.equal(v.tone, 'warn');
  assert.equal(v.title, 'No transactions found');
  assert.deepEqual(v.notes, [gap.message]);
  const w = noActivityView({ events: 0, no_activity: true, balances: [ok], issues: [{ code: 'UNCITED_LINE', message: 'Dated line p1-l9 was not extracted.' }] }, 0);
  assert.equal(w.tone, 'warn');
  assert.deepEqual(w.notes, ['Dated line p1-l9 was not extracted.']);
});

test('an old empty import (no balances recorded) gets the generic warning', () => {
  const v = noActivityView({ events: 0 }, 0);
  assert.equal(v.tone, 'warn');
  assert.equal(v.funds.length, 0);
  assert.match(v.body, /No transactions could be read/);
});

test('the app copy uses the same titles and wording for the calm case', () => {
  const ts = readFileSync(new URL('../../mobile/src/features/upload/noActivity.ts', import.meta.url), 'utf8');
  for (const s of ['No transactions in this statement', 'No transactions found',
    'Nothing was bought, sold or paid out in this period, so nothing was added. Your units match the statement.',
    'This statement has no transactions, so nothing was added. Check the note below before relying on it.']) {
    assert.ok(ts.includes(s), `app copy is missing: ${s}`);
  }
});
