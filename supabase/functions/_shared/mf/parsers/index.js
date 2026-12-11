/**
 * AMC detection and parser dispatch. Detection reads the whole document
 * (including the header the redactor drops) — AMC names are not personal.
 */
import { parseAtlas } from './atlas.js';
import { parseMcb } from './mcb.js';
import { parseMeezan } from './meezan.js';
import { parseNbp } from './nbp.js';
import { parseUbl } from './ubl.js';
import { parseGeneric } from './generic.js';
import { UnsupportedStatementError } from './common.js';

export { UnsupportedStatementError };

const AMC_DISPLAY = { meezan: 'Al Meezan Investment Management Limited', ubl: 'UBL Fund Managers Limited', mcb: 'MCB Investment Management Limited', nbp: 'NBP Fund Management Limited', atlas: 'Atlas Asset Management Limited' };

const DETECTORS = [
  { code: 'meezan', re: /al meezan investment management|almeezangroup|meezan funds online/i, parse: parseMeezan },
  { code: 'ubl', re: /ubl fund managers|ublfunds\.com|al[- ]ameen funds/i, parse: parseUbl },
  { code: 'mcb', re: /mcb investment management|mcbfunds\.com|mcb-arif habib/i, parse: parseMcb },
  { code: 'nbp', re: /nbp fund management|nbpfunds\.com/i, parse: parseNbp },
  { code: 'atlas', re: /atlas asset management|atlasfunds\.com\.pk/i, parse: parseAtlas },
];

export const SUPPORTED_AMCS = ['Atlas', 'MCB / Alhamra', 'Meezan', 'NBP', 'UBL'];

const units = (t) => (t == null || /^[-–—]$/.test(String(t).trim()) ? 0 : Number(String(t).replace(/[,\s]/g, '').replace(/^\((.*)\)$/, '-$1')));

/**
 * A statement for a period with no activity: every fund block prints a closing balance equal to its opening
 * balance. A block whose balance moved while no row was read means rows were missed — that is not "no activity".
 */
export const isBalanceOnly = (parsed) => {
  const secs = parsed?.sections ?? [];
  return secs.length > 0 && secs.every((s) => s.opening_line_id && s.closing_line_id
    && Number.isFinite(units(s.opening_units_text)) && units(s.opening_units_text) === units(s.closing_units_text));
};

export function detectAmc(pages) {
  const text = pages.flat().map((l) => l.text).join('\n');
  const scores = DETECTORS.map((d) => ({ d, n: (text.match(new RegExp(d.re.source, 'gi')) ?? []).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  return scores[0]?.d ?? null;
}

/**
 * @param {import('../pdfRows.js').Line[][]} pages unredacted rows (never leave the server)
 * @returns {{ amcCode: string, parsed: object }}
 */
export function parseStatement(pages) {
  const d = detectAmc(pages);
  if (!d) {
    throw new UnsupportedStatementError(
      `This statement's format is not supported yet. Supported AMCs: ${SUPPORTED_AMCS.join(', ')}.`);
  }
  // AMCs publish several layouts (monthly statement, portal/app date-range
  // statement, …). The specific parser knows the main one; anything it does
  // not recognise goes to the general table reader.
  //
  // A statement whose period had no activity is still a statement: the specific parser recognises its
  // layout (every fund block prints opening = closing) and returns it with no events. Only a document the
  // specific parser could not read goes to the general reader — never one it read correctly as empty, or the
  // general reader turns summary tables into transactions.
  let parsed = d.parse(pages);
  if (!parsed.events.length && !isBalanceOnly(parsed)) {
    const generic = parseGeneric(pages, { amcName: AMC_DISPLAY[d.code] ?? null });
    if (generic.events.length) parsed = generic;
  }
  if (!parsed.events.length && !isBalanceOnly(parsed)) {
    throw new UnsupportedStatementError(
      `This looks like a ${AMC_DISPLAY[d.code] ?? d.code} document, but no transaction table was found in it. If it is an account or transaction statement, please send it to support so its layout can be added.`);
  }
  return { amcCode: d.code, parsed };
}
