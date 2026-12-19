/**
 * Empty, loading, error and offline states, plus the global toast (with Undo) — every screen designs
 * these instead of showing a blank or a raw error.
 */
import NetInfo from '@react-native-community/netinfo';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { Button } from './primitives';
import { Text } from './Text';
import { systemNotice } from './systemNotice';
import { useTheme } from './theme';
import { space } from './tokens';

export function EmptyState({ icon, title, body, action, onAction }: { icon?: ReactNode; title: string; body?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.empty}>
      {icon}
      <Text variant="headline" align="center">{title}</Text>
      {body ? <Text variant="body" tone="ink2" align="center">{body}</Text> : null}
      {action && onAction ? <Button label={action} onPress={onAction} kind="secondary" size="md" style={{ marginTop: space.sm, alignSelf: 'center' }} /> : null}
    </View>
  );
}

export function ErrorState({ onRetry, message = 'We couldn’t load this. Check your connection and try again.' }: { onRetry?: () => void; message?: string }) {
  return <EmptyState title="Something didn’t load" body={message} action={onRetry ? 'Try again' : undefined} onAction={onRetry} />;
}

/** Pulsing placeholder — only when there is no cached data at all (plan §7.4). */
/** Placeholder in the shape of what is loading: a slow, quiet breathe (not a blink). */
export function Skeleton({ height = 16, width = '100%', radius: r = 8, style }: { height?: number | `${number}%`; width?: number | `${number}%`; radius?: number; style?: object }) {
  const p = useTheme();
  const o = useSharedValue(0.55);
  useEffect(() => { o.value = withRepeat(withTiming(0.9, { duration: 1100, easing: Easing.inOut(Easing.sin) }), -1, true); }, [o]);
  const s = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ height, width, borderRadius: r, backgroundColor: p.surface2 }, s, style]} />;
}

export function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => NetInfo.addEventListener((s) => setOnline(s.isConnected !== false && s.isInternetReachable !== false)), []);
  return online;
}

/** A connection drop shorter than this (NetInfo flickers while the radio switches) says nothing. */
const OFFLINE_GRACE_MS = 1500;

/**
 * Connection changes as Android system toasts (owner, 2026-12-20: just "You're offline" and "You're back online"):
 * they replaced the "Offline" pill that sat in the page and pushed the fixed tab layouts into scrolling. "Back online"
 * only follows a drop that was announced. Mounted once, in the tabs.
 */
export function useOfflineNotice() {
  const online = useOnline();
  const announced = useRef(false);
  useEffect(() => {
    if (online) {
      if (announced.current) { announced.current = false; systemNotice('You’re back online'); }
      return undefined;
    }
    const t = setTimeout(() => { announced.current = true; systemNotice('You’re offline'); }, OFFLINE_GRACE_MS);
    return () => clearTimeout(t);
  }, [online]);
}

// ── Toast: the Apple-style top banner lives in NotificationBanner.tsx ──
export { toast, ToastHost, useToast, type ToastTone } from './NotificationBanner';

const styles = StyleSheet.create({
  empty: { alignItems: 'center', gap: space.sm, paddingVertical: space.xxxl, paddingHorizontal: space.xl },
});
