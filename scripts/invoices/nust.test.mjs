/**
 * NUST invoice reader (src/lib/invoices/nust.js) with MADE-UP invoices in each real layout (names, numbers and
 * amounts invented; the owner's real invoices are checked locally by tests/private/nust-invoices.test.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  InvoiceError, fileSize, instalmentFromNote, instalmentOf, invoiceFileName, invoiceKey, invoiceNote, invoiceTitle,
  isoDate, looksLikeNust, money, parseNustInvoice, resolveInstalment, searchInvoices,
} from '../../src/lib/invoices/nust.js';

/** One line of three copies: each cell repeated for the College/Bank copy, as the portal prints them. */
const L = (...cells) => {
  const all = [...cells, ...cells].map((text, i) => ({ text, x0: i * 40, x1: i * 40 + 30 }));
  return { cells: all, text: all.map((c) => c.text).join(' ') };
};
const T = (text) => ({ cells: [{ text, x0: 500, x1: 700 }], text });

const OLD_FEE = [
  L('Student Copy'),
  L('Invoice #', '412345'), L('1-Bill Invoice #', '10066603412345'), L('Invoice Date', '05-Aug-2030'), L('Due Date', '02-Sep-2030'),
  L('Student Name', 'Test Student'), L('Term', 'Fall 2030'),
  L('Description', 'Amount (Rs.)'),
  L('ECA Charges', '900.0'), L('Library Fee', '900.0'), L('Health Facilities charges', '900.0'), L('Tuition Fee', '180000.0'),
  L('Fine For Late Payment of Tuition Fee', '0.0'),
  L('Payable within Due Date', '182700.0'),
  L('Between 03-Sep-30 to 17-Sep-30', '186354.0'),
  L('For Queries', 'fee@nust.edu.pk'),
];
const OLD_INSTALMENT = [
  L('Invoice #', '0500001'), L('Invoice Date', '02-Jan-2031'), L('Due Date', '22-Jan-2031'), L('Term', 'Spring 2031'),
  L('Description', 'Amount (Rs.)'),
  L('Tuition Fee', '180000.0'), L('ECA Charges', '900.0'), L('Library Fee', '900.0'), L('Health Facilities charges', '900.0'),
  L('Payable within Due Date', '47,700'), L('Remaining Installment (2031-04-02)', '135,000'),
  T('NUST Campus Management Solution'),
];
const NEW_FEE = (no, due, amount, remaining) => [
  L('Invoice #', no), L('Invoice Date', '10-Aug-2031'), L('Due Date', due), L('Term', 'Fall 2031'),
  L('Description', 'Amount (Rs.)'),
  L('Tuition Fee', '200000.0'), L('ECA Charges', '900.0'), L('Library Fee', '900.0'), L('IT', '2300.0'), L('Health Facilities charges', '900.0'),
  L('Remaining Installment (2031-11-10)', remaining),
  L('Total Current'), L(`1-Bill Invoice # 10066603${no}`, amount),
  L(`Payable Amount upto ${due}`), L(`Rs. ${amount}/-`),
  L('For Queries', 'fee@nust.edu.pk'),
];
const NEW_HOSTEL = [
  L('Invoice #', '0600001'), L('Invoice Date', '14-Oct-2031'), L('Due Date', '05-Nov-2031'), L('Term', 'Fall 2031'),
  L('Description', 'Amount (Rs.)'), L('Liaquat Hostel Fee', '60000.0'),
  L('Total Current'), L('1-Bill Invoice # 100999000600001', '60,000'), L('Payable Amount upto 05-Nov-2031'), L('Rs. 60,000/-'),
  L('For Queries', 'fee@nust.edu.pk'),
];
const MESS = (contact = 'adhostelsmessing@nust.edu.pk', extra = []) => [
  L('Challan #', '223344'), L('1 Bill Challan #', '10066608223344'),
  L('Due Date', '2031-10-09'), L('Issuance Date', '2031-09-27'),
  L('Student Name', 'Test Student'), L('Hostel', 'Liaquat Hostel'), L('Room#', '101'),
  L('Description', 'Amount (Rs.)'), L('Mess Bill', '12500.0'), ...extra, L('Refundable Security'), L('Grand Total', '12500.0'),
  L('5% fine on late deposit upto', '13125'),
  T(contact),
];

