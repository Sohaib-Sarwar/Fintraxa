/**
 * The stored closing keeps its own printed precision (it becomes a unit checkpoint): a 2-dp closing beside 4-dp rows
 * must stay "100.12", never be padded to "100.1200" and mistaken for a 4-dp balance (SQA 2026-11-30).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcileSection } from '../../supabase/functions/_shared/mf/reconcile.js';

test('printed_closing keeps the closing\'s own decimals', () => {
  const ev = (u) => ({ unit_delta: u, running_balance_units: null, source_key: u });
  const coarse = reconcileSection({ key: 'f|A', opening: null, closing: { units: '100.12' } }, [ev('100.1234')]);
  assert.equal(coarse.unit_chain.printed_closing, '100.12');
  const ubl = reconcileSection({ key: 'f|B', opening: null, closing: { units: '1234.5678' } }, [ev('1234.57')]);
  assert.equal(ubl.unit_chain.printed_closing, '1234.5678');
  assert.equal(ubl.status, 'rounding');
});
