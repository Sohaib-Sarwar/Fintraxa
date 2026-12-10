/**
 * NUST official invoices: semester fee and hostel rent (1-Bill invoices from the student portal) and hostel mess
 * bills (mess challans). Plain JS shared by the web app, the phone (@core/invoices/nust.js) and the `invoices`
 * / `doc-intake` Edge Functions (vendor copy written by scripts/sync-doc-intake.mjs).
 *
 * DETERMINISTIC: the portal prints the same labelled fields on every invoice (three copies side by side, so the
 * first value after each label is the student copy). No LLM, no guessing: a field that is not printed stays null
 * and a document missing a required field is rejected with a clear reason.
 *
 * Input: positioned lines from pdfRows.js (`[{ cells: [{ text, x0, x1 }], text }]`, pages flattened).
 *
 * Layouts seen (2023 → 2026):
 *   fee / hostel, 2023–early 2025: "Invoice # 700101", "Invoice Date 08-Aug-2024", "Due Date 05-Sep-2024",
 *       "Term Fall 2024", items, "Payable within Due Date 180000.0" (or "47,500"), "Remaining Installment (…) 132,500"
 *   fee / hostel, Aug 2025 →: same labels plus "Total Current", "1-Bill Invoice # 100999000700102 56,000",
 *       "Payable Amount upto 07-Sep-2025", "Rs. 56,000/-"
 *   mess: "Challan # 300101", optional "1 Bill Challan # …", "Due Date 2023-10-10", "Issuance Date 2023-10-02",
 *       "Mess Bill 11500.0", "Refundable Security …", "Grand Total 11500.0". The bill month is not printed: it is the
 *       due date's month (every bill is due on the 8th–16th of the month it is for).
 */

export const INVOICE_KINDS = Object.freeze({ nust_fee: 'NUST Fee', hostel_rent: 'Hostel Rent', mess_bill: 'Mess Bill' });
export const KIND_ORDER = Object.freeze(['nust_fee', 'hostel_rent', 'mess_bill']);

export class InvoiceError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));

const pad = (n) => String(n).padStart(2, '0');
const validYmd = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

