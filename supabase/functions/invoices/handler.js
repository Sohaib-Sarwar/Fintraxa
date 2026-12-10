/**
 * invoices: official NUST invoices (semester fee, hostel rent, mess bill) — read, save + link, delete.
 *
 *   read   { storage_path }                          → what the invoice is + what it matches (nothing written)
 *   save   { storage_path, transaction_id }          → store the PDF and link it to that expense
 *   save   { storage_path, paid_on }                 → store the PDF and create the expense from it
 *   delete { document_id }                           → remove the invoice and its file
 *
 * The PDF is first uploaded by the app to its owner's folder of the private staging bucket (`mf-statements/{uid}/
 * {sha256}.pdf`, same as every smart upload). On save the server downloads it again, checks its SHA-256 against the
 * name, RE-READS it, and takes every stored field (kind, number, term, dates, amount, title, note) from the document
 * itself — nothing the client sends is trusted except which transaction to link or the paid date. The file is then
 * written to the private `invoices` bucket under `{uid}/{random id}.pdf` (no personal data in the name) and recorded
 * by `invoice_attach` in one SQL transaction; if that fails the stored file is removed again. Logs carry stages and
 * kinds only, never figures, names or numbers.
 *
 * Plain JS (no Deno APIs) so scripts/invoices/invoices-fn.test.mjs runs it under Node.
 */
import { InvoiceError, invoiceFileName, invoiceNote, invoiceTitle, parseNustInvoice, resolveInstalment } from './vendor/invoices/nust.js';
import { extractPdfLines } from './vendor/mf/pdfRows.js';

export const STAGING = 'mf-statements';
export const BUCKET = 'invoices';
export const MAX_BYTES = 2 * 1024 * 1024;

export class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

const STAGING_RE = /^([0-9a-f-]{36})\/([0-9a-f]{64})\.pdf$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Stable SQL error codes (invoice_attach / invoice_delete) → what the user reads. */
const MESSAGES = {
  duplicate_invoice: [409, 'This invoice is already saved.'],
  duplicate_file: [409, 'This file is already saved.'],
  transaction_has_invoice: [409, 'That transaction already has an official invoice.'],
  transaction_not_found: [404, 'That transaction was not found. Refresh and try again.'],
  quota: [413, 'Invoice storage is full (100 MB). Remove old invoices to add new ones.'],
  category_conflict: [409, 'An income category already uses this name. Rename it, then try again.'],
  paid_on_required: [400, 'Enter the date you paid this invoice.'],
  not_found: [404, 'That invoice was not found.'],
};
const sqlError = (err) => {
  const code = Object.keys(MESSAGES).find((k) => String(err?.message ?? '').includes(k));
  if (!code) return new HttpError(500, 'internal', 'Saving the invoice failed. Please try again.');
  const [status, message] = MESSAGES[code];
  return new HttpError(status, code, message);
};

export async function sha256Hex(bytes) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const validIso = (s) => ISO_RE.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** What the confirmation screen shows about the invoice itself (no file contents, no personal fields). */
const publicInvoice = (inv) => ({
  kind: inv.kind, invoice_no: inv.invoice_no, term: inv.term, bill_month: inv.bill_month, issued_on: inv.issued_on,
  due_on: inv.due_on, amount: inv.amount, hostel: inv.hostel, items: inv.items, instalment: inv.instalment,
});

/**
 * Download, size-check, hash-check and read the staged PDF. Not an invoice / unreadable → the staged copy is deleted
 * (the app keeps no copy of documents it does not store) and an HttpError or `{ kind: 'unknown' }` result comes back.
 */
