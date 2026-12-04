/**
 * "Refresh prices" window (owner, 2026-12-04): what to refresh (both, funds or PSX) and, when wanted, a live read of
 * every held price from its official site (PSX's company page, the fund manager's own website). Whatever the normal
 * sources leave missing or behind is read from the official sites anyway; the switch asks for every price. Formal,
 * little text, the same black glass as the rest of Me.
 */
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { haptic } from '@/lib/haptics';
import type { RefreshOptions, RefreshScope } from '@/lib/refreshPrices';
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

  return (
    <View>
      <View style={styles.box}>
        <View style={styles.line}>
          <Text style={styles.title}>Prices</Text>
          <GlassToggle<RefreshScope> value={scope} onChange={setScope} accessibilityLabel="What to refresh" options={SCOPES} />
        </View>
        <View style={[styles.line, styles.sep]}>
          <View style={styles.grow}>
            <Text style={styles.label}>Live from official sites</Text>
            <Text style={styles.note}>PSX and the fund managers’ own pages</Text>
          </View>
          <Switch value={live} onValueChange={(v) => { haptic.tick(); setLive(v); }} accessibilityLabel="Live from official sites"
            trackColor={{ false: 'rgba(255,255,255,0.16)', true: p.accentOnDark }} thumbColor={live ? p.accentOnDarkInk : '#C9CCC8'} />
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
});
