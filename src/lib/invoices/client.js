/**
 * Official invoices, client side (web + phone via @core/invoices/client.js). Takes the Supabase client as an argument
 * so both apps use their own (each with the signed-in user's session).
 *
 *   1. checkInvoiceFile(bytes)          → refuse empty / > 2 MB / not-a-PDF before anything is sent
 *   2. stageInvoice(sb, uid, bytes, sha)→ private staging upload `mf-statements/{uid}/{sha}.pdf` (same as smart upload)
 *   3. readInvoice(sb, path)            → `invoices` function: what it is + what it matches (nothing saved)
 *   4. saveInvoice(sb, {…})             → link to an expense, or record a new one; the server re-reads the PDF
 *   5. invoiceLink(sb, doc)             → 60-second signed link that downloads under the formal file name
 *
 * The browser never writes to the `invoices` bucket or the table (no policy allows it): only the function does.
 */
import { invoiceFileName, KIND_ORDER } from './nust.js';

export const INVOICE_STAGING = 'mf-statements';
export const INVOICE_BUCKET = 'invoices';
export const INVOICE_MAX_BYTES = 2 * 1024 * 1024;
export const DOC_SELECT = 'id, transaction_id, kind, invoice_no, term, bill_month, issued_on, due_on, amount, instalment_no, instalment_count, title, storage_path, bytes, source, created_at';

/** Category names each invoice kind is filed under (same list, same order as SQL `invoice_category_names`). */
export const INVOICE_CATEGORY_NAMES = Object.freeze({
  nust_fee: ['nust', 'semester fee', 'semester fees', 'university fee', 'university fees', 'tuition fee', 'tuition', 'university', 'education'],
  hostel_rent: ['hostel rent', 'hostel'],
  mess_bill: ['mess bill', 'mess bills', 'mess'],
});

/** Which invoice kind an expense category takes (null = none). "Education" also holds other costs, so only exact names. */
export function invoiceKindOfCategory(name) {
  const n = String(name ?? '').trim().toLowerCase();
  if (!n) return null;
  return KIND_ORDER.find((k) => INVOICE_CATEGORY_NAMES[k].includes(n) && n !== 'education') ?? null;
}

export class InvoiceUploadError extends Error {
  constructor(message, code = 'error') { super(message); this.code = code; }
}

/** Cheap checks on the picked file, with a message that says what to do. */
export function checkInvoiceFile(bytes) {
  if (!bytes?.length) throw new InvoiceUploadError('That file is empty.', 'empty');
  if (bytes.length > INVOICE_MAX_BYTES) throw new InvoiceUploadError('Invoice PDFs must be under 2 MB. Download the original from the NUST portal.', 'too_big');
  let pdf = false;
  for (let i = 0; i < Math.min(1024, bytes.length - 3); i++) {
    if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46) { pdf = true; break; }
  }
  if (!pdf) throw new InvoiceUploadError('This is not a PDF. Upload the invoice PDF from the NUST portal.', 'not_pdf');
}

/** SHA-256 hex with Web Crypto (browsers; the phone passes its own hash). */
export async function sha256Hex(bytes) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

const bufferOf = (bytes) => (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer);

export async function stageInvoice(sb, uid, bytes, sha) {
  const path = `${uid}/${sha}.pdf`;
  const { error } = await sb.storage.from(INVOICE_STAGING).upload(path, bufferOf(bytes), { contentType: 'application/pdf', upsert: false });
  // The key is the content hash: the same bytes already staged is fine.
  if (error && !/exists|duplicate|409/i.test(`${error.message} ${error.statusCode ?? ''}`)) {
    throw new InvoiceUploadError('Upload failed. Check your connection and try again.', 'upload');
  }
  return path;
}

/** Remove a staged copy the user backed out of (own-folder delete policy). Never throws. */
export async function discardStaged(sb, path) {
  if (!path) return;
  try { await sb.storage.from(INVOICE_STAGING).remove([path]); } catch { /* nothing to clean */ }
}

async function call(sb, body) {
  const { data, error } = await sb.functions.invoke('invoices', { body });
  if (!error) return data;
  const ctx = error?.context;
  let message = 'The invoice service could not be reached. Please try again.';
  let code = 'error';
  try {
    if (ctx?.status === 404 && !ctx.headers?.get?.('content-type')?.includes('json')) message = 'Invoices are not switched on yet on the server.';
    else { const j = await ctx.json(); message = j?.error ?? message; code = j?.code ?? code; }
  } catch { /* keep the generic message */ }
  throw new InvoiceUploadError(message, code);
}

export const readInvoice = (sb, storagePath) => call(sb, { action: 'read', storage_path: storagePath });
export const saveInvoice = (sb, { storagePath, transactionId = null, paidOn = null }) =>
  call(sb, { action: 'save', storage_path: storagePath, ...(transactionId ? { transaction_id: transactionId } : { paid_on: paidOn }) });
export const deleteInvoice = (sb, documentId) => call(sb, { action: 'delete', document_id: documentId });

/** A 60-second link; `download` makes the browser save it under the formal name instead of opening it. */
export async function invoiceLink(sb, doc, { download = true } = {}) {
  const { data, error } = await sb.storage.from(INVOICE_BUCKET)
    .createSignedUrl(doc.storage_path, 60, download ? { download: invoiceFileName(doc) } : undefined);
  if (error || !data?.signedUrl) throw new InvoiceUploadError('The invoice could not be opened. Please try again.', 'link');
  return data.signedUrl;
}

/**
 * Paid fees, hostel rent and mess bills without their official invoice (for the "Missing" list): expenses whose
 * category is one of the invoice categories and that no stored invoice points at. Newest first.
 */
export function missingInvoices(txns, docs) {
  const linked = new Set((docs ?? []).map((d) => d.transaction_id).filter(Boolean));
  return (txns ?? [])
    .filter((x) => x.type === 'debit' && !linked.has(x.id))
    .map((x) => ({ txn: x, kind: invoiceKindOfCategory(x.categories?.name) }))
    .filter((x) => x.kind)
    .sort((a, b) => String(b.txn.date).localeCompare(String(a.txn.date)));
}
