/**
 * A fund's own performance on its detail page (owner, 2026-11-30): a pill under the fund's name with the latest 1-day
 * return, and a short sheet with 1D / MTD / YTD. MUFAP's published (official) figure leads; the app's own, from the
 * NAVs it holds, by MUFAP's method, fills in when MUFAP has none (src/lib/mf/fundPerformance.js). Annualized for
 * money-market and income funds, absolute for equity funds.
 */
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { PERF_NOTES, type FundPerformance, type PerfRow } from '@/data/engines';
import { shortDate } from '@/lib/dates';
import { GLASS_INK, GLASS_INK2, GLASS_LINE } from '@/ui/BlackGlass';
import { GlassToggle } from '@/ui/GlassToggle';
import { BadgeCheck, TrendingDown, TrendingUp } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';
import { dark, font, space } from '@/ui/tokens';

type Key = PerfRow['key'];
const SHORT: Record<Key, string> = { day: '1D', mtd: 'MTD', ytd: 'YTD' };

/** "+9.88%"; small absolute moves to 4 dp so a day of a cash fund is not "+0.00%". */
export const pctText = (v: number, dp = Math.abs(v) < 0.1 ? 4 : 2) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(dp)}%`;
const toneOf = (v: number | null) => (v === null || v === 0 ? GLASS_INK : v > 0 ? dark.pos : dark.neg);

/** The pill under the fund's name: the latest 1-day return, or the first period that has a figure. */
export function FundPerformancePill({ perf, onPress }: { perf: FundPerformance; onPress: () => void }) {
  const row = perf.rows.find((r) => r.value !== null);
  if (!row || row.value === null) return null;
  const Icon = row.value < 0 ? TrendingDown : TrendingUp;
  const unit = perf.basis === 'annualized' ? ' p.a.' : '';
  return (
    <Pressable onPress={onPress} accessibilityRole="button" hitSlop={8}
      accessibilityLabel={`Fund performance, ${SHORT[row.key]} ${pctText(row.value, 2)}${unit}. Open`}
      style={({ pressed }) => [styles.pill, { opacity: pressed ? 0.75 : 1 }]}>
      <Icon size={13} color={toneOf(row.value)} strokeWidth={2.4} />
      <Text style={[styles.pillValue, { color: toneOf(row.value) }]} numberOfLines={1}>{pctText(row.value, 2)}{unit}</Text>
      <Text style={styles.pillLabel}>{SHORT[row.key]}</Text>
    </Pressable>
  );
}

export function FundPerformanceSheet({ perf, open, onClose, name, category, logo }: {
  perf: FundPerformance | null; open: boolean; onClose: () => void; name: string; category: string | null; logo?: ReactNode;
}) {
  // Opens on the period the pill shows; a pick lasts until the sheet closes.
  const [picked, setPicked] = useState<Key | null>(null);
  const key = picked ?? perf?.rows.find((r) => r.value !== null)?.key ?? 'day';
  const row = perf?.rows.find((r) => r.key === key) ?? null;
  const ann = perf?.basis === 'annualized';
  const close = () => { setPicked(null); onClose(); };
  return (
    <Sheet open={open && !!perf} onClose={close} maxHeight={0.8}>
      {perf && row ? (
        <View style={styles.body}>
          <View style={styles.head}>
            {logo}
            <View style={styles.headText}>
              <Text style={styles.name} numberOfLines={2}>{name}</Text>
              <Text style={styles.sub} numberOfLines={1}>{category ?? 'Mutual fund'}</Text>
            </View>
          </View>
          <View style={styles.toggle}>
            <GlassToggle<Key> value={key} onChange={setPicked} accessibilityLabel="Return period"
              options={(['day', 'mtd', 'ytd'] as Key[]).map((k) => ({ value: k, label: SHORT[k] }))} />
          </View>
          <Text style={styles.caption}>{row.label}{ann ? ' · annualized' : ''}</Text>
          {row.value === null ? (
            <Text style={styles.empty}>{row.note ? PERF_NOTES[row.note] : 'No figure yet for this period.'}</Text>
          ) : (
            <>
              <Text style={[styles.big, { color: toneOf(row.value) }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                {pctText(row.value, 2)}{ann ? <Text style={styles.bigUnit}> p.a.</Text> : null}
              </Text>
              <Lines row={row} ann={ann} />
              {row.note ? <Text style={styles.note}>{PERF_NOTES[row.note]}</Text> : null}
            </>
          )}
          <Text style={styles.foot}>The fund&apos;s NAV return, not your profit.</Text>
        </View>
      ) : null}
    </Sheet>
  );
}

function Lines({ row, ann }: { row: PerfRow; ann: boolean }) {
  const lines: { label: string; value: ReactNode }[] = [];
  if (row.from && row.to) lines.push({ label: 'Period', value: `${shortDate(row.from)} → ${shortDate(row.to)} · ${row.days}d` });
  if (row.nav) {
    lines.push({ label: 'NAV', value: `${row.nav.from.toFixed(4)} → ${row.nav.to.toFixed(4)}` });
    if (ann) lines.push({ label: 'Actual return', value: <Text style={[styles.inlineValue, { color: toneOf(row.nav.absolute) }]}>{pctText(row.nav.absolute, 4)}</Text> });
  }
  lines.push({
    label: 'Source',
    value: row.source === 'mufap'
      ? <View style={styles.source}>{row.agree ? <BadgeCheck size={14} color={dark.pos} /> : null}<Text style={styles.inlineValue}>MUFAP</Text></View>
      : 'Computed from NAVs',
  });
  return (
    <View style={styles.group}>
      {lines.map((l, i) => (
        <View key={l.label} style={[styles.line, i > 0 && styles.lineSep]}>
          <Text style={styles.lineLabel} numberOfLines={1}>{l.label}</Text>
          {typeof l.value === 'string' ? <Text style={styles.lineValue} numberOfLines={1}>{l.value}</Text> : <View style={styles.lineRight}>{l.value}</View>}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', marginTop: 6, maxWidth: '100%',
    paddingHorizontal: 10, height: 26, borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.14)',
  },
  pillValue: { fontFamily: font.numBold, fontSize: 12.5, fontVariant: ['tabular-nums'], flexShrink: 1 },
  pillLabel: { color: GLASS_INK2, fontFamily: font.medium, fontSize: 11.5 },
  body: { paddingBottom: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  headText: { flex: 1, minWidth: 0 },
  name: { color: GLASS_INK, fontFamily: font.semibold, fontSize: 16, lineHeight: 21 },
  sub: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 12.5, marginTop: 2 },
  toggle: { marginTop: space.lg, alignItems: 'center' },
  caption: { color: GLASS_INK2, fontFamily: font.medium, fontSize: 12.5, marginTop: space.lg },
  big: { fontFamily: font.numBold, fontSize: 34, lineHeight: 44, letterSpacing: -0.8, marginTop: 2, marginBottom: space.md, fontVariant: ['tabular-nums'] },
  bigUnit: { color: GLASS_INK2, fontFamily: font.medium, fontSize: 15, letterSpacing: 0 },
  empty: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 14, marginTop: space.sm, marginBottom: space.md },
  group: { borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.10)', paddingHorizontal: 14 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingVertical: 10 },
  lineSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: GLASS_LINE },
  lineLabel: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 13.5, flexShrink: 0 },
  lineRight: { flex: 1, alignItems: 'flex-end', minWidth: 0 },
  lineValue: { flex: 1, minWidth: 0, textAlign: 'right', color: GLASS_INK, fontFamily: font.medium, fontSize: 13.5, fontVariant: ['tabular-nums'] },
  inlineValue: { color: GLASS_INK, fontFamily: font.medium, fontSize: 13.5, fontVariant: ['tabular-nums'] },
  source: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  note: { color: dark.warn, fontFamily: font.regular, fontSize: 12.5, marginTop: space.sm, marginLeft: 4 },
  foot: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 11.5, marginTop: space.md, marginLeft: 4 },
});
