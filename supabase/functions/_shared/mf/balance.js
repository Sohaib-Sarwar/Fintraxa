/**
 * Balance check per fund of an imported statement (mf-import summary.balances; decides the status of an import
 * with no transactions, which only confirms balances).
 *
 *   ok       the statement's opening balance follows the ledger (or it is the fund's first statement)
 *   missing  the ledger is short of the statement's opening: units acquired before the period are not recorded
 *   extra    the ledger holds more than the statement's opening: a sale before the period is not recorded
 *   unreconciled  the statement's own rows do not add up to its closing balance (a misread): nothing is confirmed
 *
 * Units are never added or removed here. A gap is reported and closes when the statement that covers it is
 * imported (or the entry is added by hand); guessing a purchase would double-count it once that statement arrives.
 */
import { Decimal } from './numbers.js';

const fmtDay = (iso) => {
  if (!iso) return 'the statement period';
  const [y, m, d] = String(iso).split('-').map(Number);
  return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
};

/**
 * @param {{ sections: object[], continuity: object[], reconciliation: object[], events: object[], periodStart: string|null }} p
 *   sections: normalised sections ({ key, fundNamePrinted, unitClass, opening, closing, valuation })
 */
export function balanceCheck({ sections, continuity, reconciliation, events, periodStart }) {
  return sections.map((s) => {
    const c = continuity.find((x) => x.section_key === s.key) ?? {};
    const rec = reconciliation.find((x) => x.section_key === s.key) ?? {};
    const out = {
      section_key: s.key,
      fund: s.fundNamePrinted,
      unit_class: s.unitClass || null,
      opening: s.opening?.units ?? null,
      closing: s.closing?.units ?? rec.unit_chain?.printed_closing ?? null,
      value: s.valuation?.value ?? null,
      value_date: s.valuation?.date ?? null,
      transactions: events.filter((e) => e.section_key === s.key).length,
      ledger_before: c.ledger_units ?? null,
      status: 'ok',
      difference: null,
      message: null,
    };
    if (rec.status === 'material') {
      // The statement's own rows do not add up to its closing balance: nothing is confirmed.
      out.status = 'unreconciled';
      out.message = 'The units on this statement do not add up to its closing balance, so it was not read reliably. Check it before relying on it.';
    } else if (c.status === 'gap') {
      const diff = new Decimal(c.statement_opening).minus(c.ledger_units);
      out.difference = diff.abs().toFixed(4);
      out.status = diff.gt(0) ? 'missing' : 'extra';
      const head = `This statement starts on ${fmtDay(periodStart)} with ${c.statement_opening} units; your records have ${c.ledger_units} before that day.`;
      out.message = diff.gt(0)
        ? `${head} ${out.difference} units bought earlier are not recorded yet. Import the statement that covers that purchase (from your last statement's date), or add it by hand.`
        : `${head} A sale of ${out.difference} units before this statement is not recorded yet. Import the statement that covers it.`;
    }
    return out;
  });
}

/** Status of an import with no transactions: it only confirms balances. */
export const balanceOnlyStatus = (balances, { material = false, issues = [] } = {}) =>
  (balances.length > 0 && balances.every((b) => b.status === 'ok') && !material && !issues.length ? 'approved' : 'completed_with_warnings');
