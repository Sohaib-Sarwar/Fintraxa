/**
 * What to tell the user when a fund statement has no transactions in it.
 *
 * `summary` is `mf_statement_imports.summary` as written by the mf-import Edge Function. Since 11 Dec 2026 it
 * carries `no_activity` and `balances` (one entry per fund: opening/closing units, value, and a status of
 * ok | missing | extra | unreconciled with a plain-words message). Older imports have neither, so an empty
 * statement from before then gets the generic warning.
 *
 * Returns null when the statement had transactions (the normal result screen covers it).
 * The mobile app keeps a copy in mobile/src/features/upload/noActivity.ts — change both.
 */
export function noActivityView(summary, rowCount) {
  if (!summary || rowCount > 0 || (summary.events ?? 0) > 0) return null;
  const balances = Array.isArray(summary.balances) ? summary.balances : [];
  const period = summary.period ?? {};
  const from = period.periodFrom ?? null;
  const to = period.periodTo ?? null;
  const funds = balances.map((b) => ({
    key: b.section_key,
    fund: b.fund,
    unitClass: b.unit_class,
    units: b.closing ?? b.opening,
    value: b.value,
    valueDate: b.value_date,
    ok: b.status === 'ok',
    message: b.message ?? null,
  }));
  const problems = funds.filter((f) => !f.ok);
  const issues = (summary.issues ?? []).map((i) => i.message).filter(Boolean);

  if (summary.no_activity && !problems.length && !issues.length) {
    return {
      tone: 'ok',
      title: 'No transactions in this statement',
      body: 'Nothing was bought, sold or paid out in this period, so nothing was added. Your units match the statement.',
      from, to, funds, notes: [],
    };
  }
  return {
    tone: 'warn',
    title: 'No transactions found',
    body: funds.length
      ? 'This statement has no transactions, so nothing was added. Check the note below before relying on it.'
      : 'No transactions could be read from this statement, so nothing was added. If it should have some, open Full details or send it to support.',
    from, to, funds,
    notes: [...problems.map((f) => f.message).filter(Boolean), ...issues],
  };
}
