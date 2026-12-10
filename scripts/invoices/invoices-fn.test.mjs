/**
 * `invoices` Edge Function (supabase/functions/invoices/handler.js) with in-memory storage and database fakes and
 * MADE-UP invoices rendered as pdf.js-style text items. Checks the request flow and, above all, that every stored
 * field comes from the server's own re-read of the PDF — never from the client.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { handle, HttpError, MAX_BYTES } from '../../supabase/functions/invoices/handler.js';

const USER = randomUUID();
const OTHER = randomUUID();

/** A fake pdf.js document from rows of [text, x] cells (y descends per row). */
const fakePdf = (rows) => ({
  numPages: 1,
  getPage: async () => ({
    getTextContent: async () => ({
      items: rows.flatMap((cells, i) => cells.map(([str, x]) => ({ str, transform: [1, 0, 0, 9, x, 800 - i * 14], width: str.length * 5, height: 9 }))),
    }),
  }),
  destroy() {},
});
const FEE = [
  [['Invoice #', 20], ['0700002', 120]], [['Invoice Date', 20], ['10-Aug-2031', 120]], [['Due Date', 20], ['07-Oct-2031', 120]],
  [['Student Name', 20], ['Test Student', 120]], [['Term', 20], ['Fall 2031', 160]],
  [['Description', 20], ['Amount (Rs.)', 160]],
  [['Tuition Fee', 20], ['200000.0', 160]], [['ECA Charges', 20], ['900.0', 160]], [['Library Fee', 20], ['900.0', 160]],
  [['IT', 20], ['2300.0', 160]], [['Health Facilities charges', 20], ['900.0', 160]],
  [['Remaining Installment (2031-11-10)', 20], ['100,000', 160]],
  [['Total Current', 20]], [['1-Bill Invoice # 100999000700002', 20], ['50,000', 160]],
  [['Payable Amount upto 07-Oct-2031', 20]], [['Rs. 50,000/-', 60]],
  [['For Queries', 20], ['fee@nust.edu.pk', 70]],
];
const OTHER_DOC = [[['AKD SECURITIES LIMITED', 20]], [['Trade confirmation', 20]]];

/** The "file" is the JSON of its rows; the fake pdf opener parses it back. Real bytes → real SHA-256. */
const fileOf = (rows) => new TextEncoder().encode(JSON.stringify(rows));
const shaOf = (b) => createHash('sha256').update(b).digest('hex');

function world({ rpc = {}, txns = {} } = {}) {
  const store = new Map();   // `${bucket}:${path}` → bytes
  const calls = [];
  const deps = {
    userId: USER,
    download: async (b, p) => store.get(`${b}:${p}`) ?? null,
    upload: async (b, p, bytes) => { calls.push(['upload', b, p]); store.set(`${b}:${p}`, bytes); return {}; },
    remove: async (b, ps) => { for (const p of ps) { calls.push(['remove', b, p]); store.delete(`${b}:${p}`); } },
    rpc: async (fn, args) => {
      calls.push(['rpc', fn, args]);
      const r = rpc[fn];
      return typeof r === 'function' ? r(args) : (r ?? { data: null, error: null });
    },
    getTransaction: async (id) => txns[id] ?? null,
    openPdf: async (bytes) => {
      const rows = JSON.parse(new TextDecoder().decode(bytes));
      if (rows === 'locked') throw Object.assign(new Error('locked'), { name: 'PasswordException' });
      return fakePdf(rows);
    },
    newId: () => '11111111-2222-4333-8444-555555555555',
    today: () => '2031-10-20',
  };
  const stage = (rows, user = USER) => {
    const bytes = fileOf(rows);
    const path = `${user}/${shaOf(bytes)}.pdf`;
    store.set(`mf-statements:${path}`, bytes);
    return path;
  };
  return { deps, store, calls, stage, run: (body) => handle({ ...deps, body }) };
}

const MATCH = {
  data: {
    duplicate: null, category: { id: 'c1', name: 'NUST' },
    candidates: [{ id: 't-inst2', date: '2031-10-02', amount: 50000, notes: 'Semester 5 (Fall 2031) fee · Instalment 2 of 4 · Invoice 0700002', category: 'NUST', has_document: false, reason: 'invoice_no' }],
  },
  error: null,
};

test('read: recognised, matched, and named with the linked instalment number; nothing written', async () => {
  const w = world({ rpc: { invoice_match: MATCH } });
  const path = w.stage(FEE);
  const r = await w.run({ action: 'read', storage_path: path });
  assert.equal(r.kind, 'invoice');
  assert.deepEqual([r.invoice.kind, r.invoice.invoice_no, r.invoice.term, r.invoice.amount, r.invoice.due_on], ['nust_fee', '0700002', 'Fall 2031', '50000', '2031-10-07']);
  assert.equal(r.title, 'NUST Fee – Fall 2031 (2 of 4)');
  assert.equal(r.file_name, 'NUST Fee – Fall 2031 (2 of 4).pdf');
  assert.equal(r.suggested_transaction_id, 't-inst2');
  assert.equal(r.storage_path, path);
  const m = w.calls.find((c) => c[1] === 'invoice_match')[2];
  assert.deepEqual([m.p_user, m.p_kind, m.p_invoice_no, m.p_amount], [USER, 'nust_fee', '0700002', '50000']);
  assert.ok(!w.calls.some((c) => c[0] === 'upload' || c[0] === 'remove'), 'read never writes or deletes the staged invoice');
});

