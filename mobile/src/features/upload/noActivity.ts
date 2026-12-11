/**
 * What to tell the user when a fund statement has no transactions in it.
 * Copy of the web's src/lib/mf/noActivity.js (same wording on both) — change both.
 *
 * `summary` is what the mf-import Edge Function returns. Since 11 Dec 2026 it carries `no_activity` and
 * `balances` (per fund: units, value, and a status of ok | missing | extra | unreconciled with a message).
 */
export type FundBalance = {
  section_key: string; fund: string; unit_class: string | null; opening: string | null; closing: string | null;
  value: string | null; value_date: string | null; status: 'ok' | 'missing' | 'extra' | 'unreconciled'; message: string | null;
};
export type ImportSummary = {
  events?: number; auto_approved?: number; needs_review?: number; duplicates?: number; sections?: number;
  period?: { periodFrom?: string | null; periodTo?: string | null } | null;
  no_activity?: boolean; balances?: FundBalance[]; issues?: { code: string; message: string }[];
};
export type NoActivityView = {
  tone: 'ok' | 'warn'; title: string; body: string; from: string | null; to: string | null;
  funds: { key: string; fund: string; unitClass: string | null; units: string | null; value: string | null; valueDate: string | null; ok: boolean }[];
  notes: string[];
};

export function noActivityView(summary: ImportSummary | null | undefined, rowCount: number): NoActivityView | null {
  if (!summary || rowCount > 0 || (summary.events ?? 0) > 0) return null;
  const balances = Array.isArray(summary.balances) ? summary.balances : [];
  const from = summary.period?.periodFrom ?? null;
  const to = summary.period?.periodTo ?? null;
  const funds = balances.map((b) => ({
    key: b.section_key, fund: b.fund, unitClass: b.unit_class, units: b.closing ?? b.opening,
    value: b.value, valueDate: b.value_date, ok: b.status === 'ok', message: b.message,
  }));
  const problems = funds.filter((f) => !f.ok);
  const issues = (summary.issues ?? []).map((i) => i.message).filter(Boolean);
  const strip = funds.map(({ message: _m, ...f }) => f);

  if (summary.no_activity && !problems.length && !issues.length) {
    return {
      tone: 'ok', title: 'No transactions in this statement',
      body: 'Nothing was bought, sold or paid out in this period, so nothing was added. Your units match the statement.',
      from, to, funds: strip, notes: [],
    };
  }
  return {
    tone: 'warn', title: 'No transactions found',
    body: funds.length
      ? 'This statement has no transactions, so nothing was added. Check the note below before relying on it.'
      : 'No transactions could be read from this statement, so nothing was added. If it should have some, check it on the web app or send it to support.',
    from, to, funds: strip,
    notes: [...problems.map((f) => f.message).filter((m): m is string => !!m), ...issues],
  };
}
