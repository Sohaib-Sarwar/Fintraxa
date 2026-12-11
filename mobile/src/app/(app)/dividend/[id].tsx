import { useLocalSearchParams } from 'expo-router';
import { useDividends } from '@/data/queries';
import { dividendSections } from '@/features/receipts/sections';
import { useReceiptFmt } from '@/features/receipts/useReceiptFmt';
import { StockLogo } from '@/ui/Logos';
import { LOGO_SIZE, ReceiptLogo, receiptFileName, ReceiptScreen } from '@/ui/Receipt';

const TYPE: Record<string, string> = { interim: 'Interim dividend', final: 'Final dividend', special: 'Special dividend' };

/**
 * One dividend as a receipt (owner, 2026-12-11: same order as PSX trades, brief): Shares, Per share, Gross dividend ·
 * tax / zakat withheld when there was any · Payment date, warrant no. and CDC account when known, Net received.
 */
export default function DividendReceipt() {
  const f = useReceiptFmt();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useDividends();
  const d = q.data?.find((x) => x.id === id);

  if (!d) return <ReceiptScreen receipt={null} file="" loading={q.isLoading} missing={{ title: 'Dividend not found', body: 'It may have been deleted.' }} />;

  const sections = dividendSections({
    shares: d.shares, dps: d.dps, gross: d.gross_amount, tax: d.tax_amount, jhTax: d.jh_tax_amount, zakat: d.zakat_amount, net: d.net_amount,
    paymentDate: d.payment_date, warrantNo: d.warrant_no, account: d.account_ref,
  }, f);

  return (
    <ReceiptScreen
      file={receiptFileName('dividend', d.symbol, d.payment_date)}
      receipt={{
        icon: <ReceiptLogo><StockLogo symbol={d.symbol} size={LOGO_SIZE} shape="square" /></ReceiptLogo>,
        title: d.symbol,
        subtitle: d.company_name ?? undefined,
        amount: `+${f.money(d.net_amount, 2)}`,
        positive: true,
        status: d.dividend_type ? TYPE[d.dividend_type] : 'Cash dividend',
        sections,
      }}
    />
  );
}