test('read: a document that is not a NUST invoice is reported and its staged copy deleted', async () => {
  const w = world();
  const path = w.stage(OTHER_DOC);
  const r = await w.run({ action: 'read', storage_path: path });
  assert.deepEqual([r.kind, r.reason], ['unknown', 'unrecognised']);
  assert.equal(w.store.has(`mf-statements:${path}`), false);
  const locked = w.stage('locked');
  assert.equal((await w.run({ storage_path: locked })).reason, 'password', 'default action is read');
});

test("read: another user's file, a bad path, a swapped file or an oversize file are refused", async () => {
  const w = world({ rpc: { invoice_match: MATCH } });
  await assert.rejects(w.run({ storage_path: w.stage(FEE, OTHER) }), (e) => e instanceof HttpError && e.status === 403);
  await assert.rejects(w.run({ storage_path: '../x.pdf' }), (e) => e.status === 400);
  await assert.rejects(w.run({ storage_path: `${USER}/${'0'.repeat(64)}.pdf` }), (e) => e.status === 404);
  const path = w.stage(FEE);
  w.store.set(`mf-statements:${path}`, fileOf(OTHER_DOC));          // contents no longer match the hash in the name
  await assert.rejects(w.run({ storage_path: path }), (e) => e.code === 'hash_mismatch');
  const big = new Uint8Array(MAX_BYTES + 1);
  const bigPath = `${USER}/${shaOf(big)}.pdf`;
  w.store.set(`mf-statements:${bigPath}`, big);
  await assert.rejects(w.run({ storage_path: bigPath }), (e) => e.code === 'too_big');
  assert.equal(w.store.has(`mf-statements:${bigPath}`), false);
});

test('save + link: every stored field comes from the server re-read; client-sent fields are ignored', async () => {
  let attached;
  const w = world({
    txns: { 't-inst2': { id: 't-inst2', type: 'debit', notes: 'Semester 5 (Fall 2031) fee · Instalment 2 of 4 · Invoice 0700002' } },
    rpc: { invoice_attach: (a) => { attached = a; return { data: { document_id: 'd1', transaction_id: 't-inst2', created: false }, error: null }; } },
  });
  const path = w.stage(FEE);
  const r = await w.run({ action: 'save', storage_path: path, transaction_id: '0b1c2d3e-0000-4000-8000-000000000001', amount: '1', kind: 'mess_bill', title: 'evil' })
    .catch((e) => e);
  assert.equal(r.code, 'transaction_not_found', 'unknown transaction id → refused before anything is stored');
  assert.ok(!w.calls.some((c) => c[0] === 'upload'));

  w.deps.getTransaction = async (id) => (id === '0b1c2d3e-0000-4000-8000-000000000001' ? { id, type: 'debit', notes: 'Semester 5 (Fall 2031) fee · Instalment 2 of 4 · Invoice 0700002' } : null);
  const ok = await handle({ ...w.deps, body: { action: 'save', storage_path: path, transaction_id: '0b1c2d3e-0000-4000-8000-000000000001', amount: '1', kind: 'mess_bill', title: 'evil' } });
  assert.equal(ok.saved, true);
  assert.equal(ok.title, 'NUST Fee – Fall 2031 (2 of 4)');
  const d = attached.p_doc;
  assert.deepEqual([d.kind, d.invoice_no, d.amount, d.term, d.title, d.instalment_no, d.instalment_count, d.sha256], ['nust_fee', '0700002', '50000', 'Fall 2031', 'NUST Fee – Fall 2031 (2 of 4)', 2, 4, path.split('/')[1].slice(0, 64)]);
  assert.equal(d.storage_path, `${USER}/11111111-2222-4333-8444-555555555555.pdf`, 'random object name in the owner folder');
  assert.equal(attached.p_user, USER);
  assert.equal(attached.p_paid_on, null);
  assert.equal(attached.p_note, null, 'an existing transaction keeps its own note');
  assert.ok(w.store.has(`invoices:${d.storage_path}`));
  assert.equal(w.store.has(`mf-statements:${path}`), false, 'staged copy removed after saving');
});

