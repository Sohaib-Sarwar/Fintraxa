/**
 * A fund's own performance on its detail page (owner, 2026-11-30): a small pill under the fund's name with the
 * latest day's return, and a bottom sheet with Today / MTD / YTD. Figures are computed from the NAVs the app already
 * holds (src/lib/mf/fundPerformance.js — no extra request), with MUFAP's published return beside each as a check;
 * annualized for money-market and income funds (return × 365 ÷ days, as MUFAP does), absolute for equity funds.
 */
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { PERF_NOTES, type FundPerformance, type PerfRow } from '@/data/engines';
import { shortDate } from '@/lib/dates';
import { GLASS_INK, GLASS_INK2, GLASS_LINE } from '@/ui/BlackGlass';
import { GlassToggle } from '@/ui/GlassToggle';
import { BadgeCheck, CalendarDays, CircleAlert, Globe, Info, TrendingDown, TrendingUp, type LucideIcon } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';
import { dark, font, space } from '@/ui/tokens';

type Key = PerfRow['key'];
const SHORT: Record<Key, string> = { day: 'Today', mtd: 'MTD', ytd: 'YTD' };

/** "+9.88%" (2 dp), small absolute moves to 4 dp so a day of a cash fund is not "+0.00%". */
export const pctText = (v: number, dp = Math.abs(v) < 0.1 ? 4 : 2) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(dp)}%`;
const toneOf = (v: number | null) => (v === null || v === 0 ? GLASS_INK : v > 0 ? dark.pos : dark.neg);

/** The pill under the fund's name: the latest day, or the first period that has a figure. */
export function FundPerformancePill({ perf, onPress }: { perf: FundPerformance; onPress: () => void }) {
  const row = perf.rows.find((r) => r.value !== null);
  if (!row || row.value === null) return null;
  const Icon = row.value < 0 ? TrendingDown : TrendingUp;
  const unit = perf.basis === 'annualized' ? ' p.a.' : '';
  return (
    <Pressable onPress={onPress} accessibilityRole="button" hitSlop={6}
      accessibilityLabel={`Fund performance, ${SHORT[row.key]} ${pctText(row.value, 2)}${unit}. Open`}
      style={({ pressed }) => [styles.pill, { opacity: pressed ? 0.75 : 1 }]}>
      <Icon size={13} color={toneOf(row.value)} strokeWidth={2.4} />
      <Text style={[styles.pillValue, { color: toneOf(row.value) }]}>{pctText(row.value, 2)}{unit}</Text>
      <Text style={styles.pillLabel}>{SHORT[row.key]}</Text>
    </Pressable>
  );
}

export function FundPerformanceSheet({ perf, open, onClose, name, category, logo }: {
  perf: FundPerformance | null; open: boolean; onClose: () => void; name: string; category: string | null; logo?: ReactNode;
}) {
  const [key, setKey] = useState<Key>('day');
  const row = perf?.rows.find((r) => r.key === key) ?? null;
  const ann = perf?.basis === 'annualized';
  return (
    <Sheet open={open && !!perf} onClose={onClose} maxHeight={0.8}>
      {perf && row ? (
        <View style={styles.body}>
          <View style={styles.head}>
            {logo}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.name} numberOfLines={2}>{name}</Text>
              <Text style={styles.label} numberOfLines={1}>{category ? `${category} · ` : ''}{ann ? 'annualized returns' : 'absolute returns'}</Text>
            </View>
          </View>
          <View style={styles.toggle}>
            <GlassToggle<Key> value={key} onChange={setKey} accessibilityLabel="Return period"
              options={(['day', 'mtd', 'ytd'] as Key[]).map((k) => ({ value: k, label: SHORT[k] }))} />
          </View>
          <Text style={styles.caption}>{row.label}{row.key === 'ytd' ? ' (since 1 July)' : ''}</Text>
          {row.value === null ? (
            <Text style={styles.empty}>Not enough prices yet for this period.</Text>
          ) : (
            <Text style={[styles.big, { color: toneOf(row.value) }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {pctText(row.value, 2)}{ann ? <Text style={styles.bigUnit}>  per year</Text> : null}
            </Text>
          )}
          {row.value !== null ? (
            <Text style={styles.source}>
              {row.source === 'mufap' ? `From MUFAP${perf.mufap ? ` · ${shortDate(perf.mufap.asOf)}` : ''}` : `From the fund's prices · ${shortDate(row.ours?.to ?? '')}`}
            </Text>
          ) : null}
          <Detail row={row} ann={ann} mufapAsOf={perf.mufap?.asOf ?? null} latest={perf.latest} />
          <Text style={styles.foot}>
            The fund&apos;s own NAV performance, not your profit on it.{ann ? ' Annualized = return × 365 ÷ days, as MUFAP reports money-market and income funds.' : ''}
          </Text>
        </View>
      ) : null}
    </Sheet>
  );
}