test('dates and money are read exactly; two-digit years and impossible dates are refused', () => {
  assert.equal(isoDate('07-Oct-2025'), '2025-10-07');
  assert.equal(isoDate('2025-10-07'), '2025-10-07');
  assert.equal(isoDate('07-Oct-25'), null);
  assert.equal(isoDate('31-Feb-2025'), null);
  assert.equal(isoDate('2025-02-30'), null);
  assert.equal(money('56,000'), '56000');
  assert.equal(money('180000.0'), '180000');
  assert.equal(money('46448.50'), '46448.5');
  assert.equal(money('Rs. 56,000/-'), '56000');
  assert.equal(money('abc'), null);
  assert.equal(money('12-3'), null);
});

test('old-layout semester fee: every field, paid in full', () => {
  const r = parseNustInvoice(OLD_FEE);
  assert.equal(r.kind, 'nust_fee');
  assert.deepEqual([r.invoice_no, r.one_bill, r.term, r.issued_on, r.due_on, r.amount], ['412345', '10066603412345', 'Fall 2030', '2030-08-05', '2030-09-02', '182700']);
  assert.equal(r.instalment, null);
  assert.equal(invoiceTitle(r), 'NUST Fee – Fall 2030');
  assert.equal(invoiceNote(r), 'Semester fee (Fall 2030) · Invoice 412345');
});

test('old-layout first instalment: plan worked out from the amounts', () => {
  const r = parseNustInvoice(OLD_INSTALMENT);
  assert.deepEqual(r.instalment, { count: 4, first: true });
  assert.equal(r.remaining, '135000');
  const inst = resolveInstalment(r, null);
  assert.deepEqual(inst, { no: 1, count: 4 });
  assert.equal(invoiceTitle({ ...r, instalment_no: inst.no, instalment_count: inst.count }), 'NUST Fee – Spring 2031 (1 of 4)');
});

test('new-layout instalments: first carries the other charges; a later one takes its number from the linked transaction', () => {
  const first = parseNustInvoice(NEW_FEE('0700001', '07-Sep-2031', '55,000', '150,000'));
  assert.equal(first.amount, '55000');
  assert.equal(first.due_on, '2031-09-07');
  assert.deepEqual(first.instalment, { count: 4, first: true });
  const later = parseNustInvoice(NEW_FEE('0700002', '07-Oct-2031', '50,000', '100,000'));
  assert.deepEqual(later.instalment, { count: 4, first: false });
  assert.deepEqual(resolveInstalment(later, null), { no: null, count: 4 });
  assert.equal(invoiceTitle({ ...later, instalment_count: 4 }), 'NUST Fee – Fall 2031 (instalment due 7 Oct 2031)');
  const linked = resolveInstalment(later, 'Semester 5 (Fall 2031) fee · Instalment 2 of 4 · Invoice 0700002');
  assert.deepEqual(linked, { no: 2, count: 4 });
  assert.equal(invoiceTitle({ ...later, instalment_no: 2, instalment_count: 4 }), 'NUST Fee – Fall 2031 (2 of 4)');
  assert.equal(invoiceNote({ ...later, instalment_no: 2, instalment_count: 4 }), 'Semester fee (Fall 2031) · Instalment 2 of 4 · Invoice 0700002');
  // A note that disagrees with the invoice's own plan (3 parts vs 4) is ignored.
  assert.deepEqual(resolveInstalment(later, 'Instalment 2 of 3'), { no: null, count: 4 });
});

test('three unequal instalments (remainder rounded into the first) are still recognised', () => {
  // tuition 198,000 in 3 parts of 66,000; the first also carries 5,000 of other charges.
  const items = [{ label: 'Tuition Fee', amount: '198000' }, { label: 'ECA Charges', amount: '900' }, { label: 'IT Services', amount: '2300' }, { label: 'Library Fee', amount: '900' }, { label: 'Health Facilities charges', amount: '900' }];
  assert.deepEqual(instalmentOf(items, '71000', '132000'), { count: 3, first: true });
  assert.deepEqual(instalmentOf(items, '66000', '66000'), { count: 3, first: false });
  assert.equal(instalmentOf(items, '203000', '0'), null);
  assert.deepEqual(instalmentOf(items, '12345', '5000'), { count: null, first: null }, 'no plan fits: count unknown, never invented');
});