test('save: the stored file is the whole PDF even though pdf.js detaches the buffer it reads (live failure 2026-12-10)', async () => {
  const w = world({
    txns: { '0b1c2d3e-0000-4000-8000-000000000009': { id: '0b1c2d3e-0000-4000-8000-000000000009', type: 'debit', notes: 'Semester 5 (Fall 2031) fee · Instalment 2 of 4 · Invoice 0700002' } },
    rpc: { invoice_attach: () => ({ data: { document_id: 'd1', transaction_id: '0b1c2d3e-0000-4000-8000-000000000009', created: false }, error: null }) },
  });
  const open = w.deps.openPdf;
  // Like pdf.js: parse, then take ownership of the buffer (transfer detaches the caller's copy).
  w.deps.openPdf = async (bytes) => { const pdf = await open(bytes); structuredClone(bytes.buffer, { transfer: [bytes.buffer] }); return pdf; };
  let uploaded = null;
  w.deps.upload = async (b, p, bytes) => { uploaded = new Uint8Array(bytes); return {}; };   // copying a detached buffer throws
  const path = w.stage(FEE);
  const r = await w.run({ action: 'save', storage_path: path, transaction_id: '0b1c2d3e-0000-4000-8000-000000000009' });
  assert.equal(r.saved, true);
  assert.equal(shaOf(uploaded), path.split('/')[1].slice(0, 64), 'the stored bytes are the staged file, intact');
});

test('save + create: paid date required and sane; the note is formal and derived from the invoice', async () => {
  let attached;
  const w = world({ rpc: { invoice_attach: (a) => { attached = a; return { data: { document_id: 'd2', transaction_id: 't-new', created: true }, error: null }; } } });
  const path = w.stage(FEE);
  await assert.rejects(w.run({ action: 'save', storage_path: path }), (e) => e.code === 'paid_on_required');
  await assert.rejects(w.run({ action: 'save', storage_path: path, paid_on: '2031-02-30' }), (e) => e.code === 'bad_date');
  await assert.rejects(w.run({ action: 'save', storage_path: path, paid_on: '2031-10-25' }), (e) => e.code === 'bad_date', 'future');
  await assert.rejects(w.run({ action: 'save', storage_path: path, paid_on: '2031-01-01' }), (e) => e.code === 'bad_date', 'long before the invoice');
  const r = await w.run({ action: 'save', storage_path: path, paid_on: '2031-10-02' });
  assert.equal(r.created, true);
  assert.equal(attached.p_paid_on, '2031-10-02');
  assert.equal(attached.p_note, 'Semester fee (Fall 2031) · Instalment due 7 Oct 2031 · Invoice 0700002');
  assert.equal(attached.p_doc.title, 'NUST Fee – Fall 2031 (instalment due 7 Oct 2031)');
});

test('save: when the database refuses, the stored file is removed again and the user gets a clear message', async () => {
  const w = world({
    txns: { 'aaaaaaaa-0000-4000-8000-000000000001': { id: 'x', type: 'debit', notes: null } },
    rpc: { invoice_attach: { data: null, error: { message: 'transaction_has_invoice', code: 'P0001' } } },
  });
  const path = w.stage(FEE);
  await assert.rejects(w.run({ action: 'save', storage_path: path, transaction_id: 'aaaaaaaa-0000-4000-8000-000000000001' }),
    (e) => e.status === 409 && e.message === 'That transaction already has an official invoice.');
  assert.ok(![...w.store.keys()].some((k) => k.startsWith('invoices:')), 'no orphan file');
  assert.ok(w.store.has(`mf-statements:${path}`), 'staged copy kept so the user can choose another transaction');
  const income = world({ txns: { 'aaaaaaaa-0000-4000-8000-000000000002': { id: 'y', type: 'credit', notes: null } } });
  await assert.rejects(income.run({ action: 'save', storage_path: income.stage(FEE), transaction_id: 'aaaaaaaa-0000-4000-8000-000000000002' }), (e) => e.code === 'transaction_not_found');
});

test('delete: removes the record through the database, then the file; bad ids refused', async () => {
  const w = world({ rpc: { invoice_delete: (a) => (a.p_id === 'bbbbbbbb-0000-4000-8000-000000000001' ? { data: `${USER}/f.pdf`, error: null } : { data: null, error: { message: 'not_found' } }) } });
  w.store.set(`invoices:${USER}/f.pdf`, new Uint8Array(1));
  assert.deepEqual(await w.run({ action: 'delete', document_id: 'bbbbbbbb-0000-4000-8000-000000000001' }), { deleted: true });
  assert.equal(w.store.has(`invoices:${USER}/f.pdf`), false);
  assert.equal(w.calls.find((c) => c[1] === 'invoice_delete')[2].p_user, USER);
  await assert.rejects(w.run({ action: 'delete', document_id: 'bbbbbbbb-0000-4000-8000-000000000002' }), (e) => e.status === 404);
  await assert.rejects(w.run({ action: 'delete', document_id: 'nope' }), (e) => e.status === 400);
  await assert.rejects(w.run({ action: 'drop-table' }), (e) => e.code === 'bad_action');
});

test('the function ships the same reader as the app (vendor copies in sync)', () => {
  execFileSync(process.execPath, ['scripts/sync-doc-intake.mjs', '--check'], { stdio: 'pipe' });
});
