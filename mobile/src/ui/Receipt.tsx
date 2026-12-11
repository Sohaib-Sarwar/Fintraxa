/**
 * The one receipt for every record — PSX trades, dividends, fund entries, income / expense, savings profit — on black
 * (owner, 2026-12-11: "use the black receipts for all receipts; organise the info so the user can read and analyse it;
 * in preview don't show the Fintraxa logo, show it when I download, no extra text"):
 *   logo in a squircle (ui/Squircle.tsx), name, the amount big (green money in, red expense), one status pill
 *   a dashed tear line
 *   the details in groups (features/receipts/sections.ts): what was traded, the charges / deductions with a value,
 *   then the date and the net, which closes the receipt in bold. A "Note" row gets its own box at the end.
 * The card is as tall as its content (a long PSX receipt scrolls with the page), so the screen and the saved image
 * are the same card. Download saves a twin of it drawn exactly behind it with the Fintraxa mark added at the foot,
 * clipped to the card's shape, so the brand is on the image and never on the screen. The card is solid (no
 * translucent glass) so the twin never shows through. lib/saveImage.
 */
import { router } from 'expo-router';
import { BlurTargetView } from 'expo-blur';
import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ReceiptRow, ReceiptSection } from '@/features/receipts/sections';
import { haptic } from '@/lib/haptics';
import { SAVED_TO, saveViewAsImage } from '@/lib/saveImage';
import { GLASS_INK, GLASS_INK2, GLASS_LINE } from './BlackGlass';
import { EmptyState, Skeleton, toast } from './feedback';
import { Download, FileText, ReceiptText } from './icons';
import { CaptureSafe } from './Logos';
import { CircleButton } from './primitives';
import { Screen } from './Screen';
import { GlassSheet } from './GlassSheet';
import { Squircle } from './Squircle';
import { Text } from './Text';
import { useTheme } from './theme';
import { dark, font, space } from './tokens';

export { receiptDate, receiptFileName } from './receiptFormat';
export type { ReceiptRow, ReceiptSection };

const MARK = require('../../assets/mark.png');
/** The card's face: solid, so a logo's squircle frame (matte) and the download twin match it exactly. */
export const RECEIPT_BG = '#0D0D0F';
/** An expense's amount (owner, 2026-12-05: "expense in dark red"). */
export const EXPENSE_RED = '#D32F2F';   // the app's dark red, same as the web receipt
export const LOGO_SIZE = 56;

export type ReceiptProps = {
  icon: ReactNode; title: string; subtitle?: string; amount: string; positive?: boolean; negative?: boolean; status?: string;
  /** A chip beside the status pill: a small logo and a short name (a trade's broker — owner, 2026-12-11). */
  tag?: { icon: ReactNode; text: string };
  /** Groups of rows; `rows` is one group. */
  sections?: ReceiptSection[]; rows?: ReceiptRow[];
};

/** A receipt's logo: a full-bleed square logo (`shape="square"`) inside the squircle, matted to the card. */
export function ReceiptLogo({ children, size = LOGO_SIZE }: { children: ReactNode; size?: number }) {
  return <Squircle size={size} matte={RECEIPT_BG}>{children}</Squircle>;
}

const isNote = (r: ReceiptRow) => /^notes?$/i.test(r.label);
const filled = (r: ReceiptRow) => r.value !== '' && r.value !== null && r.value !== undefined;

