/**
 * "Refresh my prices" in progress (owner, 2026-11-22: "ticks or a circular, formal animation; less text, to the point;
 * don't say what refused"). A ring fills as the steps finish; each step shows a turning arc while it runs and a
 * tick when done (amber when only part came back). Only the steps of this refresh are listed (owner 2026-12-05: "only
 * to the point"): Funds only = no Stocks row, PSX only = no Funds row, nothing held of a kind = no row for it. MCB's page
 * read on the phone is part of Funds, not a row of its own. "Official sites" (the AI read) appears only when it runs.
 * Calm timing curves, no springs; reduced motion = no spinning.
 */
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { GLASS_INK, GLASS_INK2 } from '@/ui/BlackGlass';
import { Check } from '@/ui/icons';
import { Text } from '@/ui/Text';
import { dark, font, space } from '@/ui/tokens';

import { LABEL, visibleSteps, type Progress, type State } from './refreshSteps';

export { nextProgress, startProgress, visibleSteps, type Progress } from './refreshSteps';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const RING = 76; const STROKE = 5; const R = (RING - STROKE) / 2; const C = 2 * Math.PI * R;

export function RefreshProgress({ progress, error }: { progress: Progress; error?: string | null }) {
  const keys = visibleSteps(progress);
  const finished = keys.filter((k) => ['ok', 'part', 'skip'].includes(progress[k].state)).length;
  const share = useSharedValue(0);
  useEffect(() => { share.value = withTiming(finished / keys.length, { duration: 420, easing: Easing.out(Easing.cubic) }); }, [finished, keys.length, share]);
  const arc = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - share.value) }));
  const complete = finished === keys.length;

  return (
    <View accessibilityLiveRegion="polite">
      <View style={styles.ringWrap} accessible accessibilityLabel={complete ? 'Prices refreshed' : `Refreshing, step ${Math.min(finished + 1, keys.length)} of ${keys.length}`}>
        <Svg width={RING} height={RING}>
          <Circle cx={RING / 2} cy={RING / 2} r={R} stroke="rgba(255,255,255,0.10)" strokeWidth={STROKE} fill="none" />
          <AnimatedCircle cx={RING / 2} cy={RING / 2} r={R} stroke={error ? dark.neg : dark.pos} strokeWidth={STROKE} fill="none"
            strokeDasharray={`${C} ${C}`} animatedProps={arc} strokeLinecap="round" transform={`rotate(-90 ${RING / 2} ${RING / 2})`} />
        </Svg>
        <View style={styles.ringCenter}>
          {complete ? <Tick size={30} color={dark.pos} /> : <Text style={styles.ringText}>{finished}/{keys.length}</Text>}
        </View>
      </View>

      <View style={styles.steps}>
        {keys.map((k) => (
          <View key={k} style={styles.step} accessible accessibilityLabel={`${LABEL[k]}: ${progress[k].state === 'run' ? 'in progress' : progress[k].state === 'wait' ? 'waiting' : 'done'}${progress[k].value ? `, ${progress[k].value}` : ''}`}>
            <Dot state={progress[k].state} />
            <Text style={[styles.label, progress[k].state === 'wait' && { color: GLASS_INK2 }]}>{LABEL[k]}</Text>
            <Text style={[styles.value, progress[k].state === 'part' && { color: dark.warn }]}>{progress[k].value ?? ''}</Text>
          </View>
        ))}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

/** A tick that fades and grows in once (timing, no spring). */
function Tick({ size, color }: { size: number; color: string }) {
  const v = useSharedValue(0);
  useEffect(() => { v.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) }); }, [v]);
  const style = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ scale: 0.6 + 0.4 * v.value }] }));
  return <Animated.View style={style}><Check size={size} color={color} strokeWidth={3} /></Animated.View>;
}

function Dot({ state }: { state: State }) {
  const reduce = useReducedMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (state === 'run' && !reduce) turn.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.linear }), -1, false);
    else { cancelAnimation(turn); turn.value = 0; }
  }, [state, reduce, turn]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 360}deg` }] }));

  if (state === 'ok' || state === 'part') {
    const c = state === 'ok' ? dark.pos : dark.warn;
    return <View style={[styles.dot, { backgroundColor: c }]}><Tick size={12} color="#000" /></View>;
  }
  if (state === 'run') {
    return (
      <Animated.View style={[styles.dotBox, spin]}>
        <Svg width={20} height={20}>
          <Circle cx={10} cy={10} r={8} stroke="rgba(255,255,255,0.14)" strokeWidth={2} fill="none" />
          <Circle cx={10} cy={10} r={8} stroke={GLASS_INK} strokeWidth={2} fill="none" strokeDasharray={`${Math.PI * 4} ${Math.PI * 16}`} strokeLinecap="round" />
        </Svg>
      </Animated.View>
    );
  }
  if (state === 'skip') return <View style={[styles.dotBox, styles.center]}><View style={styles.dash} /></View>;
  return <View style={[styles.dotBox, styles.ring]} />;
}

const styles = StyleSheet.create({
  ringWrap: { alignSelf: 'center', width: RING, height: RING, marginTop: space.sm, marginBottom: space.lg },
  ringCenter: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  ringText: { color: GLASS_INK, fontFamily: font.num, fontSize: 16, fontVariant: ['tabular-nums'] },
  steps: { borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.045)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.10)', paddingHorizontal: 14, paddingVertical: 4 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 46 },
  label: { flex: 1, color: GLASS_INK, fontFamily: font.medium, fontSize: 14.5 },
  value: { color: GLASS_INK2, fontFamily: font.num, fontSize: 14, fontVariant: ['tabular-nums'] },
  dot: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  dotBox: { width: 20, height: 20 },
  ring: { borderRadius: 10, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.18)' },
  center: { alignItems: 'center', justifyContent: 'center' },
  dash: { width: 9, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.3)' },
  error: { color: dark.neg, fontFamily: font.medium, fontSize: 13, textAlign: 'center', marginTop: space.md },
});
