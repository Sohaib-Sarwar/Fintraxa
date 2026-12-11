import Decimal from 'decimal.js';
import { useLocalSearchParams } from 'expo-router';
import { useTransactions } from '@/data/queries';
import { fileSize, useTransactionInvoice } from '@/features/invoices/invoices';
import { saveInvoicePdf } from '@/lib/saveInvoice';
import { money } from '@/lib/format';
import { useHidden } from '@/ui/Figures';
import { BankLogo, CategoryIcon } from '@/ui/Logos';
import { LOGO_SIZE, ReceiptLogo, receiptDate, receiptFileName, ReceiptScreen, type ReceiptSection } from '@/ui/Receipt';

const KIND: Record<string, string> = { active: 'Income', passive: 'Passive income', spend: 'Expense', transfer: 'Moved to savings or investments' };

/**
 * One income / expense as a receipt on black (ui/Receipt.tsx), filling the screen (owner, 2026-11-15 / 2026-12-11).
 * Only what a bank slip shows (owner, 2026-11-26): amount, category, date, account, note. Savings profit shows its
 * bank's logo, the account, the gross profit, the tax the bank withheld (and its rate) and the net credited.
 * Edit / Delete live on the list's long-press sheet. Download (top right) saves the slip as an image; when an official
 * invoice is linked (NUST fee / hostel rent / mess bill — owner, 2026-12-10) it asks: Receipt or Official invoice.
 */
export default function TransactionDetail() {
  const hidden = useHidden();
  const { id } = useLocalSearchParams<{ id: string }>();
  const txns = useTransactions();
  const t = txns.data?.find((x) => x.id === id);
  const doc = useTransactionInvoice(id);

  if (!t) return <ReceiptScreen receipt={null} file="" loading={txns.isLoading} missing={{ title: 'Transaction not found', body: 'It may have been deleted.' }} />;

  const rs = (v: string | number) => money(v, { hidden, decimals: 2 });
  const credit = t.type === 'credit';
  const acct = t.savings_accounts ?? null;
  const gross = t.gross_amount !== null && t.gross_amount !== undefined ? new Decimal(String(t.gross_amount)) : null;
  const tax = gross ? gross.minus(String(t.amount)) : new Decimal(0);
  const rate = gross && gross.gt(0) ? tax.dividedBy(gross).times(100) : null;
  const savings = !!acct && !!gross;
  const category = t.categories?.name ?? 'Uncategorised';

  // Owner, 2026-12-11: the date on top, then the money down to the net; savings profit does not repeat its category
  // (the status pill already says "Savings profit").
  const taxed = !!gross && tax.gt(0);
  const sections: ReceiptSection[] = [{ rows: [
    { label: 'Date', value: receiptDate(t.date) },
    ...(acct && !savings ? [{ label: 'Account', value: [acct.bank_name, acct.name].filter(Boolean).join(' · ') }] : []),
    ...(taxed ? [
      { label: savings ? 'Gross profit' : 'Gross amount', value: rs(gross!.toFixed(2)) },
      { label: `Tax withheld${rate ? ` (${rate.toDecimalPlaces(1).toString()}%)` : ''}`, value: `−${rs(tax.toFixed(2))}` },
      { label: savings ? 'Net credited' : 'Net amount', value: rs(t.amount), strong: true },
    ] : []),
    ...(t.notes ? [{ label: 'Note', value: t.notes }] : []),
  ] }];

  return (
    <ReceiptScreen
      file={receiptFileName(savings ? acct!.name : category, t.date)}
      invoice={doc ? { title: doc.title, sub: `${doc.title} · PDF · ${fileSize(doc.bytes)}`, save: () => saveInvoicePdf(doc) } : null}
      receipt={{
        icon: <ReceiptLogo>{savings ? <BankLogo symbol={acct!.bank_symbol} size={LOGO_SIZE} shape="square" /> : <CategoryIcon icon={t.categories?.icon} size={LOGO_SIZE} tone="glass" shape="square" />}</ReceiptLogo>,
        title: savings ? acct!.name : category,
        subtitle: savings ? acct!.bank_name ?? undefined : undefined,
        amount: `${credit ? '+' : '−'}${rs(t.amount)}`,
        positive: credit,
        negative: !credit && t.categories?.kind !== 'transfer',
        status: savings ? 'Savings profit' : KIND[t.categories?.kind ?? (credit ? 'active' : 'spend')] ?? (credit ? 'Income' : 'Expense'),
        sections,
      }}
    />
  );
}
