import { Platform, ToastAndroid } from 'react-native';
import { toast } from './NotificationBanner';

/**
 * A brief, formal status line (owner, 2026-12-20: "formal Android system notification, like 'Press back again to
 * exit'"): Android's own system toast, drawn over the app, so nothing in the page moves or becomes scrollable.
 * The phone web app (/m) has no system toast and uses the floating in-app banner instead.
 */
export function systemNotice(text: string) {
  if (Platform.OS === 'android') ToastAndroid.show(text, ToastAndroid.LONG);
  else toast(text, { tone: 'info' });
}