test('summer invoice: one tuition fee per course, course names wrapped over two lines, is a semester fee', () => {
  const summer = [
    L('Invoice #', '0700003'), L('Invoice Date', '16-Jul-2031'), L('Term', 'Summer 2031'), L('Description', 'Amount (Rs.)'),
    L('CS-251-Sum-31-MCS/BSE/2030F-A-Design &', '24000.0'), L('Analysis Of Algorithm Tuition Fee'),
    L('MATH-361-Sum-31-MCS/BSE/2030F-A-', '24000.0'), L('Probability & Statistics Tuition Fee'),
    L('Total Current'), L('1-Bill Invoice # 100999000700003', '48,000'), L('Payable Amount upto 24-Jul-2031'), L('Rs. 48,000/-'),
    L('For Queries', 'fee@nust.edu.pk'),
  ];
  const inv = parseNustInvoice(summer);
  assert.deepEqual([inv.kind, inv.term, inv.amount, inv.instalment, inv.items.length], ['nust_fee', 'Summer 2031', '48000', null, 2]);
  assert.equal(inv.items[0].label, 'CS-251-Sum-31-MCS/BSE/2030F-A-Design & Analysis Of Algorithm Tuition Fee');
  assert.equal(invoiceTitle(inv), 'NUST Fee – Summer 2031');
});

test('hostel rent invoice with the hostel name left blank ("Hostel FeeFee") is still hostel rent, without a name', () => {
  const blank = NEW_HOSTEL.map((l) => (l.cells[0].text === 'Liaquat Hostel Fee' ? L('Hostel FeeFee', '60000.0') : l));
  const inv = parseNustInvoice(blank);
  assert.deepEqual([inv.kind, inv.hostel, inv.amount, inv.term], ['hostel_rent', null, '60000', 'Fall 2031']);
});

test('hostel rent invoice: kind, hostel name, title, note', () => {
  const r = parseNustInvoice(NEW_HOSTEL);
  assert.deepEqual([r.kind, r.invoice_no, r.term, r.amount, r.hostel, r.instalment], ['hostel_rent', '0600001', 'Fall 2031', '60000', 'Liaquat Hostel', null]);
  assert.equal(invoiceTitle(r), 'Hostel Rent – Fall 2031');
  assert.equal(invoiceNote(r), 'Fall 2031 hostel rent · Invoice 0600001');
});

test('mess bill downloaded again after payment: "Grand Total 0.00" reprint records the bill from its items', () => {
  const paid = MESS().map((l) => (l.cells[0].text === 'Grand Total' ? L('Grand Total', '0.00') : l));
  const inv = parseNustInvoice(paid);
  assert.equal(inv.kind, 'mess_bill');
  assert.equal(inv.amount, '12500');
  const empty = MESS().map((l) => (l.cells[0].text === 'Grand Total' ? L('Grand Total', '0.00') : l.cells[0].text === 'Mess Bill' ? L('Mess Bill', '0.00') : l));
  assert.throws(() => parseNustInvoice(empty), (e) => e.code === 'nust_amount', 'nothing billed at all is still refused');
});

test('mess bill: challan, month from the due date, hostel; both contact styles recognised', () => {
  for (const contact of ['adhostelsmessing@nust.edu.pk', 'nusthostelmessbills@gmail.com']) {
    const r = parseNustInvoice(MESS(contact));
    assert.deepEqual([r.kind, r.invoice_no, r.one_bill, r.bill_month, r.issued_on, r.due_on, r.amount, r.hostel],
      ['mess_bill', '223344', '10066608223344', '2031-10', '2031-09-27', '2031-10-09', '12500', 'Liaquat Hostel']);
    assert.equal(invoiceTitle(r), 'Mess Bill – October 2031');
    assert.equal(invoiceNote(r), 'Mess bill, October 2031 · Liaquat Hostel · Challan 223344');
  }
});

test('not a NUST document → null (other documents are left to the other readers)', () => {
  assert.equal(parseNustInvoice([]), null);
  assert.equal(parseNustInvoice([L('AKD SECURITIES LIMITED'), L('Invoice #', '1234'), L('Term', 'Fall 2030')]), null);
  assert.equal(looksLikeNust([L('Mess Bill', '100'), L('Challan #', '1')]), false, 'no NUST contact line');
});

