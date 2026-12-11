import { useLocalSearchParams } from 'expo-router';
import { useTrades } from '@/data/queries';
import { tradeSections } from '@/features/receipts/sections';
import { useReceiptFmt } from '@/features/receipts/useReceiptFmt';
import { StockLogo } from '@/ui/Logos';
import { LOGO_SIZE, ReceiptLogo, receiptFileName, ReceiptScreen } from '@/ui/Receipt';

/**
 * One PSX trade as a receipt (owner, 2026-12-11: "Price first, then Shares, then CDC, commission or any other
 * charges, then Trade date and net received; organise it so the user can read and analyse the trade"):
 * Price, Shares, Trade value · the contract note's charges that have a value · Trade date, Net paid / received.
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
        positive: !buy,
        status: buy ? 'Buy' : 'Sell',
        sections,
      }}
    />
  );
}
