/**
 * The receipt for every record — income / expense, savings profit, stock trades, dividends, fund entries — laid out
 * like a bank's transaction slip (owner, 2026-11-28: "see how bank receipts work, add the Fintraxa logo, remove the
 * extra spaces, download as shown on screen"):
 *   brand bar (Fintraxa mark and name, "Receipt")
 *   what it was: logo, name, the amount big, a status line with a tick
 *   a perforation with side notches
 *   the details as label / value rows, the total marked (owner, 2026-12-05: no reference / "computer-generated" footer);
 *   a "Note" row gets its own full-width block at the end, like the remarks box of a formal receipt.
 *   An expense (`negative`) shows its amount in dark red.
 * The slip is as tall as its content (no stretching), on a solid face so the saved image matches the screen.
 * Stock trades, dividends and fund entries keep the earlier black-glass look (`classic`, ClassicReceipt.tsx — owner,
 * 2026-11-28: "undo the app receipt format for stocks, divs, funds"), with the same Download.
 * `ReceiptScreen` puts it on a screen with a download button at the top right; Download saves exactly this view
 * (with a thin margin in the screen colour) — lib/saveImage.
 */
import { router } from 'expo-router';
import { BlurTargetView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { haptic } from '@/lib/haptics';
import { SAVED_TO, saveViewAsImage } from '@/lib/saveImage';
import { GLASS_INK, GLASS_INK2, GLASS_LINE } from './BlackGlass';
import { EmptyState, Skeleton, toast } from './feedback';
import { CircleCheck, Download, FileText, ReceiptText } from './icons';
import { ClassicReceipt } from './ClassicReceipt';
import { CaptureSafe } from './Logos';
import { CircleButton } from './primitives';
import { Screen } from './Screen';
import { GlassSheet } from './GlassSheet';
import { Text } from './Text';
import { useTheme } from './theme';
import { dark, font, space } from './tokens';

export { receiptDate, receiptFileName } from './receiptFormat';

export type ReceiptRow = { label: string; value: string; strong?: boolean };

const MARK = require('../../assets/mark.png');
const NOTCH = 18;

export type ReceiptProps = {
  icon: ReactNode; title: string; subtitle?: string; amount: string; positive?: boolean; negative?: boolean; status?: string;
  rows: ReceiptRow[];
  /**
   * The formal look, same as the web receipt (owner, 2026-12-10: fund receipts "like the web, without the Fintraxa
   * logo"): name only in the brand bar, "TRANSACTION RECEIPT", the status as a small uppercase caption above a smaller
   * amount, a plain rule instead of the ticket notches, squarer corners.
   */
  formal?: boolean;
};

/** An expense's amount (owner, 2026-12-05: "expense in dark red"); the same red as the web receipt. */
export const EXPENSE_RED = '#D32F2F';
const isNote = (r: ReceiptRow) => /^notes?$/i.test(r.label);

export function Receipt({ icon, title, subtitle, amount, positive, negative, status, rows, formal = false }: ReceiptProps) {
  const p = useTheme();
  const filled = rows.filter((r) => r.value !== '' && r.value !== null && r.value !== undefined);
  const shown = filled.filter((r) => !isNote(r));
  const notes = filled.filter(isNote);
  return (
    <CaptureSafe.Provider value>
      <View style={[styles.slip, formal && styles.slipFormal]}>
        <LinearGradient colors={['#151517', '#0C0C0D']} start={{ x: 0, y: 0 }} end={{ x: 0.4, y: 1 }} style={StyleSheet.absoluteFill} />

        <View style={styles.brand}>
          {formal ? null : <Image source={MARK} style={styles.mark} resizeMode="contain" accessibilityIgnoresInvertColors />}
          <Text style={styles.brandName}>Fintraxa</Text>
          <Text style={styles.brandTag}>{formal ? 'TRANSACTION RECEIPT' : 'RECEIPT'}</Text>
        </View>

        <View style={styles.hero}>
          {icon}
          <Text style={styles.title} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text> : null}
          {formal && status ? <Text style={styles.caption} numberOfLines={1}>{status.toUpperCase()}</Text> : null}
          <Text style={[styles.amount, formal && styles.amountFormal, { color: positive ? dark.pos : negative ? EXPENSE_RED : GLASS_INK }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{amount}</Text>
          {!formal && status ? (
            <View style={styles.status}>
              <CircleCheck size={14} color={positive ? dark.pos : GLASS_INK2} strokeWidth={2.2} />
              <Text style={styles.statusText} numberOfLines={1}>{status}</Text>
            </View>
          ) : null}
        </View>

        {formal ? <View style={styles.rule} /> : (
          <View style={styles.perforation}>
            <View style={[styles.notch, { left: -NOTCH / 2, backgroundColor: p.bg }]} />
            <View style={styles.dashes}>{Array.from({ length: 26 }, (_, i) => <View key={i} style={styles.dash} />)}</View>
            <View style={[styles.notch, { right: -NOTCH / 2, backgroundColor: p.bg }]} />
          </View>
        )}

        <View style={styles.details}>
          {shown.map((r, i) => (
            <View key={r.label} style={[styles.row, i > 0 && styles.rowSep, r.strong && styles.rowStrong]}
              accessible accessibilityLabel={`${r.label}: ${r.value}`}>
              <Text style={[styles.label, r.strong && styles.labelStrong]} numberOfLines={2}>{r.label}</Text>
              <Text style={[styles.value, r.strong && styles.valueStrong]} numberOfLines={2}>{r.value}</Text>
            </View>
          ))}
        </View>
        {notes.map((r) => (
          <View key={r.label} style={styles.noteBox} accessible accessibilityLabel={`${r.label}: ${r.value}`}>
            <Text style={styles.noteLabel}>{r.label.toUpperCase()}</Text>
            <Text style={styles.noteText} selectable>{r.value}</Text>
          </View>
        ))}
      </View>
    </CaptureSafe.Provider>
  );
}

/**
 * A receipt screen: back, "Receipt", a download button at the top right, the slip. Loading and not-found states
 * too, so every receipt behaves the same. `file`: the downloaded image's name (receiptFileName).
 */
export function ReceiptScreen({ receipt, file, loading, missing, classic = false, formal = false, invoice }: {
  receipt: ReceiptProps | null; file: string; loading?: boolean; missing?: { title: string; body: string };
  /** The earlier full-screen black-glass look (stock trades, dividends, fund entries — owner, 2026-11-28). */
  classic?: boolean;
  /** The formal slip (see `ReceiptProps.formal`). */
  formal?: boolean;
  /**
   * An official invoice linked to this record (owner, 2026-12-10): Download then asks "Receipt" or "Official
   * invoice" in a bottom sheet. `save` stores the PDF and says whether it was saved.
   */
  invoice?: { title: string; sub: string; save: () => Promise<'saved' | 'cancelled'> } | null;
}) {
  const p = useTheme();
  const insets = useSafeAreaInsets();
  const shot = useRef<ComponentRef<typeof View>>(null);
  const blur = useRef<ComponentRef<typeof View>>(null);   // what the download sheet's glass blurs
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);

  const saveInvoice = async () => {
    if (busy || !invoice) return;
    setBusy(true);
    try {
      const r = await invoice.save();
      setChoosing(false);
      if (r === 'saved') { haptic.success(); toast(`${invoice.title} saved`); }
    } catch (e) {
      console.warn('[receipt] invoice download failed', e);
      toast('Could not save the invoice. Try again.', { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    if (busy || !receipt) return;
    if (invoice && !choosing) { haptic.tick(); setChoosing(true); return; }
    setChoosing(false);
    setBusy(true);
    try {
      const r = await saveViewAsImage(shot.current, file);
      if (r === 'denied') toast('Allow Fintraxa to save photos to download receipts.', { tone: 'info' });
      else { haptic.success(); toast(`Receipt saved to ${SAVED_TO}`); }
    } catch (e) {
      console.warn('[receipt] download failed', e);
      toast('Could not save the receipt. Try again.', { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const right = receipt ? <CircleButton icon={Download} label={invoice ? 'Download' : 'Download receipt'} onPress={download} active={busy} /> : undefined;
  // Download choice (owner, 2026-12-10: minimal, Apple dark glass from the bottom): two rows, no extra text.
  const sheet = invoice && choosing ? (
    <GlassSheet blurTarget={blur} smoky onClose={() => setChoosing(false)} maxHeight={0.4}>
      <SheetChoice icon={<ReceiptText size={20} color={GLASS_INK} />} title="Receipt" onPress={download} disabled={busy} />
      <SheetChoice icon={<FileText size={20} color={GLASS_INK} />} title="Official invoice" onPress={saveInvoice} disabled={busy} busy={busy} />
    </GlassSheet>
  ) : null;
  // The page sits in a blur target so the sheet's glass frosts it (GlassSheet is drawn over the page, not a Modal).
  const page = (content: ReactNode) => (
    <View style={styles.root}>
      <BlurTargetView ref={blur} style={styles.root}>{content}</BlurTargetView>
      {sheet}
    </View>
  );
  if (!receipt) {
    return (
      <Screen back title="Receipt">
        {loading ? <Skeleton height={460} radius={24} /> : (
          <EmptyState title={missing?.title ?? 'Not found'} body={missing?.body ?? 'It may have been deleted.'} action="Go back" onAction={() => router.back()} />
        )}
      </Screen>
    );
  }
  if (classic) {
    return page(
      <Screen back title="Receipt" right={right} scroll={false}>
        <View style={{ flex: 1, paddingBottom: insets.bottom + space.md }}>
          {/* What Download saves: the card as shown, on a thin margin of the screen colour. */}
          <View ref={shot} collapsable={false} style={[styles.shot, styles.shotFill, { backgroundColor: p.bg }]}>
            <ClassicReceipt fill {...receipt} />
          </View>
        </View>
      </Screen>,
    );
  }
  return page(
    <Screen back title="Receipt" right={right} bottomSpace={space.lg}>
      {/* What Download saves: the slip on a thin margin of the screen colour. */}
      <View ref={shot} collapsable={false} style={[styles.shot, { backgroundColor: p.bg }]}>
        <Receipt {...receipt} formal={formal || receipt.formal} />
      </View>
    </Screen>,
  );
}

/** One row of the download sheet: a glass tile with an icon and a name. */
function SheetChoice({ icon, title, onPress, disabled, busy }: { icon: ReactNode; title: string; onPress: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={`Download ${title.toLowerCase()}`} accessibilityState={{ disabled, busy }}
      style={({ pressed }) => [styles.choice, { opacity: disabled && !busy ? 0.5 : pressed ? 0.7 : 1 }]}>
      {icon}
      <Text style={styles.choiceText} numberOfLines={1}>{title}</Text>
      {busy ? <ActivityIndicator color={GLASS_INK2} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 54, paddingHorizontal: 18, borderRadius: 16, marginBottom: space.sm,
    backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.10)' },
  choiceText: { flex: 1, color: GLASS_INK, fontFamily: font.semibold, fontSize: 16, letterSpacing: -0.2 },
  shot: { marginHorizontal: -space.sm, padding: space.sm },
  shotFill: { flex: 1 },
  slip: { borderRadius: 24, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: '#0E0E10' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: GLASS_LINE },
  mark: { width: 26, height: 26 },
  brandName: { flex: 1, color: GLASS_INK, fontFamily: font.bold, fontSize: 15, letterSpacing: -0.2 },
  brandTag: { color: GLASS_INK2, fontFamily: font.semibold, fontSize: 11, letterSpacing: 1.2 },
  hero: { alignItems: 'center', gap: 4, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.md },
  title: { color: GLASS_INK, fontFamily: font.bold, fontSize: 16, lineHeight: 21, textAlign: 'center', marginTop: 6, maxWidth: '100%' },
  subtitle: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 12, lineHeight: 16, textAlign: 'center', maxWidth: '92%' },
  amount: { fontFamily: font.numHeavy, fontSize: 32, lineHeight: 39, letterSpacing: -0.8, marginTop: 4, maxWidth: '100%' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%', marginTop: 2, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.07)' },
  statusText: { color: GLASS_INK2, fontFamily: font.semibold, fontSize: 11.5, flexShrink: 1 },
  perforation: { height: NOTCH, justifyContent: 'center' },
  slipFormal: { borderRadius: 14 },
  caption: { color: GLASS_INK2, fontFamily: font.semibold, fontSize: 10.5, letterSpacing: 1, marginTop: space.sm, maxWidth: '100%' },
  amountFormal: { fontFamily: font.numMedium, fontSize: 26, lineHeight: 32, letterSpacing: -0.4, marginTop: 2 },
  rule: { marginHorizontal: space.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: GLASS_LINE },
  notch: { position: 'absolute', top: 0, width: NOTCH, height: NOTCH, borderRadius: NOTCH / 2 },
  dashes: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: NOTCH, overflow: 'hidden' },
  dash: { width: 6, height: 1.5, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.18)' },
  details: { paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.md },
  noteBox: { marginHorizontal: space.lg, marginBottom: space.lg, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.045)', borderWidth: StyleSheet.hairlineWidth, borderColor: GLASS_LINE, gap: 5 },
  noteLabel: { color: GLASS_INK2, fontFamily: font.semibold, fontSize: 10.5, letterSpacing: 1 },
  noteText: { color: GLASS_INK, fontFamily: font.regular, fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md, minHeight: 38, paddingVertical: 7 },
  rowSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: GLASS_LINE },
  rowStrong: { borderTopColor: 'rgba(255,255,255,0.2)' },
  label: { flexShrink: 1, maxWidth: '50%', color: GLASS_INK2, fontFamily: font.medium, fontSize: 13, lineHeight: 17 },
  labelStrong: { color: GLASS_INK, fontFamily: font.semibold },
  value: { flex: 1, color: GLASS_INK, fontFamily: font.semibold, fontSize: 13.5, lineHeight: 18, textAlign: 'right' },
  valueStrong: { fontFamily: font.numBold, fontSize: 15, lineHeight: 20 },
});
