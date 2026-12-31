/**
 * UBL too since 2026-12-30: its site answers only inside Pakistan, where the phone is and our servers are not.
 *
 * Reads a fund manager's price page in a hidden, 1-pixel web view (owner 2026-12-04: MCB's latest NAV on every
 * refresh). mcbfunds.com shows a Cloudflare "Just a moment" page to every server and script; a phone's own browser
 * gets the page like a person does. Nothing is shown and nothing is bypassed: the page loads with the system web view's
 * normal settings, and if the site asks for a human check the read just ends empty (the server's other sources stay).
 * When the price table is on screen, its tables and text are copied and handed back once; the server finds the held
 * funds in them and checks every figure (supabase/functions/refresh-prices/phonePage.js).
 */
import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type { ManagerPage } from '@/lib/refreshPrices';

const WAIT_MS = 25_000;

// Runs in the page as it opens and again after each load (UBL's pictures and scripts take ~10 s; its table is there
// much sooner): waits until the page's text has arrived and a dated price list is on the page, then posts one copy back.
const COLLECT = `(function () {
  var tries = 0;
  function cells(t) {
    return Array.prototype.slice.call(t.rows, 0, 400).map(function (r) {
      return Array.prototype.slice.call(r.cells, 0, 16).map(function (c) { return (c.innerText || '').trim().slice(0, 120); });
    });
  }
  function tick() {
    tries += 1;
    var text = document.body ? (document.body.innerText || '') : '';
    var blocked = /just a moment|verify you are human|attention required/i.test(document.title + ' ' + text.slice(0, 300));
    var dated = /\\b\\d{1,2}[-\\/ ](\\d{1,2}|[A-Za-z]{3,9})[-\\/ ,]+\\d{2,4}\\b/.test(text);
    if (document.readyState !== 'loading' && !blocked && dated && /nav|redemption price/i.test(text)) {
      var tables = Array.prototype.slice.call(document.querySelectorAll('table'), 0, 40).map(cells);
      window.ReactNativeWebView.postMessage(JSON.stringify({ url: location.href, title: document.title, tables: tables, text: text.slice(0, 150000) }));
      return;
    }
    if (tries < 60) setTimeout(tick, 400);
  }
  tick();
})(); true;`;

/** Mount while a read is wanted; `onDone` is called exactly once: the page copy, `error` when it could not be read, or null (no web view). */
export function ManagerPageReader({ url, onDone }: { url: string; onDone: (page: ManagerPage | null) => void }) {
  const done = useRef(false);
  const finish = (page: ManagerPage | null) => { if (!done.current) { done.current = true; onDone(page); } };
  useEffect(() => {
    if (Platform.OS === 'web') { finish(null); return undefined; }
    const t = setTimeout(() => finish({ url, error: 'No price table within 25 s.' }), WAIT_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (Platform.OS === 'web') return null;

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const page = JSON.parse(e.nativeEvent.data) as ManagerPage;
      finish(typeof page?.url === 'string' ? page : null);
    } catch { finish(null); }
  };
  return (
    <View pointerEvents="none" style={styles.hidden} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView source={{ uri: url }} injectedJavaScriptBeforeContentLoaded={COLLECT} injectedJavaScript={COLLECT} onMessage={onMessage} onError={(e) => finish({ url, error: e.nativeEvent.description || 'The page did not open.' })}
        javaScriptEnabled domStorageEnabled sharedCookiesEnabled setSupportMultipleWindows={false} style={styles.hidden} />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, left: -10, top: -10 },
});
