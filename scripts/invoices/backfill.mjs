#!/usr/bin/env node
/**
 * Attach a folder of official NUST invoice PDFs to one account's existing payments, through the `invoices` Edge
 * Function's own code (`handle()`), so every stored field, title, check and error is exactly what an upload gives.
 *
 *   node scripts/invoices/backfill.mjs --user <username> --dir "<folder>"            plan only (writes nothing lasting)
 *   node scripts/invoices/backfill.mjs --user <username> --dir "<folder>" --apply    plan, then save
 *   … --photos <file.json>   also invoices that exist only as a photo: [{ file (relative to --dir), kind, invoice_no,
 *                            term | bill_month (YYYY-MM), issued_on, due_on, amount }] — fields read off the photo by a
 *                            person; the photo itself is stored as a one-page PDF (photoPdf.mjs), unchanged.
 *
 * Needs the project URL (SUPABASE_URL or VITE_SUPABASE_URL) and the secret key (SUPABASE_SECRET_KEY, or the legacy
 * SUPABASE_SERVICE_ROLE_KEY) in .env.local or the environment; never printed.
 * A file is linked only to the payment whose note carries its invoice / challan number and has no invoice yet;
 * files that are not invoices, duplicates and already-saved invoices are listed and skipped. No new expenses are made.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getDocumentProxy } from 'unpdf';
import { loadEnv, requireEnv } from '../lib/env.mjs';
import { handle, sha256Hex, STAGING, BUCKET, MAX_BYTES } from '../../supabase/functions/invoices/handler.js';
import { invoiceTitle } from '../../src/lib/invoices/nust.js';
import { photoToPdf } from './photoPdf.mjs';

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : null; };
const username = arg('user');
const dir = arg('dir');
const apply = process.argv.includes('--apply');
const photos = arg('photos');
if (!username || !dir) { console.error('Usage: --user <username> --dir "<folder>" [--apply]'); process.exit(2); }

const env = loadEnv();
env.SUPABASE_URL ??= env.VITE_SUPABASE_URL;
env.SUPABASE_SECRET_KEY ??= env.SUPABASE_SERVICE_ROLE_KEY;
requireEnv(env, 'SUPABASE_URL', 'SUPABASE_SECRET_KEY');
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

const { data: prof, error: pe } = await admin.from('profiles').select('user_id').eq('username', username).maybeSingle();
if (pe || !prof) { console.error(`No account with username "${username}".`); process.exit(1); }
const userId = prof.user_id;

let lastStorageError = null;
const deps = {
  userId,
  download: async (bucket, path) => {
    const { data, error } = await admin.storage.from(bucket).download(path);
    return error || !data ? null : new Uint8Array(await data.arrayBuffer());
  },
  upload: async (bucket, path, bytes) => {
    const r = await admin.storage.from(bucket).upload(path, bytes, { contentType: 'application/pdf', upsert: false });
    lastStorageError = r.error ? r.error.message : null;   // the function's message is generic; the script shows the cause
    return r;
  },
  remove: async (bucket, paths) => { await admin.storage.from(bucket).remove(paths); },
  rpc: (fn, args) => admin.rpc(fn, args),
  getTransaction: async (id) => {
    const { data } = await admin.from('income_expense_transactions').select('id, type, notes').eq('id', id).eq('user_id', userId).maybeSingle();
    return data ?? null;
  },
  openPdf: (bytes) => getDocumentProxy(bytes, { isEvalSupported: false }),
  newId: () => randomUUID(),
  today: () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10),
};

const stage = async (bytes, sha) => {
  const path = `${userId}/${sha}.pdf`;
  const { error } = await admin.storage.from(STAGING).upload(path, bytes, { contentType: 'application/pdf', upsert: true });
  if (error) throw new Error(`staging failed: ${error.message}`);
  return path;
};
const unstage = (path) => admin.storage.from(STAGING).remove([path]).catch(() => {});

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = walk(dir).filter((f) => f.toLowerCase().endsWith('.pdf')).sort();

// 1. Plan: read every file, find the one payment it belongs to.
const plan = [];
const skipped = [];
const shas = new Set();
const claimed = new Set();
for (const f of files) {
  const name = relative(dir, f);
  const bytes = new Uint8Array(readFileSync(f));
  if (bytes.length > MAX_BYTES) { skipped.push([name, 'over 2 MB']); continue; }
  const sha = await sha256Hex(bytes);
  if (shas.has(sha)) { skipped.push([name, 'same file as another one here']); continue; }
  shas.add(sha);
  const path = await stage(bytes, sha);
  const r = await handle({ ...deps, body: { action: 'read', storage_path: path } });
  if (r.kind !== 'invoice') { skipped.push([name, r.message ?? 'not an invoice']); continue; }   // read() already removed it
  if (r.duplicate) { await unstage(path); skipped.push([name, `${r.title}: already saved`]); continue; }
  const named = (r.candidates ?? []).filter((c) => c.reason === 'invoice_no' && !c.has_document && !claimed.has(c.id));
  if (named.length !== 1) {
    await unstage(path);
    skipped.push([name, `${r.title}: ${named.length ? 'more than one payment names this number' : 'no payment names this number'}`]);
    continue;
  }
  claimed.add(named[0].id);
  plan.push({ name, path, title: r.title, txn: named[0], amount: r.invoice.amount });
}

// 1b. Photos: the person-read fields, the photo as a PDF, the same number match and duplicate checks.
const FIELD = { kind: /^(nust_fee|hostel_rent|mess_bill)$/, invoice_no: /^[0-9]{3,12}$/, issued_on: /^\d{4}-\d{2}-\d{2}$/, due_on: /^\d{4}-\d{2}-\d{2}$/, amount: /^\d+(\.\d{1,2})?$/ };
for (const x of photos ? JSON.parse(readFileSync(photos, 'utf8')) : []) {
  const bad = Object.entries(FIELD).find(([k, re]) => !re.test(String(x[k] ?? '')));
  if (bad || (x.kind === 'mess_bill' ? !/^\d{4}-\d{2}$/.test(x.bill_month ?? '') : !/^(Spring|Summer|Fall) \d{4}$/.test(x.term ?? ''))) {
    skipped.push([x.file, `photo entry: bad ${bad ? bad[0] : 'term / bill_month'}`]); continue;
  }
  const bytes = await photoToPdf(readFileSync(join(dir, x.file)));
  if (bytes.length > MAX_BYTES) { skipped.push([x.file, 'over 2 MB as a PDF']); continue; }
  const sha = await sha256Hex(bytes);
  const doc = { kind: x.kind, invoice_no: x.invoice_no, one_bill: null, term: x.term ?? null, bill_month: x.bill_month ?? null,
    issued_on: x.issued_on, due_on: x.due_on, amount: x.amount, instalment_no: null, instalment_count: null };
  const { data: m, error } = await admin.rpc('invoice_match', { p_user: userId, p_kind: doc.kind, p_invoice_no: doc.invoice_no, p_amount: doc.amount,
    p_issued: doc.issued_on, p_due: doc.due_on, p_sha: sha });
  if (error) { skipped.push([x.file, 'checking payments failed']); continue; }
  const title = invoiceTitle(doc);
  if (m?.duplicate) { skipped.push([x.file, `${title}: already saved`]); continue; }
  let named = (m?.candidates ?? []).filter((c) => c.reason === 'invoice_no' && !c.has_document && !claimed.has(c.id));
  // One portal invoice number can cover two payments (Fall 2023: fee and hostel); the exact amount tells them apart.
  if (named.length > 1) named = named.filter((c) => Number(c.amount) === Number(doc.amount));
  if (named.length !== 1) { skipped.push([x.file, `${title}: ${named.length ? 'more than one payment names this number' : 'no payment names this number'}`]); continue; }
  if (Number(named[0].amount) !== Number(doc.amount)) { skipped.push([x.file, `${title}: amount differs from the payment`]); continue; }
  claimed.add(named[0].id);
  plan.push({ name: `${x.file} (photo)`, photo: { doc, bytes, sha }, title, txn: named[0], amount: doc.amount });
}

const pad = (s, n) => String(s).padEnd(n);
console.log(`\n${plan.length} to link, ${skipped.length} skipped\n`);
for (const p of plan) console.log(`  ${pad(p.title, 38)} → ${p.txn.date}  Rs ${p.txn.amount}   (${p.name})`);
if (skipped.length) { console.log('\nSkipped:'); for (const [n, why] of skipped) console.log(`  ${pad(n, 48)} ${why}`); }

if (!apply) {
  for (const p of plan) if (p.path) await unstage(p.path);
  console.log('\nPlan only — nothing saved. Add --apply to save.');
  process.exit(0);
}

// 2. Save, one by one, through the function's own save().
let ok = 0;
for (const p of plan) {
  try {
    if (p.photo) await savePhoto(p);
    else await handle({ ...deps, body: { action: 'save', storage_path: p.path, transaction_id: p.txn.id } });
    ok += 1;
  } catch (e) {
    if (p.path) await unstage(p.path);
    console.log(`  FAILED ${p.name}: ${e.message}${lastStorageError ? ` (${lastStorageError})` : ''}`);
    lastStorageError = null;
  }
}
console.log(`\nSaved and linked ${ok} of ${plan.length}.`);

/** Store a photo invoice's PDF and link it, like the function's save() (file removed again if the link fails). */
async function savePhoto({ photo: { doc, bytes, sha }, txn }) {
  const objectPath = `${userId}/${randomUUID()}.pdf`;
  const up = await admin.storage.from(BUCKET).upload(objectPath, bytes, { contentType: 'application/pdf', upsert: false });
  if (up.error) throw new Error(`storage: ${up.error.message}`);
  const { error } = await admin.rpc('invoice_attach', {
    p_user: userId,
    p_doc: { ...doc, bill_month: doc.bill_month ? `${doc.bill_month}-01` : null, title: invoiceTitle(doc), storage_path: objectPath,
      bytes: bytes.length, sha256: sha, source: 'backfill' },
    p_transaction_id: txn.id, p_paid_on: null, p_note: null,
  });
  if (error) { await admin.storage.from(BUCKET).remove([objectPath]).catch(() => {}); throw new Error(error.message); }
}
