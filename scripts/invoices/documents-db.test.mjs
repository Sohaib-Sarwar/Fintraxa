/**
 * transaction_documents + invoice_match / invoice_attach / invoice_delete (migration 20261210120000) on PGlite:
 * who can read and write, matching an invoice to the user's expenses, linking, creating, duplicates, rollback,
 * the per-user cap, and what happens when a transaction is deleted. Made-up users and invoices only.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createDb, asService, asUser } from '../db/harness.mjs';

let db;
const A = randomUUID(); const B = randomUUID();
const cat = {};
const txn = {};
const one = async (sql, p) => (await db.query(sql, p)).rows[0];
const sha = (c) => createHash('sha256').update(c).digest('hex');
const path = (user) => `${user}/${randomUUID()}.pdf`;

const doc = (over = {}) => ({
  kind: 'nust_fee', invoice_no: '0700101', one_bill: '100999000700101', term: 'Spring 2031', bill_month: null,
  issued_on: '2031-01-02', due_on: '2031-01-22', amount: '47500', instalment_no: 1, instalment_count: 4,
  title: 'NUST Fee – Spring 2031 (1 of 4)', storage_path: path(A), bytes: 90000, sha256: sha('a'), ...over,
});
const attach = (user, d, txnId = null, paidOn = null, note = 'Semester fee (Spring 2031) · Instalment 1 of 4 · Invoice 0700101') =>
  asService(db, () => one('select public.invoice_attach($1, $2::jsonb, $3, $4, $5) as r', [user, JSON.stringify(d), txnId, paidOn, note])).then((x) => x.r);
const match = (user, kind, no, amount, issued, due, s = sha('z')) =>
  asService(db, () => one('select public.invoice_match($1, $2, $3, $4, $5, $6, $7) as r', [user, kind, no, amount, issued, due, s])).then((x) => x.r);
const rejects = (p, code) => assert.rejects(p, (e) => { assert.match(e.message, new RegExp(code)); return true; });

before(async () => {
  db = await createDb({ seed: (d) => d.query(`insert into auth.users (id, email) values ($1, 'a@test'), ($2, 'b@test')`, [A, B]) });
  // Live Supabase grants clients table privileges on storage.objects and lets RLS decide; the harness does not.
  await db.query('grant select, insert, update, delete on storage.objects, public.income_expense_transactions to authenticated');
  const mk = async (user, name, type = 'expense', kind = 'spend') => (await one(
    `insert into public.categories (user_id, name, type, icon, kind) values ($1, $2, $3, 'School', $4) returning id`, [user, name, type, kind])).id;
  cat.nust = await mk(A, 'NUST');
  cat.mess = await mk(A, 'Mess Bill');
  cat.food = await mk(A, 'Food & Dining');
  cat.salary = await mk(A, 'Salary', 'income', 'active');
  cat.bNust = await mk(B, 'Nust');
  const t = async (user, amount, category, date, notes, type = 'debit') => (await one(
    `insert into public.income_expense_transactions (user_id, amount, type, category_id, date, notes) values ($1, $2, $3, $4, $5, $6) returning id`,
    [user, amount, type, category, date, notes])).id;
  txn.inst1 = await t(A, 47500, cat.nust, '2031-01-17', 'Semester 4 (Spring 2031) fee · Instalment 1 of 4 · Invoice 0700101');
  txn.inst2 = await t(A, 44000, cat.nust, '2031-02-06', 'Semester 4 (Spring 2031) fee · Instalment 2 of 4 · Invoice 0700102');
  txn.messOct = await t(A, 12500, cat.mess, '2031-10-05', 'Mess bill, October 2031');                 // no challan in note
  txn.messOld = await t(A, 12500, cat.mess, '2030-01-05', 'Mess bill, January 2030');                 // same amount, far away
  txn.food = await t(A, 12500, cat.food, '2031-10-06', 'Dinner');                                      // same amount, other category
  txn.salary = await t(A, 47500, cat.salary, '2031-01-17', 'Invoice 0700101 typo', 'credit');          // income: never a candidate
  txn.bInst = await t(B, 47500, cat.bNust, '2031-01-17', 'Fee · Invoice 0700101');
});

test('bucket: private, PDF only, 2 MB; clients may read only their own folder and never write', async () => {
  const b = await one(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'invoices'`);
  assert.deepEqual([b.public, Number(b.file_size_limit), b.allowed_mime_types], [false, 2097152, ['application/pdf']]);
  await db.query(`insert into storage.objects (bucket_id, name) values ('invoices', $1), ('invoices', $2)`, [`${A}/x.pdf`, `${B}/y.pdf`]);
  const seen = await asUser(db, A, () => db.query(`select name from storage.objects where bucket_id = 'invoices'`));
  assert.deepEqual(seen.rows.map((r) => r.name), [`${A}/x.pdf`]);
  await rejects(asUser(db, A, () => db.query(`insert into storage.objects (bucket_id, name) values ('invoices', $1)`, [`${A}/z.pdf`])), 'row-level security');
  const del = await asUser(db, A, () => db.query(`delete from storage.objects where bucket_id = 'invoices'`));
  assert.equal(del.rowCount, 0, 'no delete policy');
});

test('table: owner reads own rows only; clients cannot insert, update or delete; functions are service-role only', async () => {
  const r = await attach(A, doc(), txn.inst1);
  await rejects(asUser(db, A, () => db.query(
    `insert into public.transaction_documents (user_id, kind, invoice_no, term, amount, title, storage_path, bytes, sha256)
     values ($1, 'nust_fee', '1234', 'Fall 2031', 1, 'x x', $2, 1, $3)`, [A, path(A), sha('q')])), 'permission denied');
  await rejects(asUser(db, A, () => db.query(`update public.transaction_documents set title = 'hacked'`)), 'permission denied');
  await rejects(asUser(db, A, () => db.query(`delete from public.transaction_documents`)), 'permission denied');
  assert.equal((await asUser(db, A, () => db.query('select id from public.transaction_documents'))).rows.length, 1);
  assert.equal((await asUser(db, B, () => db.query('select id from public.transaction_documents'))).rows.length, 0);
  for (const fn of [
    `public.invoice_match('${A}', 'nust_fee', '1234', 1, null, null, null)`,
    `public.invoice_attach('${A}', '{}'::jsonb, null, null, null)`,
    `public.invoice_delete('${A}', '${r.document_id}')`,
  ]) {
    await rejects(asUser(db, A, () => db.query(`select ${fn}`)), 'permission denied');
  }
  await asService(db, () => db.query('select public.invoice_delete($1, $2)', [A, r.document_id]));
});

test('match: the expense whose note names the invoice comes first; leading zeros ignored; other users and income never match', async () => {
  const m = await match(A, 'nust_fee', '700101', 47500, '2031-01-02', '2031-01-22');
  assert.equal(m.duplicate, null);
  assert.equal(m.candidates[0].id, txn.inst1);
  assert.equal(m.candidates[0].reason, 'invoice_no');
  assert.equal(m.candidates[0].has_document, false);
  assert.ok(!m.candidates.some((c) => c.id === txn.salary || c.id === txn.bInst));
  assert.deepEqual(m.category, { id: cat.nust, name: 'NUST' });
});

test('match: no number in any note → same category, same amount (± Rs 2), near the dates; other categories and far dates excluded', async () => {
  const m = await match(A, 'mess_bill', '223344', 12501, '2031-09-27', '2031-10-09');
  assert.deepEqual(m.candidates.map((c) => [c.id, c.reason]), [[txn.messOct, 'amount_date']]);
  assert.deepEqual(m.category, { id: cat.mess, name: 'Mess Bill' });
  const none = await match(A, 'hostel_rent', '600001', 60000, '2031-10-14', '2031-11-05');
  assert.deepEqual([none.candidates, none.category], [[], null], 'no Hostel category yet: it would be created');
  await rejects(match(A, 'transport', '1234', 1, null, null), 'bad_invoice');
  await rejects(match(A, 'nust_fee', '12a4', 1, null, null), 'bad_invoice');
});

test('attach to an existing expense; then the same invoice, the same file, or a second invoice on that expense are refused', async () => {
  const d = doc({ storage_path: path(A), sha256: sha('b') });
  const r = await attach(A, d, txn.inst1);
  assert.equal(r.transaction_id, txn.inst1);
  assert.equal(r.created, false);
  const m = await match(A, 'nust_fee', '0700101', 47500, '2031-01-02', '2031-01-22', sha('b'));
  assert.deepEqual([m.duplicate.document_id, m.duplicate.transaction_id, m.duplicate.same_file], [r.document_id, txn.inst1, true]);
  assert.equal(m.candidates[0].has_document, true);
  await rejects(attach(A, doc({ invoice_no: '700101', storage_path: path(A), sha256: sha('c') }), txn.inst2), 'duplicate_invoice');
  await rejects(attach(A, doc({ invoice_no: '0700102', storage_path: path(A), sha256: sha('b') }), txn.inst2), 'duplicate_file');
  await rejects(attach(A, doc({ invoice_no: '0700102', storage_path: path(A), sha256: sha('d') }), txn.inst1), 'transaction_has_invoice');
  await asService(db, () => db.query('select public.invoice_delete($1, $2)', [A, r.document_id]));
});

test("attach never links to someone else's transaction, an income, or a missing one", async () => {
  await rejects(attach(A, doc({ storage_path: path(A), sha256: sha('e') }), txn.bInst), 'transaction_not_found');
  await rejects(attach(A, doc({ storage_path: path(A), sha256: sha('e') }), txn.salary), 'transaction_not_found');
  await rejects(attach(A, doc({ storage_path: path(A), sha256: sha('e') }), randomUUID()), 'transaction_not_found');
  // Defence in depth: even a direct service-role insert cannot point at another user's transaction or folder.
  await rejects(asService(db, () => db.query(
    `insert into public.transaction_documents (user_id, transaction_id, kind, invoice_no, term, amount, title, storage_path, bytes, sha256)
     values ($1, $2, 'nust_fee', '7777', 'Fall 2031', 1, 'x x x', $3, 1, $4)`, [A, txn.bInst, path(A), sha('f')])), 'transaction_not_found');
  await rejects(asService(db, () => db.query(
    `insert into public.transaction_documents (user_id, kind, invoice_no, term, amount, title, storage_path, bytes, sha256)
     values ($1, 'nust_fee', '7777', 'Fall 2031', 1, 'x x x', $2, 1, $3)`, [A, path(B), sha('f')])), 'path_owner');
});

test('create from the invoice: new expense with the invoice amount, paid date and note, in the matching category', async () => {
  await rejects(attach(A, doc({ invoice_no: '0700001', storage_path: path(A), sha256: sha('g') }), null, null), 'paid_on_required');
  const r = await attach(A, doc({ invoice_no: '0700001', amount: '55000', storage_path: path(A), sha256: sha('g') }), null, '2031-08-29', 'Semester fee (Fall 2031) · Instalment 1 of 4 · Invoice 0700001');
  assert.equal(r.created, true);
  const t = await one('select amount, type, category_id, date::text, notes from public.income_expense_transactions where id = $1', [r.transaction_id]);
  assert.deepEqual([Number(t.amount), t.type, t.category_id, t.date, t.notes], [55000, 'debit', cat.nust, '2031-08-29', 'Semester fee (Fall 2031) · Instalment 1 of 4 · Invoice 0700001']);
});

test("create: a missing category is created (case-insensitive reuse otherwise); an income category of that name is never used", async () => {
  const r = await attach(A, doc({ kind: 'hostel_rent', invoice_no: '0600001', term: 'Fall 2031', amount: '60000', instalment_no: null, instalment_count: null,
    title: 'Hostel Rent – Fall 2031', storage_path: path(A), sha256: sha('h') }), null, '2031-10-16', 'Fall 2031 hostel rent · Invoice 0600001');
  const c = await one('select c.name, c.type, c.kind, c.icon from public.income_expense_transactions t join public.categories c on c.id = t.category_id where t.id = $1', [r.transaction_id]);
  assert.deepEqual(c, { name: 'Hostel Rent', type: 'expense', kind: 'spend', icon: 'Home' });
  const rb = await attach(B, doc({ storage_path: path(B), sha256: sha('i') }), null, '2031-01-17', 'note');
  assert.equal((await one('select category_id from public.income_expense_transactions where id = $1', [rb.transaction_id])).category_id, cat.bNust, '"Nust" reused');
  await db.query(`insert into public.categories (user_id, name, type, icon, kind) values ($1, 'Mess Bill', 'income', 'Work', 'active')`, [B]);
  await rejects(attach(B, doc({ kind: 'mess_bill', invoice_no: '223344', term: null, bill_month: '2031-10-01', amount: '12500', instalment_no: null, instalment_count: null,
    title: 'Mess Bill – October 2031', storage_path: path(B), sha256: sha('j') }), null, '2031-10-05', 'note'), 'category_conflict');
});

test('all or nothing: when the invoice cannot be stored, the new expense is not created either', async () => {
  const before = Number((await one('select count(*) from public.income_expense_transactions where user_id = $1', [A])).count);
  await rejects(attach(A, doc({ invoice_no: '0700001', storage_path: path(A), sha256: sha('k') }), null, '2031-09-01', 'dup'), 'duplicate_invoice');
  await rejects(attach(A, doc({ invoice_no: '0700009', title: 'x', storage_path: path(A), sha256: sha('l') }), null, '2031-09-01', 'bad title'), 'check');
  const after = Number((await one('select count(*) from public.income_expense_transactions where user_id = $1', [A])).count);
  assert.equal(after, before);
});

test('a deleted transaction keeps its invoice (unlinked), and delete removes only your own document', async () => {
  const t = (await one(`insert into public.income_expense_transactions (user_id, amount, type, category_id, date, notes) values ($1, 9310, 'debit', $2, '2031-04-05', 'Mess bill, April 2031 · Challan 123921') returning id`, [A, cat.mess])).id;
  const r = await attach(A, doc({ kind: 'mess_bill', invoice_no: '123921', term: null, bill_month: '2031-04-01', amount: '9310', instalment_no: null, instalment_count: null,
    title: 'Mess Bill – April 2031', storage_path: path(A), sha256: sha('m') }), t);
  await asUser(db, A, () => db.query('delete from public.income_expense_transactions where id = $1', [t]));
  const d = await one('select transaction_id, storage_path from public.transaction_documents where id = $1', [r.document_id]);
  assert.equal(d.transaction_id, null);
  await rejects(asService(db, () => db.query('select public.invoice_delete($1, $2)', [B, r.document_id])), 'not_found');
  const p = await asService(db, () => one('select public.invoice_delete($1, $2) as p', [A, r.document_id]));
  assert.equal(p.p, d.storage_path);
});

test('per-user cap: 100 MB in total', async () => {
  const C = randomUUID();
  await db.query(`insert into auth.users (id, email) values ($1, 'c@test')`, [C]);
  for (let i = 0; i < 50; i++) {
    await db.query(`insert into public.transaction_documents (user_id, kind, invoice_no, term, amount, title, storage_path, bytes, sha256)
      values ($1, 'nust_fee', $2, 'Fall 2031', 1, 'Filler doc', $3, 2097152, $4)`, [C, String(10000 + i), path(C), (i.toString(16).padStart(2, '0')).repeat(32)]);
  }
  await rejects(attach(C, doc({ storage_path: path(C), sha256: sha('n') }), null, '2031-01-17', 'x'), 'quota');
});
