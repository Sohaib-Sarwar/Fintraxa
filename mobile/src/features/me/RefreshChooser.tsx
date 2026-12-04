/**
 * "Refresh prices" window (owner, 2026-12-04): what to refresh (both, funds or PSX) and, when wanted, a live read of
 * every held price from its official site (PSX's company page, the fund manager's own website). Whatever the normal
 * sources leave missing or behind is read from the official sites anyway; the switch asks for every price. Below it,
 * today's AI reads against the daily limit, and a note when Google's own limit stopped the last one. Formal, little
 * text, the same black glass as the rest of Me.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { StyleSheet, Switch, View } from 'react-native';
import { haptic } from '@/lib/haptics';
import { fetchAiPriceUsage, type RefreshOptions, type RefreshScope } from '@/lib/refreshPrices';
import { GLASS_INK, GLASS_INK2, GLASS_LINE } from '@/ui/BlackGlass';
import { GlassToggle } from '@/ui/GlassToggle';
import { Button, Gap } from '@/ui/primitives';
import { Text } from '@/ui/Text';
import { useTheme } from '@/ui/theme';
import { font, space } from '@/ui/tokens';

const SCOPES: { value: RefreshScope; label: string }[] = [
  { value: 'all', label: 'Both' }, { value: 'funds', label: 'Funds' }, { value: 'psx', label: 'PSX' },
];

export function RefreshChooser({ initial, onStart }: { initial: RefreshOptions; onStart: (o: RefreshOptions) => void }) {
  const p = useTheme();
  const [scope, setScope] = useState<RefreshScope>(initial.scope);
  const [live, setLive] = useState(initial.live);
  const usage = useQuery({ queryKey: ['ai-price-usage'], queryFn: () => fetchAiPriceUsage(), staleTime: 30_000 });
  const used = usage.data?.used ?? 0; const limit = usage.data?.limit ?? 20;
  const left = Math.max(0, limit - used);

  return (
    <View>
      <View style={styles.box}>
        <View style={styles.line}>
          <Text style={styles.title}>Prices</Text>
          <GlassToggle<RefreshScope> value={scope} onChange={setScope} accessibilityLabel="What to refresh" options={SCOPES} />
        </View>
        <View style={[styles.line, styles.sep]}>
          <View style={styles.grow}>
            <Text style={styles.label}>AI live read</Text>
            <Text style={styles.note}>Every price, from official sites</Text>
          </View>
          <Switch value={live} onValueChange={(v) => { haptic.tick(); setLive(v); }} accessibilityLabel="AI live read"
            trackColor={{ false: 'rgba(255,255,255,0.16)', true: p.accentOnDark }} thumbColor={live ? p.accentOnDarkInk : '#C9CCC8'} />
        </View>
        <View style={[styles.usage, styles.sep]} accessible accessibilityLabel={`AI reads today: ${used} of ${limit}`}>
          <View style={styles.usageTop}>
            <Text style={styles.label}>AI reads today</Text>
            <Text style={styles.count}>{usage.isLoading ? '–' : used}<Text style={styles.of}> / {limit}</Text></Text>
          </View>
          <View style={styles.track}><View style={[styles.fill, { width: `${Math.min(100, (used / limit) * 100)}%`, backgroundColor: left ? p.accentOnDark : p.warn }]} /></View>
          <Text style={[styles.note, !left && { color: p.warn }]}>{left ? `${left} left · resets at midnight` : 'Used up · resets at midnight'}</Text>
          {usage.data?.googleBusy ? <Text style={[styles.note, { color: p.warn }]}>Google is at its limit · back after 1 PM</Text> : null}
        </View>
      </View>
      <Gap h={space.lg} />
      <Button label="Refresh" onPress={() => onStart({ scope, live })} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.045)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.10)', paddingHorizontal: 14 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: GLASS_LINE },
  grow: { flex: 1, gap: 2 },
  title: { flex: 1, color: GLASS_INK, fontFamily: font.medium, fontSize: 14.5 },
  label: { color: GLASS_INK, fontFamily: font.medium, fontSize: 14.5 },
  note: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 12 },
  usage: { paddingVertical: 14, gap: 8 },
  usageTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  count: { color: GLASS_INK, fontFamily: font.medium, fontSize: 15, fontVariant: ['tabular-nums'] },
  of: { color: GLASS_INK2, fontFamily: font.regular, fontSize: 13 },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.10)', overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
});