function Detail({ row, ann, mufapAsOf, latest }: { row: PerfRow; ann: boolean; mufapAsOf: string | null; latest: string | null }) {
  const w = row.ours;
  const lines: { icon: LucideIcon; label: string; value: string; tone?: string }[] = [];
  if (w) {
    lines.push({ icon: CalendarDays, label: 'Period', value: `${shortDate(w.from)} → ${shortDate(w.to)} · ${w.days} day${w.days === 1 ? '' : 's'}` });
    lines.push({ icon: Info, label: 'NAV', value: `${w.fromNav.toFixed(4)} → ${w.toNav.toFixed(4)}` });
    if (ann) lines.push({ icon: TrendingUp, label: 'Over the period', value: pctText(w.absolute), tone: toneOf(w.absolute) });
  }
  if (row.mufap !== null) {
    lines.push({ icon: Globe, label: `MUFAP${mufapAsOf ? ` · ${shortDate(mufapAsOf)}` : ''}`, value: `${pctText(row.mufap, 2)}${ann ? ' p.a.' : ''}` });
  }
  const note = row.note ? `${PERF_NOTES[row.note]}${row.note === 'stale' && latest ? ` (${shortDate(latest)})` : ''}` : null;
  return (
    <>
      {lines.length ? (
        <View style={styles.group}>
          {lines.map((l, i) => (
            <View key={l.label} style={[styles.line, i > 0 && styles.lineSep]} accessible accessibilityLabel={`${l.label}: ${l.value}`}>
              <View style={styles.iconWrap}><l.icon size={15} color={GLASS_INK2} strokeWidth={2.2} /></View>
              <Text style={styles.lineLabel} numberOfLines={1}>{l.label}</Text>
              <Text style={[styles.lineValue, l.tone ? { color: l.tone } : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{l.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {row.agree !== null ? (
        <View style={styles.check}>
          {row.agree ? <BadgeCheck size={15} color={dark.pos} /> : <CircleAlert size={15} color={dark.warn} />}
          <Text style={[styles.checkText, { color: row.agree ? dark.pos : dark.warn }]}>
            {/* Compared on MUFAP's own date (ours may be a day newer); naming it keeps two different numbers from looking contradictory. */}
            {`${row.agree ? 'Matches' : 'Differs from'} MUFAP for ${mufapAsOf ? shortDate(mufapAsOf) : 'its date'}`}
          </Text>
        </View>
      ) : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', marginTop: 6,
    paddingHorizontal: 10, height: 26, borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.14)',
  },
  pillValue: { fontFamily: font.numBold, fontSize: 12.5, fontVariant: ['tabular-nums'] },
  pillLabel: { color: GLASS_INK2, fontFamily: font.medium, fontSize: 11.5 },
  body: { paddingBottom: space.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  name: { color: GLASS_INK, fontFamily: font.semibold, fontSize: 16 },
  label: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 12.5, marginTop: 1 },
  toggle: { marginTop: space.lg, alignItems: 'center' },
  caption: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 12.5, marginTop: space.lg },
  big: { fontFamily: font.numBold, fontSize: 34, letterSpacing: -0.8, marginTop: 2, marginBottom: space.md, fontVariant: ['tabular-nums'] },
  bigUnit: { color: GLASS_INK2, fontFamily: font.medium, fontSize: 14, letterSpacing: 0 },
  source: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 12, marginTop: -space.sm, marginBottom: space.md },
  empty: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 14, marginTop: space.sm, marginBottom: space.md },
  group: { borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.10)', paddingHorizontal: 12 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 46 },
  lineSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: GLASS_LINE },
  iconWrap: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  lineLabel: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 13.5 },
  lineValue: { flex: 1, textAlign: 'right', color: GLASS_INK, fontFamily: font.medium, fontSize: 14, fontVariant: ['tabular-nums'] },
  check: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.md, marginLeft: 4 },
  checkText: { fontFamily: font.medium, fontSize: 12.5 },
  note: { color: dark.warn, fontFamily: font.regular, fontSize: 12.5, marginTop: space.sm, marginLeft: 4 },
  foot: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 11.5, lineHeight: 16, marginTop: space.md, marginLeft: 4 },
});
