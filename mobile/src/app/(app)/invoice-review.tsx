/**
 * A NUST invoice picked in Upload (owner, 2026-12-10): what it is, whether the payment is already recorded, and where to
 * keep it — linked to that transaction, or as a new expense on the date it was paid. The server re-reads the PDF to save
 * it (nothing typed here is trusted), stores it privately and links it; the receipt then offers it for download.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import {
  discardStaged, INVOICE_KINDS, InvoiceUploadError, numberLabel, readInvoice, refreshAfterInvoice, saveInvoice, KIND_ICON, type InvoiceRead,
} from '@/features/invoices/invoices';
import { addDays, shortDate, todayIso } from '@/lib/dates';
import { money } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { BlackGlass, GLASS_INK, GLASS_INK2, GLASS_LINE } from '@/ui/BlackGlass';
import { DatePicker } from '@/ui/DatePicker';
import { Skeleton, toast } from '@/ui/feedback';
import { useHidden } from '@/ui/Figures';
import { AlertTriangle, CalendarDays, CircleCheck, Info } from '@/ui/icons';
import { CategoryIcon } from '@/ui/Logos';
import { Button, Gap } from '@/ui/primitives';
import { Screen } from '@/ui/Screen';
import { Text } from '@/ui/Text';
import { useTheme } from '@/ui/theme';
import { dark, font, space } from '@/ui/tokens';

type Ok = Extract<InvoiceRead, { kind: 'invoice' }>;

export default function InvoiceReview() {
  const p = useTheme();
  const hidden = useHidden();
  const { path } = useLocalSearchParams<{ path: string }>();
  const target = useRef<ComponentRef<typeof View>>(null);
  const [res, setRes] = useState<Ok | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<string>('new');
  const [paidOn, setPaidOn] = useState(todayIso());
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const saved = useRef(false);
  const rs = (v: string | number) => money(v, { hidden, decimals: 0 });

  useEffect(() => {
    let live = true;
    readInvoice(String(path ?? '')).then((r) => {
      if (!live) return;
      if (r.kind !== 'invoice') { setError(r.message); return; }
      setRes(r);
      setChoice(r.duplicate ? 'none' : r.suggested_transaction_id ?? 'new');
      setPaidOn(r.invoice.due_on < todayIso() ? r.invoice.due_on : todayIso());
    }).catch((e) => live && setError(e instanceof InvoiceUploadError ? e.message : 'Reading the invoice failed. Please try again.'));
    return () => { live = false; };
  }, [path]);

  // Leaving without saving: the staged copy is removed (nothing kept that was not saved).
  useEffect(() => () => { if (!saved.current) discardStaged(String(path ?? '')); }, [path]);

  const save = async () => {
    if (!res || choice === 'none' || saving) return;
    setSaving(true);
    try {
      const out = await saveInvoice({ storagePath: res.storage_path, ...(choice === 'new' ? { paidOn } : { transactionId: choice }) });
      saved.current = true;
      refreshAfterInvoice();
      haptic.success();
      toast(out.created ? `${out.title} saved · expense recorded` : `${out.title} saved and linked`);
      router.replace(`/transaction/${out.transaction_id}`);
    } catch (e) {
      haptic.error();
      setError(e instanceof InvoiceUploadError ? e.message : 'Saving the invoice failed. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (!res) {
    return (
      <Screen back title="Invoice">
        {error ? (
          <Animated.View entering={FadeIn} style={{ gap: space.md }}>
            <BlackGlass liquid style={styles.note}><AlertTriangle size={18} color={dark.warn} /><Text style={[styles.title, { flex: 1 }]}>{error}</Text></BlackGlass>
            <Button label="Try another file" onPress={() => router.replace('/upload')} />
          </Animated.View>
        ) : <Skeleton height={320} radius={24} />}
      </Screen>
    );
  }

  const inv = res.invoice;
  const named = res.candidates.find((c) => c.reason === 'invoice_no' && !c.has_document);
  const message = res.duplicate
    ? (res.duplicate.same_file ? `This file is already saved as “${res.duplicate.title}”.` : `${numberLabel(inv)} is already saved as “${res.duplicate.title}”.`)
    : named ? `Already recorded: ${rs(named.amount)} paid on ${shortDate(named.date)}. The official invoice will be saved and linked to it.`
      : res.candidates.some((c) => !c.has_document) ? 'A recorded payment looks like this invoice. Link it, or record a new expense.'
        : 'No recorded payment matches this invoice. Record it as a new expense.';
  const newCategory = res.category?.name ?? `${inv.kind === 'nust_fee' ? 'NUST' : INVOICE_KINDS[inv.kind]} (new category)`;

  const option = (key: string, title: string, sub: string, tag?: string | null, disabled = false) => {
    const on = choice === key;
    return (
      <Pressable key={key} disabled={disabled} onPress={() => { haptic.tick(); setChoice(key); }} accessibilityRole="radio" accessibilityState={{ checked: on, disabled }}
        accessibilityLabel={`${title}. ${sub}`} style={({ pressed }) => [styles.option, { opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }]}>
        <View style={[styles.radio, { borderColor: on ? p.accentOnDark : GLASS_INK2 }]}>{on ? <View style={[styles.dot, { backgroundColor: p.accentOnDark }]} /> : null}</View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          <Text style={styles.small} numberOfLines={2}>{sub}</Text>
        </View>
        {tag ? <Text style={styles.tag}>{tag}</Text> : null}
      </Pressable>
    );
  };

  return (
    <Screen back title="Invoice">
      <View ref={target} collapsable={false}>
        <Animated.View entering={FadeInDown.duration(260)}>
          <BlackGlass liquid style={styles.head}>
            <CategoryIcon icon={KIND_ICON[inv.kind]} size={44} tone="glass" />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={styles.headTitle} numberOfLines={2}>{res.title}</Text>
              <Text style={styles.small} numberOfLines={1}>{numberLabel(inv)} · due {shortDate(inv.due_on)}</Text>
            </View>
            <Text style={styles.amount}>{rs(inv.amount)}</Text>
          </BlackGlass>
        </Animated.View>

        <BlackGlass liquid style={[styles.note, { marginTop: space.md }]}>
          {named && !res.duplicate ? <CircleCheck size={18} color={dark.pos} /> : <Info size={18} color={GLASS_INK2} />}
          <Text style={[styles.title, { flex: 1, fontSize: 13.5, lineHeight: 19 }]}>{message}</Text>
        </BlackGlass>

        {error ? (
          <BlackGlass liquid style={[styles.note, { marginTop: space.md }]}><AlertTriangle size={18} color={dark.warn} /><Text style={[styles.title, { flex: 1 }]}>{error}</Text></BlackGlass>
        ) : null}

        {!res.duplicate ? (
          <BlackGlass liquid style={{ marginTop: space.md, paddingVertical: space.xs }}>
            {res.candidates.map((c) => option(c.id, `${rs(c.amount)} · ${shortDate(c.date)}`, [c.category, c.notes].filter(Boolean).join(' · '),
              c.has_document ? 'Has invoice' : c.reason === 'invoice_no' ? 'Number matches' : 'Same amount', c.has_document))}
            {option('new', 'Record as a new expense', `${rs(inv.amount)} in ${newCategory}`)}
            {choice === 'new' ? (
              <Pressable onPress={() => setPicking(true)} accessibilityRole="button" accessibilityLabel={`Paid on ${shortDate(paidOn)}. Change`}
                style={({ pressed }) => [styles.date, { opacity: pressed ? 0.8 : 1 }]}>
                <CalendarDays size={17} color={GLASS_INK2} />
                <Text style={[styles.small, { flex: 1 }]}>Paid on</Text>
                <Text style={styles.title}>{shortDate(paidOn)}</Text>
              </Pressable>
            ) : null}
          </BlackGlass>
        ) : null}

        <Gap h={space.xl} />
        {res.duplicate ? <Button label="Done" kind="secondary" onPress={() => router.back()} /> : (
          <View style={styles.actions}>
            <Button label="Cancel" kind="secondary" style={{ flex: 1 }} onPress={() => router.back()} disabled={saving} />
            <Button label={saving ? 'Saving…' : choice === 'new' ? 'Save & record' : 'Save & link'} style={{ flex: 2 }} loading={saving} disabled={saving} onPress={save} />
          </View>
        )}
      </View>
      {picking ? (
        <DatePicker title="Paid on" value={paidOn} blurTarget={target} max={todayIso()} onClose={() => setPicking(false)}
          onPick={(d) => { setPaidOn(d < addDays(inv.issued_on, -60) ? addDays(inv.issued_on, -60) : d); setPicking(false); }} />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  headTitle: { color: GLASS_INK, fontFamily: font.bold, fontSize: 16 },
  amount: { color: dark.neg, fontFamily: font.numMedium, fontSize: 16 },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { color: GLASS_INK, fontFamily: font.semibold, fontSize: 14 },
  small: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 12, lineHeight: 16 },
  tag: { color: GLASS_INK2, fontFamily: font.semibold, fontSize: 11 },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: GLASS_LINE },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5 },
  date: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  actions: { flexDirection: 'row', gap: space.sm },
});