async function readStaged(deps, storagePath) {
  const m = STAGING_RE.exec(String(storagePath ?? ''));
  if (!m) throw new HttpError(400, 'bad_path', 'Upload the file again.');
  if (m[1] !== deps.userId) throw new HttpError(403, 'forbidden', 'This file belongs to another account.');
  const bytes = await deps.download(STAGING, storagePath);
  if (!bytes) throw new HttpError(404, 'missing', 'The uploaded file was not found. Upload it again.');
  const drop = () => deps.remove(STAGING, [storagePath]).catch(() => {});
  if (bytes.length > MAX_BYTES) { await drop(); throw new HttpError(413, 'too_big', 'Invoice PDFs must be under 2 MB. Download the original from the NUST portal.'); }
  if ((await sha256Hex(bytes)) !== m[2]) { await drop(); throw new HttpError(400, 'hash_mismatch', 'The upload was damaged on the way. Upload it again.'); }

  let pdf;
  try {
    // pdf.js takes ownership of (detaches) the buffer it is given; it reads a copy so the original can still be saved.
    pdf = await deps.openPdf(bytes.slice());
  } catch (e) {
    await drop();
    if (e?.name === 'PasswordException') return { unknown: { kind: 'unknown', reason: 'password', message: 'NUST invoices are not password-protected. Upload the invoice PDF from the NUST portal.' } };
    throw new HttpError(422, 'damaged', 'This PDF could not be opened. It may be damaged; download it again.');
  }
  try {
    const lines = (await extractPdfLines(pdf)).flat();
    const inv = parseNustInvoice(lines);
    if (!inv) {
      await drop();
      return { unknown: { kind: 'unknown', reason: lines.length ? 'unrecognised' : 'no_text', message: lines.length
        ? 'This is not a NUST semester fee, hostel rent or mess invoice.'
        : 'This PDF has no readable text. Upload the original invoice PDF from the NUST portal, not a photo or scan.' } };
    }
    return { inv, bytes, sha: m[2] };
  } catch (e) {
    await drop();
    if (e instanceof InvoiceError) return { unknown: { kind: 'unknown', reason: e.code, message: e.message } };
    throw e;
  } finally {
    pdf.destroy?.();
  }
}

async function matchOf(deps, inv, sha) {
  const { data, error } = await deps.rpc('invoice_match', {
    p_user: deps.userId, p_kind: inv.kind, p_invoice_no: inv.invoice_no, p_amount: inv.amount,
    p_issued: inv.issued_on, p_due: inv.due_on, p_sha: sha,
  });
  if (error) throw new HttpError(500, 'internal', 'Checking your transactions failed. Please try again.');
  return data ?? { duplicate: null, candidates: [], category: null };
}

const record = (inv, inst) => ({ ...inv, instalment_no: inst.no, instalment_count: inst.count });

async function read(deps, body) {
  const r = await readStaged(deps, body?.storage_path);
  if (r.unknown) return r.unknown;
  const { inv, bytes, sha } = r;
  const match = await matchOf(deps, inv, sha);
  // The title as it would be saved: with the best open candidate's instalment number, if any.
  const best = (match.candidates ?? []).find((c) => !c.has_document) ?? null;
  const named = record(inv, resolveInstalment(inv, best?.notes));
  return {
    kind: 'invoice', invoice: publicInvoice(inv), title: invoiceTitle(named), file_name: invoiceFileName(named),
    note: invoiceNote(named), bytes: bytes.length, storage_path: body.storage_path,
    duplicate: match.duplicate ?? null, candidates: match.candidates ?? [], category: match.category ?? null,
    suggested_transaction_id: match.duplicate ? null : best?.id ?? null,
  };
}