export function ReceiptCard({ icon, title, subtitle, amount, positive, negative, status, tag, sections, rows, brand = false }: ReceiptProps & {
  /** The Fintraxa mark at the foot (the downloaded image only). */
  brand?: boolean;
}) {
  const groups = (sections ?? [{ rows: rows ?? [] }])
    .map((s) => ({ ...s, rows: s.rows.filter(filled).filter((r) => !isNote(r)) }))
    .filter((s) => s.rows.length);
  const notes = (sections ?? [{ rows: rows ?? [] }]).flatMap((s) => s.rows).filter(filled).filter(isNote);

  const body = (
    <>
      {groups.map((g, gi) => (
        <View key={gi} style={[styles.group, gi > 0 && styles.groupGap]}>
          {g.title ? <Text style={styles.groupTitle}>{g.title.toUpperCase()}</Text> : null}
          {g.rows.map((r, i) => (
            <View key={r.label} style={[styles.row, (i > 0 || g.title) && styles.rowSep, r.strong && styles.rowStrong]}
              accessible accessibilityLabel={`${r.label}: ${r.value}`}>
              <Text style={[styles.label, r.strong && styles.labelStrong]} numberOfLines={2}>{r.label}</Text>
              <Text style={[styles.value, r.strong && styles.valueStrong]} numberOfLines={2}>{r.value}</Text>
            </View>
          ))}
        </View>
      ))}
      {notes.map((r) => (
        <View key={r.label} style={styles.noteBox} accessible accessibilityLabel={`${r.label}: ${r.value}`}>
          <Text style={styles.groupTitle}>{r.label.toUpperCase()}</Text>
          <Text style={styles.noteText} selectable>{r.value}</Text>
        </View>
      ))}
    </>
  );

  return (
    <CaptureSafe.Provider value>
      <View style={styles.card}>
        <View style={styles.hero}>
          {icon}
          <Text style={styles.title} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text> : null}
          <Text style={[styles.amount, { color: positive ? dark.pos : negative ? EXPENSE_RED : GLASS_INK }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{amount}</Text>
          {status || tag ? (
            <View style={styles.pills}>
              {status ? <View style={styles.status}><Text style={styles.statusText} numberOfLines={1}>{status}</Text></View> : null}
              {tag ? <View style={[styles.status, styles.tag]}>{tag.icon}<Text style={styles.statusText} numberOfLines={1}>{tag.text}</Text></View> : null}
            </View>
          ) : null}
        </View>

        <View style={styles.tear}>{Array.from({ length: 30 }, (_, i) => <View key={i} style={styles.dash} />)}</View>

        {body}

        {brand ? (
          <View style={styles.brand}>
            <Image source={MARK} style={styles.mark} resizeMode="contain" accessibilityIgnoresInvertColors />
            <Text style={styles.brandName}>Fintraxa</Text>
          </View>
        ) : null}
      </View>
    </CaptureSafe.Provider>
  );
}

/**
 * A receipt screen: back, "Receipt", a download button at the top right, the card. Loading and not-found states
 * too, so every receipt behaves the same. `file`: the downloaded image's name (receiptFileName).
 */
export function ReceiptScreen({ receipt, file, loading, missing, invoice }: {
  receipt: ReceiptProps | null; file: string; loading?: boolean; missing?: { title: string; body: string };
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

  if (!receipt) {
    return (
      <Screen back title="Receipt">
        {loading ? <Skeleton height={460} radius={24} /> : (
          <EmptyState title={missing?.title ?? 'Not found'} body={missing?.body ?? 'It may have been deleted.'} action="Go back" onAction={() => router.back()} />
        )}
      </Screen>
    );
  }
  // The page sits in a blur target so the sheet's glass frosts it (GlassSheet is drawn over the page, not a Modal).
  return (
    <View style={styles.flex}>
      <BlurTargetView ref={blur} style={styles.flex}>
        <Screen back title="Receipt" right={right} bottomSpace={insets.bottom + space.lg}>
          {/* Clipped to the card's shape: the twin behind it (taller by the brand) never shows. */}
          <View style={styles.clip}>
            {/* What Download saves: the card again with the Fintraxa mark, on a margin of the screen colour. */}
            <View style={styles.twin} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              <View ref={shot} collapsable={false} style={[styles.shot, { backgroundColor: p.bg }]}>
                <ReceiptCard {...receipt} brand />
              </View>
            </View>
            <ReceiptCard {...receipt} />
          </View>
        </Screen>
      </BlurTargetView>
      {sheet}
    </View>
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
  flex: { flex: 1 },
  clip: { overflow: 'hidden', borderRadius: 28 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 54, paddingHorizontal: 18, borderRadius: 16, marginBottom: space.sm,
    backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.10)' },
  choiceText: { flex: 1, color: GLASS_INK, fontFamily: font.semibold, fontSize: 16, letterSpacing: -0.2 },
  // The shot's margin sits outside the clip, so its card lines up exactly with the one on screen.
  twin: { position: 'absolute', top: -space.md, left: -space.md, right: -space.md },
  shot: { padding: space.md },
  card: { borderRadius: 28, overflow: 'hidden', backgroundColor: RECEIPT_BG, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: space.xl, paddingTop: space.xl, paddingBottom: space.lg },
  hero: { alignItems: 'center', gap: 4 },
  title: { color: GLASS_INK, fontFamily: font.bold, fontSize: 17, lineHeight: 22, textAlign: 'center', marginTop: space.sm, maxWidth: '100%' },
  subtitle: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 12.5, lineHeight: 16, textAlign: 'center', maxWidth: '92%' },
  amount: { fontFamily: font.numHeavy, fontSize: 34, lineHeight: 41, letterSpacing: -0.8, marginTop: space.sm, maxWidth: '100%' },
  pills: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 2, maxWidth: '100%' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 4, flexShrink: 1 },
  status: { maxWidth: '100%', paddingHorizontal: 11, paddingVertical: 4, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.08)' },
  statusText: { color: GLASS_INK2, fontFamily: font.semibold, fontSize: 11.5 },
  tear: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.lg, marginBottom: space.sm, overflow: 'hidden' },
  dash: { width: 6, height: 1.5, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.16)' },
  group: { paddingVertical: space.xs },
  groupGap: { marginTop: space.md },
  groupTitle: { color: GLASS_INK2, fontFamily: font.semibold, fontSize: 10.5, letterSpacing: 1.1, marginBottom: 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md, minHeight: 38, paddingVertical: 6 },
  rowSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: GLASS_LINE },
  rowStrong: { borderTopColor: 'rgba(255,255,255,0.22)', minHeight: 46 },
  label: { flexShrink: 1, maxWidth: '55%', color: GLASS_INK2, fontFamily: font.medium, fontSize: 13.5, lineHeight: 18 },
  labelStrong: { color: GLASS_INK, fontFamily: font.semibold, fontSize: 14 },
  value: { flex: 1, color: GLASS_INK, fontFamily: font.numMedium, fontSize: 14, lineHeight: 19, textAlign: 'right' },
  valueStrong: { fontFamily: font.numBold, fontSize: 17, lineHeight: 22 },
  noteBox: { marginTop: space.md, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.045)', gap: 5 },
  noteText: { color: GLASS_INK, fontFamily: font.regular, fontSize: 14, lineHeight: 20 },
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: GLASS_LINE },
  mark: { width: 20, height: 20 },
  brandName: { color: GLASS_INK, fontFamily: font.bold, fontSize: 14, letterSpacing: -0.2 },
});
