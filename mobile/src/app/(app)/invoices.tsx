/**
 * Official invoices (owner, 2026-12-10): NUST semester fee, hostel rent and mess bills — search by term, month,
 * number or amount, filter by type, save the PDF, and see which recorded payments still have no invoice.
 */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTransactions } from '@/data/queries';
import {
  deleteInvoice, fileSize, INVOICE_KINDS, InvoiceUploadError, KIND_ICON, KIND_ORDER, missingInvoices, numberLabel, refreshAfterInvoice,
  searchInvoices, useInvoices, type InvoiceDoc,
} from '@/features/invoices/invoices';
import { shortDate } from '@/lib/dates';
import { money } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { saveInvoicePdf } from '@/lib/saveInvoice';
import { BlackGlass, GLASS_INK, GLASS_INK2, GLASS_LINE } from '@/ui/BlackGlass';
import { EmptyState, Skeleton, toast } from '@/ui/feedback';
import { Field } from '@/ui/Field';
import { useHidden } from '@/ui/Figures';
import { Upload } from '@/ui/icons';
import { CategoryIcon } from '@/ui/Logos';
import { Button, CircleButton, Gap } from '@/ui/primitives';
import { Screen } from '@/ui/Screen';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';
import { font, space } from '@/ui/tokens';

type Filter = 'all' | InvoiceDoc['kind'];
const SHORT: Record<InvoiceDoc['kind'], string> = { nust_fee: 'Fee', hostel_rent: 'Hostel', mess_bill: 'Mess' };

