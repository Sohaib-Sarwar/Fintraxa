// The managers' daily price emails (supabase/functions/price-email, integrations/price-email/Code.gs).
// The fixture is the price rows of three real emails (published prices, nothing personal).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { SENDERS, day, price } from '../../supabase/functions/price-email/parsers.js';
import { handleEmail, authentic } from '../../supabase/functions/price-email/handler.js';

const MAIL = JSON.parse(readFileSync(new URL('./fixtures/price-emails.json', import.meta.url), 'utf8'));
const pass = (d) => `mx.google.com; dkim=pass header.i=@${d} header.s=s1 header.b=abc; arc=pass (i=1 spf=pass spfdomain=${d}); spf=pass smtp.mailfrom=x@gmail.com`;
const mailOf = (k, patch = {}) => ({ ...MAIL[k], auth: pass(MAIL[k].domain), ...patch });
const read = (k) => { const d = Object.values(SENDERS).find((s) => s.domains.includes(MAIL[k].domain)); return d.parse(MAIL[k]); };
const find = (list, name) => list.find((r) => r.name.toLowerCase() === name.toLowerCase());
const NOW = Date.parse('2026-12-31T05:00:00Z');

const FUNDS = [
  ['f1', 'Al Ameen Islamic Cash Fund', 'UBL Fund Managers Limited', 'Shariah Compliant Money Market'],
  ['f2', 'UBL Stock Advantage Fund', 'UBL Fund Managers Limited', 'Equity'],
  ['f3', 'Al Meezan Mutual Fund', 'Al Meezan Investment Management Limited', 'Shariah Compliant Equity'],
  ['f4', 'Meezan Cash Fund', 'Al Meezan Investment Management Limited', 'Shariah Compliant Money Market'],
].map(([id, name, amc_name, category]) => ({ id, name, amc_name, category }));
function fakeAdmin(stored = []) {
  const saved = [];
  const q = { select: () => q, in: () => q, is: () => q, gte: () => q, order: () => q, limit: async () => ({ data: [...stored].sort((a, b) => (a.nav_date < b.nav_date ? 1 : -1)) }) };
  return { saved, from: () => q, rpc: async (n, a) => { if (n === 'market_refresh_targets') return { data: { funds: FUNDS } }; saved.push(...a.p_funds); return { data: {} }; } };
}

test('every price is the redemption price, on its own date', () => {
  const u = read('ubl');
  assert.deepEqual(find(u, 'Al Ameen Islamic Cash Fund'), { name: 'Al Ameen Islamic Cash Fund', nav_date: '2026-12-31', price: 106.6353, kind: 'repurchase' });
  assert.equal(find(u, 'UBL Stock Advantage Fund').price, 238.24);
  assert.equal(find(u, 'UBL Financial Sector Fund').price, 294.0525);
  assert.equal(find(u, 'UBL Financial Sector Fund').nav_date, '2026-12-30');
  assert.equal(u.length, 21);
  const m = read('meezan');
  assert.deepEqual(find(m, 'Al Meezan Mutual Fund'), { name: 'Al Meezan Mutual Fund', nav_date: '2026-12-29', price: 47.7327, kind: 'repurchase' });
  assert.deepEqual(find(m, 'Meezan Cash Fund'), { name: 'Meezan Cash Fund', nav_date: '2026-12-29', price: 54.2612, kind: 'nav' });
  assert.equal(find(m, 'KSE Meezan Index Fund').price, 174.5712);
  assert.equal(find(m, 'Meezan Gold Fund').price, 250.3667);
  const n = read('nbp');
  assert.equal(find(n, 'NBP Government Securities Liquid Fund').price, 10.8503); // printed "1 0.8503"
  assert.deepEqual(find(n, 'NBP Islamic Money Market Fund'), { name: 'NBP ISLAMIC MONEY MARKET FUND', nav_date: '2026-12-22', price: 10.7452, kind: 'repurchase' });
  assert.equal(find(n, 'NBP Islamic Gold Fund').nav_date, '2026-12-18');
  assert.equal(find(n, 'NBP Stock Fund').nav_date, '2026-12-21');
  assert.ok(!n.some((r) => /PENSION/.test(r.name)));
});

test('no parsed price is ever an offer price', () => {
  for (const [k, at] of [['ubl', -1], ['nbp', 1], ['meezan', 4]]) {
    const pairs = MAIL[k].rows.map((r) => (k === 'ubl' ? [price(r[3]), price(r[4])] : k === 'nbp' ? [price(r[at]), price(r[2])] : [price(r[4]), price(r[3])])).filter(([o, p]) => o && p && o !== p);
    assert.ok(pairs.length > 10, k);
    const got = new Set(read(k).map((r) => r.price));
    for (const [o] of pairs) assert.ok(!got.has(o), `${k} took the offer price ${o}`);
  }
});

