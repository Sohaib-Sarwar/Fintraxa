#!/usr/bin/env node
/**
 * Attach a folder of official NUST invoice PDFs to one account's existing payments, through the `invoices` Edge
 * Function's own code (`handle()`), so every stored field, title, check and error is exactly what an upload gives.
 *
 *   node scripts/invoices/backfill.mjs --user <username> --dir "<folder>"            plan only (writes nothing lasting)
 *   node scripts/invoices/backfill.mjs --user <username> --dir "<folder>" --apply    plan, then save — only if every
 *                                                                                       file matched cleanly
 *
 * Needs VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (in .env.local or the environment; never printed).
 * A file is linked only to the payment whose note carries its invoice / challan number and has no invoice yet;
 * files that are not invoices, duplicates and already-saved invoices are listed and skipped. No new expenses are made.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getDocumentProxy } from 'unpdf';
import { loadEnv, requireEnv } from '../lib/env.mjs';
import { handle, sha256Hex, STAGING, MAX_BYTES } from '../../supabase/functions/invoices/handler.js';

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : null; };
const username = arg('user');
const dir = arg('dir');
const apply = process.argv.includes('--apply');
if (!username || !dir) { console.error('Usage: --user <username> --dir "<folder>" [--apply]'); process.exit(2); }

const env = loadEnv();
requireEnv(env, 'VITE_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY');
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { data: prof, error: pe } = await admin.from('profiles').select('user_id').eq('username', username).maybeSingle();
if (pe || !prof) { console.error(`No account with username "${username}".`); process.exit(1); }
const userId = prof.user_id;

const deps = {
  userId,
  download: async (bucket, path) => {
    const { data, error } = await admin.storage.from(bucket).download(path);
    return error || !data ? null : new Uint8Array(await data.arrayBuffer());
  },
  upload: (bucket, path, bytes) => admin.storage.from(bucket).upload(path, bytes, { contentType: 'application/pdf', upsert: false }),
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

const pad = (s, n) => String(s).padEnd(n);
console.log(`\n${plan.length} to link, ${skipped.length} skipped\n`);
for (const p of plan) console.log(`  ${pad(p.title, 38)} → ${p.txn.date}  Rs ${p.txn.amount}   (${p.name})`);
if (skipped.length) { console.log('\nSkipped:'); for (const [n, why] of skipped) console.log(`  ${pad(n, 48)} ${why}`); }

if (!apply) {
  for (const p of plan) await unstage(p.path);
  console.log('\nPlan only — nothing saved. Add --apply to save.');
  process.exit(0);
}

// 2. Save, one by one, through the function's own save().
let ok = 0;
for (const p of plan) {
  try {
    await handle({ ...deps, body: { action: 'save', storage_path: p.path, transaction_id: p.txn.id } });
    ok += 1;
  } catch (e) {
    await unstage(p.path);
    console.log(`  FAILED ${p.name}: ${e.message}`);
  }
}
console.log(`\nSaved and linked ${ok} of ${plan.length}.`);
