/**
 * Live check of the web invoice flow, as the QA account (QA_EMAIL / QA_PASSWORD in .env.local), through the very
 * client functions the web app uses (src/lib/invoices/client.js) and the deployed `invoices` Edge Function:
 *
 *   build a synthetic NUST mess bill PDF (made-up numbers) → checkInvoiceFile → stageInvoice → readInvoice →
 *   saveInvoice (records a new expense from it) → the document row is visible to its owner → invoiceLink downloads
 *   the exact bytes under the formal file name → another user's file cannot be linked → deleteInvoice → clean up.
 *
 *   node scripts/invoices/invoices-integration-test.mjs
 *
 * Leaves nothing behind except, on a fresh QA account, the "Mess" category the save may create.
 */
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { loadEnv, requireEnv } from '../lib/env.mjs';
import {
  checkInvoiceFile, deleteInvoice, DOC_SELECT, invoiceLink, readInvoice, saveInvoice, sha256Hex, stageInvoice,
} from '../../src/lib/invoices/client.js';

const env = loadEnv();
requireEnv(env, 'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'QA_EMAIL', 'QA_PASSWORD');
const sb = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });

/** A one-page PDF whose text sits in labelled cells like the portal's mess challan (Helvetica, absolute positions). */
function messBillPdf({ challan, issued, due, amount }) {
  const esc = (s) => String(s).replace(/[\\()]/g, (c) => `\\${c}`);
  const rows = [
    [['NUST Hostel Catering', 40]], [['Queries: adhostelsmessing@nust.edu.pk', 40]],
    [['Challan #', 40], [challan, 220]], [['Issuance Date', 40], [issued, 220]], [['Due Date', 40], [due, 220]],
    [['Hostel', 40], ['Test Hostel', 220]], [['Mess Bill', 40], [`${amount}.0`, 220]], [['Grand Total', 40], [`${amount}.0`, 220]],
  ];
  const text = rows.flatMap((cells, i) => cells.map(([s, x]) => `BT /F1 10 Tf 1 0 0 1 ${x} ${780 - i * 20} Tm (${esc(s)}) Tj ET`)).join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets = objs.map((o, i) => { const at = Buffer.byteLength(out); out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}

let pass = 0;
const step = async (name, fn) => { await fn(); pass += 1; console.log(`  ✓ ${name}`); };

const { data: auth, error: authErr } = await sb.auth.signInWithPassword({ email: env.QA_EMAIL, password: env.QA_PASSWORD });
if (authErr) { console.error('QA sign-in failed (run scripts/qa-account.mjs first).'); process.exit(1); }
const uid = auth.user.id;
console.log('Invoices, live, as the QA account');

const INV = { challan: '990917', issued: '2026-11-02', due: '2026-11-10', amount: 4321 };
const bytes = messBillPdf(INV);
const sha = await sha256Hex(bytes);

// A previous run that stopped half-way: remove its document and expense first.
const leftovers = (await sb.from('transaction_documents').select(DOC_SELECT).eq('user_id', uid).eq('invoice_no', INV.challan)).data ?? [];
for (const d of leftovers) {
  await deleteInvoice(sb, d.id);
  if (d.transaction_id) await sb.from('income_expense_transactions').delete().eq('id', d.transaction_id).eq('user_id', uid);
}

let saved; let doc;
try {
  await step('the picked file passes the client checks', () => checkInvoiceFile(bytes));
  let path;
  await step('staged in the private upload folder', async () => { path = await stageInvoice(sb, uid, bytes, sha); assert.equal(path, `${uid}/${sha}.pdf`); });
  await step('read: recognised as a NUST mess bill, nothing saved yet', async () => {
    const r = await readInvoice(sb, path);
    assert.equal(r.kind, 'invoice', r.message);
    assert.equal(r.title, 'Mess Bill – November 2026');
    assert.equal(r.invoice.amount, String(INV.amount));
    assert.equal(r.duplicate, null);
    const { count } = await sb.from('transaction_documents').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('invoice_no', INV.challan);
    assert.equal(count, 0);
  });
  await step('save: stored and recorded as a new expense on the paid date', async () => {
    saved = await saveInvoice(sb, { storagePath: path, paidOn: '2026-11-08' });
    assert.equal(saved.saved, true);
    assert.ok(saved.transaction_id && saved.created === true);
    const { data: t } = await sb.from('income_expense_transactions').select('date, amount, type, notes').eq('id', saved.transaction_id).single();
    assert.deepEqual([t.date, Number(t.amount), t.type], ['2026-11-08', INV.amount, 'debit']);
    assert.match(t.notes, /Challan 990917/);
  });
  await step('the owner sees the document, linked to that expense', async () => {
    doc = (await sb.from('transaction_documents').select(DOC_SELECT).eq('id', saved.document_id).single()).data;
    assert.equal(doc.transaction_id, saved.transaction_id);
    assert.equal(doc.kind, 'mess_bill');
    assert.match(doc.storage_path, new RegExp(`^${uid}/[0-9a-f-]{36}\\.pdf$`));
  });
  await step('download: the signed link returns the exact PDF under its formal name', async () => {
    const url = await invoiceLink(sb, doc);
    const res = await fetch(url);
    assert.equal(res.status, 200);
    const got = new Uint8Array(await res.arrayBuffer());
    assert.equal(await sha256Hex(got), sha, 'same bytes as uploaded');
    assert.match(decodeURIComponent(res.headers.get('content-disposition') ?? ''), /Mess Bill – November 2026\.pdf/);
  });
  await step("another account's invoice cannot be linked", async () => {
    const { error } = await sb.storage.from('invoices').createSignedUrl('00000000-0000-4000-8000-000000000000/x.pdf', 60);
    assert.ok(error, 'refused');
  });
  await step('saving the same invoice again is refused', async () => {
    const again = await stageInvoice(sb, uid, bytes, sha);
    await assert.rejects(saveInvoice(sb, { storagePath: again, paidOn: '2026-11-08' }), (e) => /already saved/i.test(e.message));
  });
} finally {
  if (saved?.document_id) {
    await step('delete: the invoice and its file are removed', async () => {
      await deleteInvoice(sb, saved.document_id);
      const { count } = await sb.from('transaction_documents').select('id', { count: 'exact', head: true }).eq('id', saved.document_id);
      assert.equal(count, 0);
      if (doc) { const { error } = await sb.storage.from('invoices').download(doc.storage_path); assert.ok(error, 'file gone'); }
    });
    await sb.from('income_expense_transactions').delete().eq('id', saved.transaction_id).eq('user_id', uid);
  }
  await sb.storage.from('mf-statements').remove([`${uid}/${sha}.pdf`]).catch(() => {});
  await sb.auth.signOut();
}
console.log(`\n${pass} checks passed.`);