test('dates and prices', () => {
  assert.equal(day('31-DEC-26'), '2026-12-31');
  assert.equal(day('December 21, 2026'), '2026-12-21');
  assert.equal(day('31-FEB-26'), null);
  assert.equal(price('1,721.0330'), 1721.033);
  assert.equal(price('10.44%'), null);
  assert.equal(price('106'), null);
});

test('saves new prices once, for held funds only', async () => {
  const admin = fakeAdmin([{ fund_id: 'f1', nav_date: '2026-12-31', price: '106.6353' }, { fund_id: 'f2', nav_date: '2026-12-27', price: '238.61' }]);
  const r = await handleEmail({ mail: mailOf('ubl'), admin, now: () => NOW });
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.funds.map((f) => f.result), ['already', 'saved']);
  assert.deepEqual(admin.saved, [{ fund_id: 'f2', nav_date: '2026-12-30', price: 238.24, kind: 'repurchase', source: 'amc', slug: 'email:ublfunds.com' }]);
  const m = fakeAdmin([{ fund_id: 'f3', nav_date: '2026-12-23', price: '47.9438' }, { fund_id: 'f4', nav_date: '2026-12-30', price: '54.2775' }]);
  await handleEmail({ mail: mailOf('meezan'), admin: m, now: () => NOW });
  assert.deepEqual(m.saved.map((x) => [x.fund_id, x.nav_date, x.price]), [['f3', '2026-12-29', 47.7327], ['f4', '2026-12-29', 54.2612]]);
});

test('a trial run saves nothing', async () => {
  const admin = fakeAdmin();
  const r = await handleEmail({ mail: mailOf('ubl'), admin, now: () => NOW, dry: true });
  assert.equal(r.funds.filter((f) => f.result === 'saved').length, 2);
  assert.equal(admin.saved.length, 0);
});

test('an impossible jump, a changed price and an old email are not saved', async () => {
  const jump = fakeAdmin([{ fund_id: 'f1', nav_date: '2026-12-30', price: '103.0' }, { fund_id: 'f2', nav_date: '2026-12-30', price: '245.09' }]);
  const r = await handleEmail({ mail: mailOf('ubl'), admin: jump, now: () => NOW });
  assert.equal(r.status, 'check');
  assert.deepEqual(r.funds.map((f) => f.result), ['jump', 'differs']);
  assert.equal(jump.saved.length, 0);
  const old = fakeAdmin();
  assert.deepEqual((await handleEmail({ mail: mailOf('ubl'), admin: old, now: () => NOW + 30 * 86_400_000 })).funds.map((f) => f.result), ['date', 'date']);
  assert.equal(old.saved.length, 0);
});

test('only mail Google confirmed as the manager’s own', async () => {
  const d = ['ublfunds.com'];
  assert.ok(authentic(pass('ublfunds.com'), d));
  assert.ok(authentic(pass('mail.ublfunds.com'), d));
  // Anyone can seal an ARC chain that claims another domain; SPF and DMARC lines are not the manager's signature.
  assert.ok(!authentic('mx.google.com; arc=pass (i=1 spf=pass spfdomain=ublfunds.com dkim=pass dkdomain=ublfunds.com); dkim=none', d));
  assert.ok(!authentic('mx.google.com; spf=pass smtp.mailfrom=x@ublfunds.com; dmarc=pass header.from=ublfunds.com', d));
  // A "dkim=pass" smuggled in through an address, a comment, a selector or a look-alike server name.
  assert.ok(!authentic('mx.google.com; spf=pass smtp.mailfrom="a; dkim=pass header.i=@ublfunds.com"@evil.com', d));
  assert.ok(!authentic('mx.google.com; spf=pass (x; dkim=pass header.i=@ublfunds.com) smtp.mailfrom=a@evil.com', d));
  assert.ok(!authentic('mx.google.com; dkim=pass header.i="@ublfunds.com"@evil.com header.s=ublfunds.com', d));
  assert.ok(!authentic('mx.google.com; dkim=pass header.i=ublfunds.com@evil.com', d));
  assert.ok(!authentic('mx.google.com.evil.com; dkim=pass header.i=@ublfunds.com', d));
  assert.ok(!authentic(pass('evil-ublfunds.com'), d));
  assert.ok(!authentic(pass('ublfunds.com.evil.com'), d));
  assert.ok(!authentic('mx.google.com; dkim=fail header.i=@ublfunds.com; dkim=pass header.i=@evil.com', d));
  assert.ok(!authentic('mx.google.com; arc=fail (i=1 spf=pass spfdomain=ublfunds.com)', d));
  assert.ok(!authentic('evil.com; dkim=pass header.i=@ublfunds.com', d));
  assert.ok(!authentic('', d));
  const admin = fakeAdmin();
  assert.equal((await handleEmail({ mail: mailOf('ubl', { auth: pass('evil.com') }), admin, now: () => NOW })).status, 'refused');
  assert.equal((await handleEmail({ mail: mailOf('ubl', { from: '"ublfmfundprices@ublfunds.com" <x@evil.com>' }), admin, now: () => NOW })).status, 'ignored');
  assert.equal((await handleEmail({ mail: mailOf('meezan', { subject: 'Meezan Paidaar Munafa Plan-67' }), admin, now: () => NOW })).status, 'ignored');
  assert.equal(admin.saved.length, 0);
});

