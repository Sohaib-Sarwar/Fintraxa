/**
 * Atlas Asset Management — "Statement of Account" (portal download, monthly or any date range).
 * One block per fund:
 *   <Fund> - Growth Units                       Dividend Option: …
 *   <Fund>
 *   NAV Date | Transaction | Gross Amount | CGT | Zakat | Net Load | Net Amount | Unit Price | No. of Units | Balance Units
 *   Opening Balance as of <date>                                             <units | ->
 *   <date> | Online Sale | …                                                 (zero or more rows)
 *   Closing Balance as of <date>                                             <units>
 *   Total Value of investment in Plan <Fund> - Growth Units as of <date>: Rs. <value>
 * then three statement-wide tables:
 *   Dividend Payout        Date | Fund Name | Gross Dividend | WHT | Zakat | Other Deductions | Net Dividend
 *   Summary of Investment  Fund Name | Type of Units | Units | Unit Price | Price Date | Investment Value
 *   Mode of Unit Holding   (units by holding mode — nothing to import)
 *
 * A statement whose period had no activity (opening = closing, no rows) is still a valid statement: it
 * confirms each fund's balance and valuation. "-" marks a cell with nothing reported. "Online Sale" is the
 * AMC selling units to the investor, i.e. a purchase.
 */
import {
  anchorsFrom, assignCells, classifyLabel, component, isDate, isNum, labelText, makeEvent, makeSection, signOf,
} from './common.js';

const COLS = [
  { key: 'gross', re: /^gross amount$/i },
  { key: 'cgt', re: /^cgt$/i },
  { key: 'zakat', re: /^zakat$/i },
  { key: 'load', re: /^net load$/i },
  { key: 'net', re: /^net amount$/i },
  { key: 'price', re: /^unit price$/i },
  { key: 'units', re: /^no\.? of units$/i },
  { key: 'balance', re: /^balance units$/i },
];

const PAYOUT_COLS = [
  { key: 'gross', re: /^gross dividend$/i },
  { key: 'wht', re: /^wht$/i },
  { key: 'zakat', re: /^zakat$/i },
  { key: 'other', re: /^other deductions$/i },
  { key: 'net', re: /^net dividend$/i },
];

/** Statement-wide headings that end a fund's transaction table. */
const TABLE_END = /^(Total Value of investment|Dividend Payout|Summary of Investment|Mode of Unit Holding|For Atlas Asset Management)/i;

const sameFund = (a, b) => String(a).toLowerCase().replace(/\s+/g, ' ').trim() === String(b).toLowerCase().replace(/\s+/g, ' ').trim();