async function save(deps, body) {
  const txnId = body?.transaction_id ? String(body.transaction_id) : null;
  const paidOn = body?.paid_on ? String(body.paid_on) : null;
  if (txnId && !UUID_RE.test(txnId)) throw new HttpError(400, 'bad_request', 'Choose the transaction again.');
  if (!txnId && !paidOn) throw new HttpError(400, 'paid_on_required', MESSAGES.paid_on_required[1]);
  if (!txnId && !validIso(paidOn)) throw new HttpError(400, 'bad_date', 'Enter a valid paid date.');

  const r = await readStaged(deps, body?.storage_path);
  if (r.unknown) throw new HttpError(422, r.unknown.reason, r.unknown.message);
  const { inv, bytes, sha } = r;

  let notes = null;
  if (txnId) {
    const t = await deps.getTransaction(txnId);
    if (!t || t.type !== 'debit') throw new HttpError(404, 'transaction_not_found', MESSAGES.transaction_not_found[1]);
    notes = t.notes;
  } else {
    const earliest = addDays(inv.issued_on, -60);
    const latest = addDays(deps.today(), 1);
    if (paidOn < earliest || paidOn > latest) {
      throw new HttpError(400, 'bad_date', `The paid date must be between ${earliest} and today.`);
    }
  }

  const doc = record(inv, resolveInstalment(inv, notes));
  const objectPath = `${deps.userId}/${deps.newId()}.pdf`;
  const up = await deps.upload(BUCKET, objectPath, bytes);
  if (up?.error) throw new HttpError(500, 'storage', 'Saving the invoice file failed. Please try again.');

  const { data, error } = await deps.rpc('invoice_attach', {
    p_user: deps.userId,
    p_doc: {
      kind: doc.kind, invoice_no: doc.invoice_no, one_bill: doc.one_bill, term: doc.term,
      bill_month: doc.bill_month ? `${doc.bill_month}-01` : null, issued_on: doc.issued_on, due_on: doc.due_on,
      amount: doc.amount, instalment_no: doc.instalment_no, instalment_count: doc.instalment_count,
      title: invoiceTitle(doc), storage_path: objectPath, bytes: bytes.length, sha256: sha, source: 'upload',
    },
    p_transaction_id: txnId,
    p_paid_on: txnId ? null : paidOn,
    p_note: txnId ? null : invoiceNote(doc),
  });
  if (error) {
    await deps.remove(BUCKET, [objectPath]).catch(() => {});
    throw sqlError(error);
  }
  await deps.remove(STAGING, [body.storage_path]).catch(() => {});
  return { saved: true, ...data, title: invoiceTitle(doc), file_name: invoiceFileName(doc) };
}

async function remove(deps, body) {
  const id = String(body?.document_id ?? '');
  if (!UUID_RE.test(id)) throw new HttpError(400, 'bad_request', 'Choose the invoice again.');
  const { data: path, error } = await deps.rpc('invoice_delete', { p_user: deps.userId, p_id: id });
  if (error) throw sqlError(error);
  await deps.remove(BUCKET, [path]).catch(() => deps.log({ fn: 'invoices', stage: 'delete_file_failed' }));
  return { deleted: true };
}

/**
 * @param {{ body: any, userId: string, download: (bucket: string, path: string) => Promise<Uint8Array|null>,
 *   upload: (bucket: string, path: string, bytes: Uint8Array) => Promise<{ error?: unknown }|void>,
 *   remove: (bucket: string, paths: string[]) => Promise<void>, rpc: (fn: string, args: object) => Promise<{ data: any, error: any }>,
 *   getTransaction: (id: string) => Promise<{ id: string, type: string, notes: string|null }|null>,
 *   openPdf: (bytes: Uint8Array) => Promise<any>, newId: () => string, today: () => string, log?: (o: object) => void }} deps
 */
export async function handle(deps) {
  const log = deps.log ?? (() => {});
  const ctx = { ...deps, log };
  const action = String(deps.body?.action ?? 'read');
  const t0 = Date.now();
  let out;
  if (action === 'read') out = await read(ctx, deps.body);
  else if (action === 'save') out = await save(ctx, deps.body);
  else if (action === 'delete') out = await remove(ctx, deps.body);
  else throw new HttpError(400, 'bad_action', 'Unknown request.');
  log({ fn: 'invoices', action, kind: out?.invoice?.kind ?? out?.kind ?? null, created: out?.created ?? null, ms: Date.now() - t0 });
  return out;
}