test('a changed layout saves nothing and says so', async () => {
  const swap = (k, a, b) => mailOf(k, { rows: MAIL[k].rows.map((r) => r.map((c) => (a.test(c) ? c.replace(a, b) : c))) });
  const cases = [
    swap('ubl', /^Redemption.*/, 'NAV'), swap('meezan', /^Repurchase$/, 'Price'), swap('nbp', /^REDEMPTION.*/, 'NAV'),
    mailOf('ubl', { rows: MAIL.ubl.rows.slice(0, 5) }), mailOf('nbp', { notes: [] }), mailOf('nbp', { subject: 'NBP Fund Management Limited NAV 22-DEC-26' }), mailOf('meezan', { rows: [] }),
  ];
  for (const mail of cases) {
    const admin = fakeAdmin();
    assert.equal((await handleEmail({ mail, admin, now: () => NOW })).status, 'layout');
    assert.equal(admin.saved.length, 0);
  }
  // Offer and redemption headings the other way round: refused, not guessed.
  const u = MAIL.ubl.rows.map((r, i) => (i ? r : r.map((c) => (/^Offer/.test(c) ? 'Redemption (Rs.)' : /^Redemption/.test(c) ? 'Offer (Rs.)' : c))));
  assert.equal((await handleEmail({ mail: mailOf('ubl', { rows: u }), admin: fakeAdmin(), now: () => NOW })).status, 'layout');
});

test('the Google script reads the same rows from the email’s HTML, and sends no other text', () => {
  const ctx = vm.createContext({ console });
  vm.runInContext(readFileSync(new URL('../../integrations/price-email/Code.gs', import.meta.url), 'utf8'), ctx);
  const esc = (c) => c.replace(/&/g, '&amp;').replace(/\n/g, '<br>');
  for (const k of ['ubl', 'meezan', 'nbp']) {
    const html = `<style>td{x:1.2345}</style><p>Dear Some Person,</p><table><tr><td><table>${MAIL[k].rows.map((r) => `<tr>\r\n${r.map((c) => `<td style="a"><b>${esc(c) || '&nbsp;'}</b></td>`).join('\r\n')}</tr>`).join('')}</table></td></tr></table><p>${MAIL[k].notes.join('<br>')}</p><p>Tel 021 111</p>`;
    const rows = JSON.parse(JSON.stringify(ctx.rowsOf(html)));
    assert.ok(!JSON.stringify(rows).includes('Some Person'));
    const notes = [...(ctx.textOf(html).match(/(\*+\s*Applicable for|Unit Prices as on)\s+[A-Za-z]+ \d{1,2}, ?\d{4}/gi) ?? [])];
    const def = Object.values(SENDERS).find((s) => s.domains.includes(MAIL[k].domain));
    assert.deepEqual(def.parse({ ...MAIL[k], rows, notes }), read(k), k);
  }
});

test('hostile input is refused without harm', async () => {
  for (const from of ['__proto__', 'constructor', 'toString', '', '<>', null, "x' or 1=1--"]) {
    assert.equal((await handleEmail({ mail: mailOf('ubl', { from }), admin: fakeAdmin(), now: () => NOW })).status, 'ignored');
  }
  // A genuine sender cannot reach another manager's funds, and odd cells change nothing.
  const mixed = fakeAdmin();
  await handleEmail({ mail: mailOf('meezan', { rows: [...MAIL.meezan.rows, ['UBL Stock Advantage Fund', '04 Aug 2006', '30 Dec 2026', '999.0000', '999.0000', '', '1%', '', '', '', '', ''], ['__proto__', '1', '2'], ['<script>alert(1)</script>', '15 Jun 2009', '29 Dec 2026', '1.0000', '', '', '1%']] }), admin: mixed, now: () => NOW });
  assert.deepEqual(mixed.saved.map((x) => x.fund_id).sort(), ['f3', 'f4']);
  // The same fund twice with two prices: neither is taken.
  const twice = fakeAdmin();
  const r = await handleEmail({ mail: mailOf('meezan', { rows: [...MAIL.meezan.rows, ['Al Meezan Mutual Fund', '30 Jun 1996', '29 Dec 2026', '48.0000', '49.0000', '', '1%', '', '', '', '', '']] }), admin: twice, now: () => NOW });
  assert.equal(r.funds.find((f) => f.fund === 'Al Meezan Mutual Fund').result, 'ambiguous');
  const t0 = Date.now();
  authentic(`mx.google.com; ${'dkim=pass header.i '.repeat(2000)}`, ['ublfunds.com']); price('1,'.repeat(5000)); day('1 '.repeat(5000));
  assert.ok(Date.now() - t0 < 500);
});
