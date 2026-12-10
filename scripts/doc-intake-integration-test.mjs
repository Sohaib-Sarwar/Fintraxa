/**
 * Live check of the deployed `doc-intake` Edge Function (phone smart upload), as the QA account (QA_EMAIL /
 * QA_PASSWORD in .env.local). Made-up documents in each source's layout are rendered to real PDFs; each one is read
 * by the repo's own handler (supabase/functions/doc-intake/handler.js, the oracle) and by the deployed function, and
 * the two answers must be identical. So a deploy that drifted from the repo, or lost a parser, fails here.
 *
 *   node scripts/doc-intake-integration-test.mjs      (npm run test:integration:doc-intake)
 *
 * Nothing is saved: doc-intake only reads. Files it keeps for the next step (invoices, fund statements) are removed.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getDocumentProxy } from 'unpdf';
import { loadEnv, requireEnv } from './lib/env.mjs';
import { handle } from '../supabase/functions/doc-intake/handler.js';
import { atlasStatement, mcbStatement, meezanStatement, nbpStatement, ublStatement } from './mf/fixtures.mjs';

const env = loadEnv();
requireEnv(env, 'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'QA_EMAIL', 'QA_PASSWORD');
const sb = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });

/** A PDF from pages of rows; each row is a list of [text, x] cells on its own baseline (Helvetica 8 pt, landscape A4). */
function pdfOf(input) {
  const pages = Array.isArray(input[0]?.[0]?.[0]) ? input : [input];   // rows, or pages of rows
  const esc = (s) => String(s).replace(/[\()]/g, (c) => `\${c}`);
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids = [];
  for (const rows of pages) {
    const text = rows.flatMap((cells, i) => cells.map(([s, x]) => `BT /F1 8 Tf 1 0 0 1 ${x} ${570 - i * 12} Tm (${esc(s)}) Tj ET`)).join('\n');
    objs.push(`<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objs.length} 0 R >>`);
    kids.push(`${objs.length} 0 R`);
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offsets = objs.map((o, i) => { const at = Buffer.byteLength(out); out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}
/** The fund statement fixtures (scripts/mf/fixtures.mjs: pages of parsed lines) as pages of [text, x] rows. */
const fromFixture = (pages) => pages.map((lines) => lines.map((l) => l.cells.map((c) => [c.text, Math.round(c.x0)])));

const kv = (label, value, x = 240) => (value === undefined ? [[label, 21]] : [[label, 21], [value, x]]);
const akdRow = (sym, ...n) => [[sym, 2], ['Ready', 59], ...n.map((v, i) => [v, 150 + i * 55])];
const MESS = (total) => [
  kv('NUST Hostel Catering'), kv('Challan #', '990918'), kv('1 Bill Challan #', '10099908990918'),
  kv('Due Date', '2031-10-09'), kv('Issuance Date', '2031-09-27'), kv('Hostel', 'Test Hostel'),
  kv('Description', 'Amount (Rs.)'), kv('Mess Bill', '12500.0'), kv('Refundable Security'), kv('Grand Total', total),
  kv('adhostelsmessing@nust.edu.pk'),
];
const ONE_BILL = (no, item, amount, shown) => [
  kv('Invoice #', no), kv('Invoice Date', '14-Oct-2031'), kv('Term', 'Fall 2031'), kv('Description', 'Amount (Rs.)'),
  kv(item, `${amount}.0`), kv('Total Current', shown), kv(`1-Bill Invoice # 10099900${no}`, shown),
  kv('Payable Amount upto 05-Nov-2031'), kv(`Rs. ${shown}/-`), kv('For Queries', 'fee@nust.edu.pk'), kv('NUST Campus Management Solution'),
];

const DOCS = [
  { name: 'NUST mess bill', expect: 'invoice', rows: MESS('12500.0') },
  { name: 'NUST mess bill downloaded again after payment (Grand Total 0.00)', expect: 'invoice', rows: MESS('0.00') },
  { name: 'NUST semester fee invoice', expect: 'invoice', rows: ONE_BILL('0700001', 'Tuition Fee', 200000, '200,000') },
  { name: 'NUST hostel invoice with the hostel name blank ("Hostel FeeFee")', expect: 'invoice', rows: ONE_BILL('0700002', 'Hostel FeeFee', 60000, '60,000') },
  {
    name: 'NUST summer invoice (a tuition fee per course, course names on two lines)', expect: 'invoice',
    rows: [
      kv('Invoice #', '0700003'), kv('Invoice Date', '16-Jul-2031'), kv('Term', 'Summer 2031'), kv('Description', 'Amount (Rs.)'),
      kv('CS-251-Sum-31-MCS/BSE/2030F-A-Design &', '24000.0'), kv('Analysis Of Algorithm Tuition Fee'),
      kv('MATH-361-Sum-31-MCS/BSE/2030F-A-', '24000.0'), kv('Probability & Statistics Tuition Fee'),
      kv('Total Current'), kv('1-Bill Invoice # 100999000700003', '48,000'), kv('Payable Amount upto 24-Jul-2031'), kv('Rs. 48,000/-'),
      kv('For Queries', 'fee@nust.edu.pk'), kv('NUST Campus Management Solution'),
    ],
  },
  {
    name: 'AKD trade confirmation', expect: 'trades',
    rows: [
      [['AKD SECURITIES LIMITED', 312]], [['Date', 9], ['March', 48], ['02, 2026', 80], ['TRADE CONFIRMATION', 327]],
      [['To', 9], ['TEST INVESTOR - COZZ12345', 48]], [['Memo #', 9]], [['260302/COZZ12345', 9]],
      [['Scrip', 4], ['Market', 52], ['House A/c.', 85], ['Quantity', 130], ['Rate', 197], ['Comm. Amount', 222], ['CVT / WHT', 296], ['Secp Laga', 357], ['PSX Laga', 418], ['Sales Tax', 475], ['NCCPL', 538], ['Advance Tax', 570], ['CDC Charges', 626], ['Amount', 725]],
      [['P U R C H A S E', 13]],
      akdRow('OGDC', '10', '200.0000', '3.00', '0.00', '0.00', '0.00', '0.45', '0.00', '0.00', '0.06', '2,003.51'),
      [['Total :', 27], ['10', 155], ['2,003.51', 735]],
      [['Settlement Date :', 3], ['T+1 : 03 Mar 2026 , ODL : 03 Mar 2026', 74]],
    ],
  },
  {
    name: 'CDC dividend report', expect: 'dividends',
    rows: [
      [['Dividend report', 10]],
      [['05/08/2026 01/08/2026 ABCD - ALPHA BETA CHEMICALS LIMITED 11111-222222 7001 NONFILER 20 40.00 12.00 0.00 0.00 28.00', 10]],
      [['Total 40.00 12.00 0.00 0.00 28.00', 10]],
    ],
  },
  ...[['Atlas', atlasStatement], ['NBP', nbpStatement], ['Meezan', meezanStatement], ['MCB', mcbStatement], ['UBL', ublStatement]]
    .map(([amc, make]) => ({ name: `${amc} fund statement`, expect: 'fund', rows: fromFixture(make()) })),
  { name: 'fund manager document without a transaction table', expect: ['fund', 'unknown'], rows: [[['Al Meezan Investment Management Limited', 10]], [['Account statement', 10]]] },
  { name: 'something else (an electricity bill)', expect: 'unknown', rows: [[['Electricity bill', 10]], [['Units consumed 120', 10]]] },
];

const { data: auth, error: authErr } = await sb.auth.signInWithPassword({ email: env.QA_EMAIL, password: env.QA_PASSWORD });
if (authErr) { console.error('QA sign-in failed (run scripts/qa-account.mjs first).'); process.exit(1); }
const uid = auth.user.id;
console.log('doc-intake, live vs the repo, as the QA account');

let pass = 0;
try {
  for (const d of DOCS) {
    const bytes = pdfOf(d.rows);
    const path = `${uid}/${createHash('sha256').update(bytes).digest('hex')}.pdf`;
    const local = await handle({
      body: { storage_path: path }, userId: uid,
      download: async () => bytes.slice(), remove: async () => {},
      openPdf: (b, password) => getDocumentProxy(b.slice(), { password, isEvalSupported: false }),
    });
    const up = await sb.storage.from('mf-statements').upload(path, bytes, { contentType: 'application/pdf', upsert: true });
    if (up.error) throw new Error(`staging upload failed: ${up.error.message}`);
    const { data: live, error } = await sb.functions.invoke('doc-intake', { body: { storage_path: path } });
    await sb.storage.from('mf-statements').remove([path]);
    if (error) throw new Error(`${d.name}: the live function failed (${error.message})`);
    assert.ok([d.expect].flat().includes(local.kind), `${d.name}: the repo reads it as ${local.kind}`);
    assert.deepEqual(live, JSON.parse(JSON.stringify(local)), `${d.name}: live answer differs from the repo`);
    pass += 1;
    const what = local.kind === 'invoice' ? `${local.title}, Rs ${local.invoice.amount}` : local.kind === 'trades' ? `${local.trades} trade(s)` : local.kind === 'dividends' ? `${local.rows.length} dividend row(s)` : local.kind === 'fund' ? `${local.source.name}, ${local.preview.count} transaction(s)` : local.reason ?? local.source?.code ?? '';
    console.log(`  ✓ ${d.name}: ${local.kind} (${what}), live = repo`);
  }
} finally {
  await sb.auth.signOut();
}
console.log(`\n${pass} of ${DOCS.length} documents read identically.`);
if (pass !== DOCS.length) process.exit(1);
