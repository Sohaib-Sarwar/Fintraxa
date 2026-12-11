/**
 * Squircle (owner, 2026-12-11: receipts' fund, stock and dividend logos "squircle shape"): a superellipse — the
 * continuous-curve corner of an iOS app icon, not a rounded rectangle. Android cannot clip to such a curve, so the
 * child (a full-bleed square logo) is covered outside the curve by an SVG frame in the surface colour behind it
 * (`matte`), with a hairline along the curve. Same result on screen, in the web build and in a saved image
 * (react-native-view-shot draws SVG; no masking involved).
 */
import { memo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/** |x/50|^n + |y/50|^n = 1 around (50, 50): n = 5 is the iOS icon curve's close match. */
export function squirclePath(n = 5, steps = 96): string {
  const pts: string[] = [];
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * 2 * Math.PI;
    const c = Math.cos(t), s = Math.sin(t);
    const x = 50 + 50 * Math.sign(c) * Math.abs(c) ** (2 / n);
    const y = 50 + 50 * Math.sign(s) * Math.abs(s) ** (2 / n);
    pts.push(`${x.toFixed(3)} ${y.toFixed(3)}`);
  }
  return `M${pts.join('L')}Z`;
}

const CURVE = squirclePath();

export const Squircle = memo(function Squircle({ size, matte, edge = 'rgba(255,255,255,0.14)', children }: {
  size: number; matte: string; edge?: string; children: ReactNode;
}) {
  return (
    <View style={{ width: size, height: size }}>
      <View style={[StyleSheet.absoluteFill, styles.inner]}>{children}</View>
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100" pointerEvents="none">
        <Path d={`M-1 -1H101V101H-1Z${CURVE}`} fill={matte} fillRule="evenodd" />
        <Path d={CURVE} fill="none" stroke={edge} strokeWidth={100 / size} />
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({ inner: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' } });
