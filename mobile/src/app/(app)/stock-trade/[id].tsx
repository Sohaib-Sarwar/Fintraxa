import { useLocalSearchParams } from 'expo-router';
import { useTrades } from '@/data/queries';
import { tradeSections } from '@/features/receipts/sections';
import { useReceiptFmt } from '@/features/receipts/useReceiptFmt';
import { BrokerLogo, brokerShort, StockLogo } from '@/ui/Logos';
import { LOGO_SIZE, ReceiptLogo, receiptFileName, ReceiptScreen } from '@/ui/Receipt';

/**
 * One PSX trade as a receipt (owner, 2026-12-11): Trade date, Price, Shares, Trade value, Charges (combined),
 * Net paid / received last — sections.ts.
 * The broker is a chip under the amount: its logo and short name ("AKD", "KTrade"), only when the trade has one.
 */
export default function StockTradeReceipt() {
  const f = useReceiptFmt();
  const { id } = useLocalSearchParams<{ id: string }>();
  const trades = useTrades();
  const t = trades.data?.find((r) => r.id === id);
  if (!t) return <ReceiptScreen receipt={null} file="" loading={trades.isLoading} missing={{ title: 'Trade not found', body: 'It may have been removed.' }} />;

  const buy = t.type === 'buy';
  const { sections, net } = tradeSections(t, f);
  return (
    <ReceiptScreen
      file={receiptFileName(buy ? 'buy' : 'sell', t.symbol, t.date)}
      receipt={{
        icon: <ReceiptLogo><StockLogo symbol={t.symbol} size={LOGO_SIZE} shape="square" /></ReceiptLogo>,
        title: t.symbol,
        subtitle: t.company_name ?? undefined,
        amount: `${buy ? '−' : '+'}${f.money(net.toFixed(2), 2)}`,
        // No Buy / Sell word (owner, 2026-12-11): a sale's amount is green, a buy's stays white; the sign says the rest.
        positive: !buy,
        tag: t.broker ? { icon: <BrokerLogo code={t.broker} size={18} />, text: brokerShort(t.broker) } : undefined,
        sections,
      }}
    />
  );
}