export default function Invoices() {
  const hidden = useHidden();
  const docs = useInvoices();
  const txns = useTransactions();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<Filter>('all');
  const [open, setOpen] = useState<InvoiceDoc | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const rs = (v: string | number) => money(v, { hidden, decimals: 0 });

  const all = useMemo(() => docs.data ?? [], [docs.data]);
  const shown = useMemo(() => searchInvoices(all, q, kind), [all, q, kind]);
  const missing = useMemo(() => missingInvoices(txns.data ?? [], all).filter((m) => kind === 'all' || m.kind === kind), [txns.data, all, kind]);
  const count = (k: Filter) => all.filter((d) => k === 'all' || d.kind === k).length;

  const close = () => { setOpen(null); setConfirming(false); };
  const download = async () => {
    if (!open || busy) return;
    setBusy(true);
    try {
      if ((await saveInvoicePdf(open)) === 'saved') { haptic.success(); toast(`${open.title} saved`); close(); }
    } catch {
      toast('Could not save the invoice. Try again.', { tone: 'error' });
    } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!open || busy) return;
    setBusy(true);
    try {
      await deleteInvoice(open.id);
      refreshAfterInvoice();
      haptic.success();
      toast('Invoice deleted');
      close();
    } catch (e) {
      toast(e instanceof InvoiceUploadError ? e.message : 'Could not delete the invoice.', { tone: 'error' });
    } finally { setBusy(false); }
  };

  const chip = (k: Filter, label: string) => {
    const on = kind === k;
    return (
      <Pressable key={k} onPress={() => { haptic.tick(); setKind(k); }} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={`${label}, ${count(k)}`}
        style={[styles.chip, on && styles.chipOn]}>
        <Text style={[styles.chipText, on && styles.chipTextOn]}>{label} {count(k)}</Text>
      </Pressable>
    );
  };

  return (
    <Screen back title="Invoices" right={<CircleButton icon={Upload} label="Upload an invoice" onPress={() => router.push('/upload')} />}>
      <Field label="Search" value={q} onChangeText={setQ} placeholder="Term, month, number or amount" returnKeyType="search" autoCorrect={false} />
      <View style={styles.chips} accessibilityRole="tablist">
        {chip('all', 'All')}
        {KIND_ORDER.map((k) => chip(k, SHORT[k]))}
      </View>

      {docs.isLoading ? <Skeleton height={240} radius={24} /> : shown.length === 0 ? (
        <EmptyState title={all.length ? 'No invoice matches' : 'No invoices yet'} body={all.length ? 'Try a term, month, number or amount.' : 'Upload the PDFs from the NUST portal.'} />
      ) : (
        <BlackGlass liquid style={{ paddingVertical: 0 }}>
          {shown.map((d, i) => (
            <Pressable key={d.id} onPress={() => { haptic.tick(); setOpen(d); }} accessibilityRole="button" accessibilityLabel={`${d.title}, ${rs(d.amount)}`}
              style={({ pressed }) => [styles.row, i === 0 && { borderTopWidth: 0 }, { opacity: pressed ? 0.8 : 1 }]}>
              <CategoryIcon icon={KIND_ICON[d.kind]} size={38} tone="glass" />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={styles.title} numberOfLines={1}>{d.title}</Text>
                <Text style={styles.small} numberOfLines={1}>{numberLabel(d)} · {fileSize(d.bytes)}{d.transaction_id ? '' : ' · not linked'}</Text>
              </View>
              <Text style={styles.amt}>{rs(d.amount)}</Text>
            </Pressable>
          ))}
        </BlackGlass>
      )}

      {missing.length && !q ? (
        <>
          <Text variant="label" tone="ink2" style={styles.section}>Missing invoices · {missing.length}</Text>
          <BlackGlass liquid style={{ paddingVertical: 0 }}>
            {missing.map(({ txn, kind: k }, i) => (
              <Pressable key={txn.id} onPress={() => router.push('/upload')} accessibilityRole="button" accessibilityLabel={`${txn.notes ?? INVOICE_KINDS[k]}, upload its invoice`}
                style={({ pressed }) => [styles.row, i === 0 && { borderTopWidth: 0 }, { opacity: pressed ? 0.8 : 1 }]}>
                <CategoryIcon icon={KIND_ICON[k]} size={34} tone="glass" />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={styles.title} numberOfLines={1}>{txn.notes || txn.categories?.name}</Text>
                  <Text style={styles.small} numberOfLines={1}>Paid {shortDate(txn.date)}</Text>
                </View>
                <Text style={styles.amt}>{rs(txn.amount)}</Text>
              </Pressable>
            ))}
          </BlackGlass>
        </>
      ) : null}
      <Gap h={space.xl} />

      <Sheet open={!!open} onClose={close} title={open?.title} scroll={false}>
        {open ? (
          <View style={{ gap: space.md }}>
            <Text variant="caption" tone="muted">{numberLabel(open)} · due {shortDate(open.due_on)} · {rs(open.amount)} · PDF {fileSize(open.bytes)}</Text>
            {confirming ? (
              <>
                <Text variant="body">Delete this invoice? The PDF is removed permanently. The transaction stays.</Text>
                <Button label={busy ? 'Deleting…' : 'Delete invoice'} kind="danger" loading={busy} onPress={remove} />
                <Button label="Keep it" kind="secondary" onPress={() => setConfirming(false)} disabled={busy} />
              </>
            ) : (
              <>
                <Button label={busy ? 'Saving…' : 'Download PDF'} loading={busy} onPress={download} />
                {open.transaction_id ? <Button label="Open transaction" kind="secondary" onPress={() => { const id = open.transaction_id; close(); router.push(`/transaction/${id}`); }} /> : null}
                <Button label="Delete invoice" kind="ghost" onPress={() => setConfirming(true)} disabled={busy} />
              </>
            )}
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: space.sm, marginTop: space.md, marginBottom: space.md },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  chipOn: { backgroundColor: GLASS_INK },
  chipText: { color: GLASS_INK2, fontFamily: font.semibold, fontSize: 13 },
  chipTextOn: { color: '#000' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 62, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: GLASS_LINE },
  title: { color: GLASS_INK, fontFamily: font.semibold, fontSize: 14.5 },
  small: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 12 },
  amt: { color: GLASS_INK, fontFamily: font.numMedium, fontSize: 14 },
  section: { marginTop: space.xl, marginBottom: space.sm, marginHorizontal: 4 },
});
