/** src/lib/invoices/client.js: file checks, category → invoice kind, the "missing invoices" list, error messages. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  checkInvoiceFile, invoiceKindOfCategory, missingInvoices, INVOICE_CATEGORY_NAMES, INVOICE_MAX_BYTES,
  readInvoice, saveInvoice, invoiceLink, stageInvoice, InvoiceUploadError,
} from '../../src/lib/invoices/client.js';

const pdf = (n = 20) => { const b = new Uint8Array(n); b.set([0x25, 0x50, 0x44, 0x46], 0); return b; };

test('file checks: empty, over 2 MB and non-PDF files are refused with a clear message', () => {
  assert.throws(() => checkInvoiceFile(new Uint8Array(0)), (e) => e instanceof InvoiceUploadError && e.code === 'empty');
  assert.throws(() => checkInvoiceFile(pdf(INVOICE_MAX_BYTES + 1)), (e) => e.code === 'too_big' && /2 MB/.test(e.message));
  assert.throws(() => checkInvoiceFile(new TextEncoder().encode('hello world, not a pdf')), (e) => e.code === 'not_pdf');
  assert.doesNotThrow(() => checkInvoiceFile(pdf()));
});

test('category names map to invoice kinds (case-insensitive); "Education" alone is not claimed', () => {
  assert.equal(invoiceKindOfCategory('NUST'), 'nust_fee');
  assert.equal(invoiceKindOfCategory(' semester fee '), 'nust_fee');
  assert.equal(invoiceKindOfCategory('Hostel Rent'), 'hostel_rent');
  assert.equal(invoiceKindOfCategory('Mess Bill'), 'mess_bill');
  assert.equal(invoiceKindOfCategory('Education'), null);
  assert.equal(invoiceKindOfCategory('Food & Dining'), null);
  assert.equal(invoiceKindOfCategory(null), null);
});

test('the category list is the same one the database matches with (migration)', () => {
  const sql = readFileSync('supabase/migrations/20261210120000_transaction_documents.sql', 'utf8');
  for (const [kind, names] of Object.entries(INVOICE_CATEGORY_NAMES)) {
    const m = new RegExp(`when '${kind}' then array\\[([^\\]]+)\\]`).exec(sql);
    assert.ok(m, kind);
    assert.deepEqual(m[1].split(',').map((x) => x.trim().replace(/^'|'$/g, '')), names, kind);
  }
});

test('missing invoices: fee / hostel / mess expenses with no stored invoice, newest first', () => {
  const txns = [
    { id: 'a', type: 'debit', date: '2031-01-17', categories: { name: 'NUST' } },
    { id: 'b', type: 'debit', date: '2031-03-05', categories: { name: 'Mess Bill' } },
    { id: 'c', type: 'debit', date: '2031-02-01', categories: { name: 'Hostel Rent' } },
    { id: 'd', type: 'debit', date: '2031-02-02', categories: { name: 'Groceries' } },
    { id: 'e', type: 'credit', date: '2031-02-03', categories: { name: 'NUST' } },
  ];
  const out = missingInvoices(txns, [{ transaction_id: 'c' }, { transaction_id: null }]);
  assert.deepEqual(out.map((x) => [x.txn.id, x.kind]), [['b', 'mess_bill'], ['a', 'nust_fee']]);
});

test('function errors reach the user as the server wrote them; a missing function says so', async () => {
  const sbWith = (status, body, json = true) => ({
    functions: { invoke: async () => ({ data: null, error: { context: new Response(json ? JSON.stringify(body) : 'nope', { status, headers: { 'content-type': json ? 'application/json' : 'text/plain' } }) } }) },
  });
  await assert.rejects(readInvoice(sbWith(409, { error: 'This invoice is already saved.', code: 'duplicate_invoice' }), 'p'),
    (e) => e instanceof InvoiceUploadError && e.message === 'This invoice is already saved.' && e.code === 'duplicate_invoice');
  await assert.rejects(readInvoice(sbWith(404, null, false), 'p'), (e) => /not switched on/.test(e.message));
  let sent;
  const ok = { functions: { invoke: async (_n, { body }) => { sent = body; return { data: { saved: true }, error: null }; } } };
  await saveInvoice(ok, { storagePath: 'x', transactionId: 't', paidOn: '2031-01-01' });
  assert.deepEqual(sent, { action: 'save', storage_path: 'x', transaction_id: 't' }, 'a link never also sends a paid date');
  await saveInvoice(ok, { storagePath: 'x', paidOn: '2031-01-01' });
  assert.deepEqual(sent, { action: 'save', storage_path: 'x', paid_on: '2031-01-01' });
});

test('download links are 60 seconds and carry the formal file name; staging tolerates an identical earlier upload', async () => {
  let args;
  const sb = { storage: { from: (b) => ({
    createSignedUrl: async (...a) => { args = [b, ...a]; return { data: { signedUrl: 'https://x/y' }, error: null }; },
    upload: async () => ({ error: { message: 'The resource already exists', statusCode: '409' } }),
  }) } };
  const url = await invoiceLink(sb, { storage_path: 'u/d.pdf', kind: 'mess_bill', bill_month: '2031-10-01' });
  assert.equal(url, 'https://x/y');
  assert.deepEqual(args, ['invoices', 'u/d.pdf', 60, { download: 'Mess Bill – October 2031.pdf' }]);
  assert.equal(await stageInvoice(sb, 'u', pdf(), 'abc'), 'u/abc.pdf');
});
