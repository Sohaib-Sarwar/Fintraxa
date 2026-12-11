import Decimal from 'decimal.js';
import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { useFundsAnalysis } from '@/data/portfolio';
import { useLedger } from '@/data/queries';
import { ALL_TIME_START, todayIso } from '@/lib/dates';
import { fundSections } from '@/features/receipts/sections';
import { useReceiptFmt } from '@/features/receipts/useReceiptFmt';
import { AmcLogo } from '@/ui/Logos';
import { LOGO_SIZE, ReceiptLogo, receiptFileName, ReceiptScreen } from '@/ui/Receipt';

const ENTRY: Record<string, string> = {
  purchase: 'Purchase', redemption: 'Redemption', switch_in: 'Switch in', switch_out: 'Switch out',
  cgt_refund_reinvest: 'CGT refund reinvested', capital_refund_units: 'Capital refund (units)', dividend_reinvest: 'Dividend reinvested',
};
const LOAD = new Set(['front_load', 'back_load', 'load_tax']);
const OTHER = new Set(['zakat', 'wht', 'transaction_cost', 'charge', 'other_deduction']);

/**
 * One mutual-fund ledger entry as a receipt (owner, 2026-12-11: "units, then NAV, then details; to the point, brief"):
 * Units, NAV (gross when deductions follow) · the statement's deductions that have a value · Date, the net or amount.
 */
export default function FundEntryReceipt() {
  const f = useReceiptFmt();
  const { id, key } = useLocalSearchParams<{ id: string; key: string }>();
  const range = useMemo(() => ({ start: ALL_TIME_START, end: todayIso() }), []);
  const { analysis, isLoading } = useFundsAnalysis(range);
  const ledger = useLedger();
  const x = analysis?.allPositions.find((pos) => pos.key === key);
  const e = x?.entries.find((r) => String(r.id) === id);
  if (!x || !e) return <ReceiptScreen receipt={null} file="" loading={isLoading} missing={{ title: 'Entry not found', body: 'It may have been removed.' }} />;

  const dec = (v: unknown) => (v === null || v === undefined || v === '' ? null : new Decimal(String(v)));
  const u = dec(e.unit_delta) ?? new Decimal(0);
  const gross = dec(e.gross_amount);
  const net = dec(e.net_amount);
  // Big figure: what reached the bank on a redemption (net), what was put in otherwise (gross).
  const headline = u.lt(0) ? net ?? gross : gross ?? net;
  const type = String(e.entry_type);

  // The statement's deductions on this entry (ledger components), summed by kind.
  const comps = (ledger.data?.components ?? []).filter((c) => String(c.entry_id) === String(e.id));
  const sum = (pick: (t: string) => boolean) => comps.filter((c) => pick(c.component_type)).reduce((s, c) => s.plus(new Decimal(c.amount).abs()), new Decimal(0));
  const sections = fundSections({
    units: u.toString(), nav: e.nav as string | null, gross: gross?.toString(), net: net?.toString(), date: String(e.trade_date),
    cgt: sum((t) => t === 'cgt').toString(), cgtRefund: sum((t) => t === 'cgt_refund' || t === 'cgt_reversal').toString(),
    load: sum((t) => LOAD.has(t)).toString(), other: sum((t) => OTHER.has(t)).toString(),
  }, f);

  return (
    <ReceiptScreen
      file={receiptFileName(x.fundName ?? 'fund', type, String(e.trade_date))}
      receipt={{
        icon: <ReceiptLogo><AmcLogo code={x.amcCode} name={x.amcName} size={LOGO_SIZE} shape="square" /></ReceiptLogo>,
        title: x.fundName ?? 'Fund',
        subtitle: x.amcName ?? undefined,
        amount: headline ? f.money(headline.abs().toFixed(2), 2) : `${f.units(u.abs().toString())} units`,
        status: ENTRY[type] ?? String(e.original_label ?? type).replace(/_/g, ' '),
        sections,
      }}
    />
  );
}