export function parseAtlas(pages) {
  const lines = pages.flat();
  const out = { statement: { amc_name_printed: 'Atlas Asset Management Limited', period_from_text: null, period_to_text: null }, sections: [], events: [], skipped_lines: [] };

  for (const l of lines) {
    const m = l.text.match(/Period From\s+(\S+)\s+to\s+(\S+)/i);
    if (m) { out.statement.period_from_text = m[1]; out.statement.period_to_text = m[2]; break; }
  }

  let anchors = null;        // transaction table columns (null outside a fund's table)
  let labelMaxX = 0;
  let section = null;
  let title = null;
  let table = null;          // 'payout' | 'summary' | 'holding' | null: the statement-wide table being read
  let payoutAnchors = null;

  // Summary and payout rows name the fund but not its class: attribute one only when exactly one block has that
  // name (or the statement has a single block and the row names no fund). Anything else stays uncited, so the
  // coverage check flags it instead of it landing on the wrong holding.
  const sectionFor = (name) => {
    const hits = out.sections.filter((s) => sameFund(s.fund_name_printed, name));
    return hits.length === 1 ? hits[0] : null;
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const first = l.cells[0]?.text ?? '';

    // "<Fund> - Growth Units   Dividend Option: …" introduces a fund block.
    const t = first.match(/^(.+?\bFund\b.*?)\s+-\s+(.+)$/i);
    if (t && !/statement|period|total value/i.test(first)) { title = { name: t[1].trim(), unitClass: t[2].trim() }; table = null; continue; }

    if (/^NAV Date$/i.test(first) && l.cells.some((c) => /^Transaction$/i.test(c.text))) {
      anchors = anchorsFrom([l], COLS);
      labelMaxX = (anchors.find((a) => a.key === 'gross')?.x0 ?? 300) - 5;
      const prev = lines[i - 1]?.cells[0]?.text;
      const name = title?.name ?? (prev && /fund/i.test(prev) ? prev : null);
      // A table we cannot attribute to a fund is not guessed at: its dated rows stay uncited and are flagged.
      if (!name) { anchors = null; continue; }
      // One section per block; blocks of the same fund and class (a page break) are merged later by the
      // normaliser on fund + class, so two unit classes of one fund never share a balance.
      section = makeSection(`s${out.sections.length + 1}`, name, title?.unitClass ?? null);
      out.sections.push(section);
      table = null;
      continue;
    }

    // ── Statement-wide tables ──
    if (/^Dividend Payout/i.test(first)) { anchors = null; table = 'payout'; payoutAnchors = null; continue; }
    if (/^Summary of Investment/i.test(first)) { anchors = null; table = 'summary'; continue; }
    if (/^Mode of Unit Holding/i.test(first)) { anchors = null; table = 'holding'; continue; }
    if (TABLE_END.test(first)) { anchors = null; table = null; continue; }

    if (table === 'payout') {
      if (l.cells.some((c) => /^Gross Dividend$/i.test(c.text))) { payoutAnchors = anchorsFrom([l], PAYOUT_COLS); continue; }
      if (!payoutAnchors || !isDate(first)) continue;
      // A cash dividend paid out: Date | Fund Name | Gross | WHT | Zakat | Other | Net.
      const fundCell = l.cells.find((c) => c !== l.cells[0] && /fund/i.test(c.text));
      const target = fundCell ? sectionFor(fundCell.text) : (out.sections.length === 1 ? out.sections[0] : null);
      if (!target) continue;   // uncited → flagged by the coverage check, never attributed to another fund
      const { cols, unassigned } = assignCells(l.cells.filter((c) => c !== l.cells[0] && c !== fundCell), payoutAnchors);
      out.events.push(makeEvent({
        section: target.section_id,
        primary: l.id,
        labels: ['Dividend payout'],
        type: 'dividend_cash',
        date: first,
        priceDate: first,
        gross: cols.gross, net: cols.net,
        components: [
          component('wht', cols.wht, 'WHT', l.id),
          component('zakat', cols.zakat, 'Zakat', l.id),
          component('charge', cols.other, 'Other Deductions', l.id),
        ],
        // Only cash paid out appears here; reinvested dividends are rows of the fund's own table.
        reason: ['Cash dividend from the statement\'s Dividend Payout table — check it was paid to you, not reinvested.',
          unassigned.length && `Unplaced figures: ${unassigned.join(', ')}`].filter(Boolean).join(' '),
        confidence: 'low',
      }));
      continue;
    }
    if (table === 'summary') {
      // Fund | Type of Units | Units | Unit Price | Price Date | Investment Value
      if (/fund/i.test(first) && l.cells.length >= 5 && isDate(l.cells[l.cells.length - 2]?.text)) {
        const c = l.cells.map((x) => x.text);
        const target = sectionFor(first);
        if (target) {
          target.valuation_price_text = c[c.length - 3];
          target.valuation_date_text = c[c.length - 2];
          target.valuation_value_text = c[c.length - 1];
          target.valuation_line_id = l.id;
          if (!target.unit_class_printed && c.length >= 6 && !isNum(c[1])) target.unit_class_printed = c[1];
        }
      }
      continue;
    }
    if (table === 'holding') continue;

    if (!section || !anchors) continue;

    if (/^Opening Balance/i.test(first)) {
      const { cols } = assignCells(l.cells.slice(1), anchors);
      section.opening_units_text = cols.balance ?? null;
      section.opening_line_id = l.id;
      continue;
    }
    if (/^Closing Balance/i.test(first)) {
      const { cols } = assignCells(l.cells.slice(1), anchors);
      section.closing_units_text = cols.balance ?? null;
      section.closing_line_id = l.id;
      continue;
    }
    if (!isDate(first)) continue;

    const label = labelText(l.cells, labelMaxX);
    const { cols, unassigned } = assignCells(l.cells.filter((c) => c.x0 >= labelMaxX), anchors);
    const type = classifyLabel(label, { unitsSign: signOf(cols.units) });
    const outflow = signOf(cols.units) < 0;
    out.events.push(makeEvent({
      section: section.section_id,
      primary: l.id,
      labels: [label],
      type,
      date: first,
      priceDate: first,
      units: cols.units, nav: cols.price, gross: cols.gross, net: cols.net, balance: cols.balance,
      components: [
        component('cgt', cols.cgt, 'CGT', l.id),
        component('zakat', cols.zakat, 'Zakat', l.id),
        component(outflow ? 'back_load' : 'front_load', cols.load, 'Net Load', l.id),
      ],
      reason: unassigned.length ? `Unplaced figures on the row: ${unassigned.join(', ')}` : null,
      confidence: unassigned.length || type === 'unknown' ? 'low' : 'high',
    }));
  }

  return out;
}