test('a NUST invoice missing a required field is rejected with the reason, never half-read', () => {
  const noNumber = OLD_FEE.filter((l) => !/^Invoice #/.test(l.cells[0].text));
  assert.throws(() => parseNustInvoice(noNumber), (e) => e instanceof InvoiceError && e.code === 'nust_layout' && /invoice number/.test(e.message));
  const noTerm = OLD_FEE.filter((l) => l.cells[0].text !== 'Term');
  assert.throws(() => parseNustInvoice(noTerm), (e) => e.code === 'nust_layout' && /term/.test(e.message));
  const noTotal = MESS().filter((l) => l.cells[0].text !== 'Grand Total');
  assert.throws(() => parseNustInvoice(noTotal), (e) => e.code === 'nust_layout' && /total/.test(e.message));
});

test('totals that do not add up are refused (a tampered or mis-read invoice is never recorded)', () => {
  const inflated = OLD_FEE.map((l) => (l.cells[0].text === 'Payable within Due Date' ? L('Payable within Due Date', '999999.0') : l));
  assert.throws(() => parseNustInvoice(inflated), (e) => e.code === 'nust_total');
  const messWrong = MESS('adhostelsmessing@nust.edu.pk').map((l) => (l.cells[0].text === 'Grand Total' ? L('Grand Total', '20000.0') : l));
  assert.throws(() => parseNustInvoice(messWrong), (e) => e.code === 'nust_total');
  const withSecurity = MESS('adhostelsmessing@nust.edu.pk').map((l) => (l.cells[0].text === 'Refundable Security' ? L('Refundable Security', '15000.0') : l.cells[0].text === 'Grand Total' ? L('Grand Total', '27500.0') : l));
  assert.deepEqual(parseNustInvoice(withSecurity).items, [{ label: 'Mess Bill', amount: '12500' }, { label: 'Refundable Security', amount: '15000' }]);
});

test('a NUST invoice that is neither fee nor hostel (e.g. transport) is refused clearly', () => {
  const transport = OLD_FEE.map((l) => (l.cells[0].text === 'Tuition Fee' ? L('Transport Charges', '180000.0') : l));
  assert.throws(() => parseNustInvoice(transport), (e) => e.code === 'nust_kind');
});

test('instalment numbers in notes', () => {
  assert.deepEqual(instalmentFromNote('Semester 4 (Spring 2025) fee · Instalment 3 of 4 · Invoice 0700103'), { no: 3, count: 4 });
  assert.equal(instalmentFromNote('Instalment 5 of 4'), null);
  assert.equal(instalmentFromNote(null), null);
});

test('file names are short, formal and safe on every OS', () => {
  assert.equal(invoiceFileName({ kind: 'nust_fee', term: 'Spring 2025', instalment_no: 1, instalment_count: 4 }), 'NUST Fee – Spring 2025 (1 of 4).pdf');
  assert.equal(invoiceFileName({ kind: 'mess_bill', bill_month: '2023-10-01' }), 'Mess Bill – October 2023.pdf');
  assert.equal(invoiceFileName({ kind: 'hostel_rent', term: 'Fall/2031:x' }), 'Hostel Rent – Fall-2031-x.pdf');
  assert.equal(invoiceKey('0700101'), '700101');
  assert.equal(invoiceKey('0'), '0');
  assert.equal(fileSize(84 * 1024), '84 KB');
  assert.equal(fileSize(1.5 * 1024 * 1024), '1.5 MB');
});

test('search: type filter, term, month, invoice number with or without zeros, amount with or without commas', () => {
  const docs = [
    { id: 1, kind: 'nust_fee', term: 'Spring 2025', invoice_no: '0700101', amount: '47500.00', due_on: '2025-01-22', instalment_no: 1, instalment_count: 4 },
    { id: 2, kind: 'hostel_rent', term: 'Spring 2025', invoice_no: '0700201', amount: '41000.00', due_on: '2025-03-20' },
    { id: 3, kind: 'mess_bill', bill_month: '2024-10-01', invoice_no: '300301', amount: '11800.00', due_on: '2024-10-09' },
  ];
  const ids = (r) => r.map((d) => d.id);
  assert.deepEqual(ids(searchInvoices(docs)), [2, 1, 3], 'newest due first');
  assert.deepEqual(ids(searchInvoices(docs, '', 'mess_bill')), [3]);
  assert.deepEqual(ids(searchInvoices(docs, 'spring 2025')), [2, 1]);
  assert.deepEqual(ids(searchInvoices(docs, 'october 2024')), [3]);
  assert.deepEqual(ids(searchInvoices(docs, '700101')), [1]);
  assert.deepEqual(ids(searchInvoices(docs, '0700101')), [1]);
  assert.deepEqual(ids(searchInvoices(docs, '41,000')), [2]);
  assert.deepEqual(ids(searchInvoices(docs, '41000')), [2]);
  assert.deepEqual(ids(searchInvoices(docs, 'hostel')), [2]);
  assert.deepEqual(ids(searchInvoices(docs, 'mess')), [3]);
  assert.deepEqual(ids(searchInvoices(docs, 'fee 1 of 4')), [1]);
  assert.deepEqual(ids(searchInvoices(docs, 'nothing-like-this')), []);
});