/** "07-Oct-2025" or "2025-10-07" → "2025-10-07"; anything else → null. Two-digit years are refused on purpose. */
export function isoDate(s) {
  const t = String(s ?? '').trim();
  let m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(t);
  if (m) {
    const mo = MONTHS[m[2].toLowerCase()];
    const [y, d] = [Number(m[3]), Number(m[1])];
    return mo && validYmd(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (m && validYmd(Number(m[1]), Number(m[2]), Number(m[3]))) return t;
  return null;
}

/** "56,000", "180000.0", "Rs. 56,000/-" → "56000" / "180000" / "47500.5" (exact decimal string, no float maths). */
export function money(s) {
  const m = /^(?:Rs\.?\s*)?([\d,]+(?:\.\d+)?)(?:\s*\/-)?$/i.exec(String(s ?? '').trim());
  if (!m) return null;
  const raw = m[1].replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(raw)) return null;
  const [whole, frac = ''] = raw.split('.');
  const f = frac.replace(/0+$/, '');
  return `${String(Number(whole))}${f ? `.${f}` : ''}`;
}

const cellsOf = (lines) => lines.map((l) => (l.cells ?? []).map((c) => String(c.text ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean));

/**
 * First value printed for a label: the next cell on the same line, or the rest of the same cell ("1-Bill Invoice #
 * 100999000700102"). `valueRe` must match the value; the first copy (leftmost, top-most) wins.
 */
function valueOf(rows, labelRe, valueRe) {
  for (const cells of rows) {
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const whole = labelRe.exec(c);
      if (!whole) continue;
      const rest = c.slice(whole.index + whole[0].length).trim();
      if (rest && valueRe.test(rest)) return rest;
      if (!rest && i + 1 < cells.length && valueRe.test(cells[i + 1])) return cells[i + 1];
    }
  }
  return null;
}

const INV_NO = /^\d{3,12}$/;
const ONE_BILL = /^\d{10,20}$/;
const AMOUNT = /^(?:Rs\.?\s*)?[\d,]+(?:\.\d+)?(?:\s*\/-)?$/i;
const DMY = /^\d{1,2}-[A-Za-z]{3}-\d{4}$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const TERM = /^(Spring|Summer|Fall) \d{4}$/;

/** Is this a NUST portal document at all? (Cheap check before any parsing; used by doc-intake's classifier.) */
export function looksLikeNust(lines) {
  const text = cellsOf(lines).flat().join(' ');
  // Contact lines: fee@ / adhostelsmessing@nust.edu.pk; the 2024 mess challans gave the mess office's Gmail instead.
  if (!/nust\.edu\.pk|NUST Campus Management|nusthostelmessbills@gmail\.com|NUST Hostel Catering/i.test(text)) return false;
  return (/\bInvoice #/.test(text) && /\bTerm\b|Tuition Fee|Hostel Fee/.test(text)) || (/\bChallan #/.test(text) && /\bMess Bill\b/.test(text));
}

/** Line items under "Description | Amount (Rs.)" until the totals: [{ label, amount }]. */
function feeItems(rows) {
  const out = [];
  let on = false;
  let wrapped = null;   // index of the item on the row just above, if any
  for (const cells of rows) {
    if (/^Description$/i.test(cells[0] ?? '')) { on = true; continue; }
    if (!on) continue;
    const label = cells[0] ?? '';
    if (/^(Payable|Remaining Installment|Total Current|1-Bill|Between|From |In Words|Rs\.)/i.test(label)) {
      // Totals start: items are over unless this is the "Remaining Installment" line between items (new layout).
      if (/^Remaining Installment/i.test(label)) continue;
      break;
    }
    if (cells.length >= 2 && !AMOUNT.test(label) && AMOUNT.test(cells[1])) {
      const amount = money(cells[1]);
      if (amount != null && !out.some((x) => x.label === label)) { out.push({ label, amount }); wrapped = out.length - 1; continue; }
    }
    // Summer invoices bill each course on its own line, and a long course name wraps: "CS-251-…-Design &" (amount)
    // then "Analysis Of Algorithm Tuition Fee". The second line completes the item just above it.
    if (wrapped !== null && label && !AMOUNT.test(label) && !AMOUNT.test(cells[1] ?? '') && /\bFee$/i.test(label)) {
      out[wrapped].label = `${out[wrapped].label} ${label}`;
    }
    wrapped = null;
  }
  return out;
}

const sum = (xs) => xs.reduce((s, x) => s + Number(x.amount), 0);
/** "Tuition Fee", or a course's tuition on a summer invoice ("MATH-361-…-Probability & Statistics Tuition Fee"). */
const isTuition = (i) => /^Tuition Fee$/i.test(i.label) || /^[A-Z]{2,6}-\d{3}\b.*\sTuition Fee$/i.test(i.label);
const near = (a, b, tol) => Math.abs(a - b) <= tol;

/**
 * Instalment plan of a fee invoice, or null when it is the whole fee. NUST splits tuition into n equal parts (the
 * remainder rounding into the first) and adds the other charges (ECA, library, IT, health) to the first part.
 * → { count, first } where count may be null if no plan of 2–6 parts fits within 3 %.
 */
export function instalmentOf(items, amount, remaining) {
  const total = sum(items);
  const amt = Number(amount);
  const rem = remaining == null ? 0 : Number(remaining);
  if (!(rem > 2) && near(amt, total, 2)) return null;           // paid in full (or the full fee is due)
  const tuition = sum(items.filter(isTuition));
  const misc = total - tuition;
  if (!(tuition > 0)) return { count: null, first: null };
  let best = null;
  for (let n = 2; n <= 6; n++) {
    for (const first of [true, false]) {
      const expected = (first ? misc : 0) + tuition / n;
      const err = Math.abs(amt - expected) / expected;
      if (!best || err < best.err) best = { count: n, first, err };
    }
  }
  return best && best.err <= 0.03 ? { count: best.count, first: best.first } : { count: null, first: null };
}

/**
 * Parse a NUST invoice. Returns null if the document is not a NUST invoice; throws InvoiceError if it is one but a
 * required field could not be read (so the user is told why instead of getting a wrong record).
 * @returns {null | { issuer:'nust', kind:'nust_fee'|'hostel_rent'|'mess_bill', invoice_no:string, one_bill:string|null,
 *   term:string|null, bill_month:string|null, issued_on:string, due_on:string, amount:string, remaining:string|null,
 *   items:{label:string,amount:string}[], hostel:string|null, instalment:{count:number|null, first:boolean|null}|null }}
 */
export function parseNustInvoice(lines) {
  if (!Array.isArray(lines) || !lines.length || !looksLikeNust(lines)) return null;
  const rows = cellsOf(lines);
  const text = rows.flat().join(' ');
  const isMess = /\bChallan #/.test(text) && /\bMess Bill\b/.test(text);

  if (isMess) {
    const invoice_no = valueOf(rows, /^Challan #/, INV_NO);
    const one_bill = valueOf(rows, /^1[- ]Bill Challan #/i, ONE_BILL);
    const due_on = isoDate(valueOf(rows, /^Due Date/, YMD));
    const issued_on = isoDate(valueOf(rows, /^Issuance Date/, YMD));
    const mess = money(valueOf(rows, /^Mess Bill$/, AMOUNT));
    const security = money(valueOf(rows, /^Refundable Security$/, AMOUNT));
    const printedTotal = money(valueOf(rows, /^Grand Total$/, AMOUNT));
    const hostel = valueOf(rows, /^Hostel$/, /^[A-Za-z][A-Za-z .'-]{2,40}$/);
    const missing = [!invoice_no && 'challan number', !due_on && 'due date', !issued_on && 'issue date', !printedTotal && 'total'].filter(Boolean);
    if (missing.length) throw new InvoiceError('nust_layout', `This looks like a NUST mess bill, but its ${missing.join(', ')} could not be read.`);
    const items = [mess && { label: 'Mess Bill', amount: mess }, security && Number(security) > 0 && { label: 'Refundable Security', amount: security }].filter(Boolean);
    // A challan downloaded again after it was paid is reprinted with "Grand Total 0.00" (and no fines): nothing is
    // left to pay. The bill itself is still its items, so that is the amount it records.
    const reprint = Number(printedTotal) === 0 && Number(sum(items)) > 0;
    const amount = reprint ? money(String(sum(items))) : printedTotal;
    if (!(Number(amount) > 0)) throw new InvoiceError('nust_amount', 'This mess bill has no amount to pay.');
    if (items.length && !near(sum(items), Number(amount), 1)) {
      throw new InvoiceError('nust_total', 'This mess bill’s items do not add up to its Grand Total, so it was not read.');
    }
    return {
      issuer: 'nust', kind: 'mess_bill', invoice_no, one_bill, term: null, bill_month: due_on.slice(0, 7),
      issued_on, due_on, amount, remaining: null, items, hostel, instalment: null,
    };
  }

  const invoice_no = valueOf(rows, /^Invoice #/, INV_NO);
  const one_bill = valueOf(rows, /^1-Bill Invoice #/i, ONE_BILL);
  const issued_on = isoDate(valueOf(rows, /^Invoice Date/, DMY));
  const due_on = isoDate(valueOf(rows, /^Payable Amount upto/i, DMY) ?? valueOf(rows, /^Due Date/, DMY))
    ?? isoDate((/Payable Amount upto (\d{1,2}-[A-Za-z]{3}-\d{4})/i.exec(text) ?? [])[1]);
  const term = valueOf(rows, /^Term$/, TERM);
  const items = feeItems(rows);
  const remaining = money(valueOf(rows, /^Remaining Installment\b.*$/i, AMOUNT));
  const amount = money(
    valueOf(rows, /^Rs\.?$/i, AMOUNT)
    ?? (rows.flat().find((c) => /^Rs\.\s*[\d,]+\s*\/-$/i.test(c)) ?? null)
    ?? valueOf(rows, /^Payable within Due Date/i, AMOUNT)
    ?? valueOf(rows, /^1-Bill Invoice #\s*\d{10,20}$/i, AMOUNT)
    ?? valueOf(rows, /^Total Current/i, AMOUNT),
  );

  // Usually "<Name> Hostel Fee"; some invoices print the name blank and come out as "Hostel FeeFee".
  const hostelItem = items.find((i) => /Hostel Fee(?:Fee)?$/i.test(i.label));
  const kind = hostelItem ? 'hostel_rent' : items.some(isTuition) ? 'nust_fee' : null;
  if (!kind) throw new InvoiceError('nust_kind', 'This NUST invoice is not a semester fee or hostel rent invoice.');
  const what = kind === 'nust_fee' ? 'NUST fee invoice' : 'NUST hostel invoice';
  const missing = [!invoice_no && 'invoice number', !issued_on && 'invoice date', !due_on && 'due date', !term && 'term', !amount && 'amount'].filter(Boolean);
  if (missing.length) throw new InvoiceError('nust_layout', `This looks like a ${what}, but its ${missing.join(', ')} could not be read.`);
  if (!(Number(amount) > 0)) throw new InvoiceError('nust_amount', `This ${what} has nothing to pay.`);
  if (Number(amount) > sum(items) + 1) throw new InvoiceError('nust_total', `This ${what} asks for more than its items add up to, so it was not read.`);

  return {
    issuer: 'nust', kind, invoice_no, one_bill, term, bill_month: null, issued_on, due_on, amount, remaining, items,
    hostel: hostelItem && !/^Hostel Fee(?:Fee)?$/i.test(hostelItem.label) ? hostelItem.label.replace(/\s+Fee$/i, '') : null,
    instalment: kind === 'nust_fee' ? instalmentOf(items, amount, remaining) : null,
  };
}

/** "Instalment 2 of 4" in a transaction's note → { no: 2, count: 4 }. */
export function instalmentFromNote(notes) {
  const m = /\bInstalment (\d) of (\d)\b/i.exec(String(notes ?? ''));
  if (!m) return null;
  const [no, count] = [Number(m[1]), Number(m[2])];
  return no >= 1 && count >= 2 && no <= count ? { no, count } : null;
}

/**
 * The instalment number/count to record for an invoice: the linked transaction's note wins (the owner's own record),
 * else the invoice itself (only the first part is identifiable on its own: it carries the other charges).
 */
export function resolveInstalment(inv, notes) {
  if (inv?.kind !== 'nust_fee' || !inv.instalment) return { no: null, count: null };
  const fromNote = instalmentFromNote(notes);
  if (fromNote && (!inv.instalment.count || inv.instalment.count === fromNote.count)) return fromNote;
  return { no: inv.instalment.first ? 1 : null, count: inv.instalment.count ?? null };
}

const monthLabel = (ym) => {
  const m = /^(\d{4})-(\d{2})/.exec(String(ym ?? ''));
  return m ? `${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}` : '';
};
const shortDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  return m ? `${Number(m[3])} ${MONTH_SHORT[Number(m[2]) - 1]} ${m[1]}` : '';
};

/**
 * Brief formal name (owner, 2026-12-10): "NUST Fee – Spring 2025 (1 of 4)", "Hostel Rent – Spring 2026",
 * "Mess Bill – October 2023". An instalment whose number is not known says when it was due instead.
 */
export function invoiceTitle(doc) {
  if (!doc) return 'Invoice';
  if (doc.kind === 'mess_bill') return `Mess Bill – ${monthLabel(doc.bill_month)}`;
  if (doc.kind === 'hostel_rent') return `Hostel Rent – ${doc.term}`;
  const count = doc.instalment_count ?? null;
  const no = doc.instalment_no ?? null;
  const part = count ? (no ? ` (${no} of ${count})` : ` (instalment due ${shortDate(doc.due_on)})`) : '';
  return `NUST Fee – ${doc.term}${part}`;
}

/** File name for downloads: the title, made safe for every OS (no / \ : * ? " < > |), ".pdf". */
export function invoiceFileName(doc) {
  const base = invoiceTitle(doc).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 100);
  return `${base || 'Invoice'}.pdf`;
}

/** The formal note for a transaction created from an invoice (same wording as the owner's reconciled records). */
export function invoiceNote(doc) {
  const no = String(doc.invoice_no);
  if (doc.kind === 'mess_bill') return `Mess bill, ${monthLabel(doc.bill_month)}${doc.hostel ? ` · ${doc.hostel}` : ''} · Challan ${no}`;
  if (doc.kind === 'hostel_rent') return `${doc.term} hostel rent · Invoice ${no}`;
  const count = doc.instalment_count ?? null;
  const part = count ? (doc.instalment_no ? ` · Instalment ${doc.instalment_no} of ${count}` : ` · Instalment due ${shortDate(doc.due_on)}`) : '';
  return `Semester fee (${doc.term})${part} · Invoice ${no}`;
}

/** Same invoice number, ignoring the leading zeros the portal sometimes prints ("0700101" = "700101"). */
export const invoiceKey = (no) => String(no ?? '').replace(/^0+(?=\d)/, '');

/** Human size: 84 KB, 1.2 MB. */
export function fileSize(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

const searchText = (d) => {
  const parts = [
    invoiceTitle(d), INVOICE_KINDS[d.kind], d.term, monthLabel(d.bill_month), d.invoice_no, invoiceKey(d.invoice_no),
    d.amount != null ? String(d.amount).replace(/\.0+$/, '') : '', d.amount != null ? Number(d.amount).toLocaleString('en-US') : '',
    d.issued_on, d.due_on, d.kind === 'nust_fee' ? 'semester tuition university' : d.kind === 'hostel_rent' ? 'hostel rent room' : 'mess food',
  ];
  return parts.filter(Boolean).join(' ').toLowerCase();
};

/**
 * Search the user's invoices: every word must appear (title, type, term, month, invoice number with or without
 * leading zeros, amount with or without commas, dates). `kind` = 'all' or one of INVOICE_KINDS. Newest first.
 */
export function searchInvoices(docs, query = '', kind = 'all') {
  const words = String(query).toLowerCase().replace(/,/g, '').split(/\s+/).filter(Boolean);
  return (docs ?? [])
    .filter((d) => kind === 'all' || d.kind === kind)
    .filter((d) => {
      if (!words.length) return true;
      const hay = searchText(d).replace(/,/g, '');
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => String(b.due_on ?? b.issued_on ?? '').localeCompare(String(a.due_on ?? a.issued_on ?? '')) || String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
}
