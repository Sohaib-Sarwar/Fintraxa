import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { createContext, memo, useContext, useState } from 'react';
import { Image as PlainImage, StyleSheet, View, type ImageSourcePropType, type ImageStyle } from 'react-native';
import { isBitmapStockLogo, stockLogoPath } from '@core/stockLogos.js';
import { env } from '@/lib/env';
import { muiToGlyph } from './categoryIcons';
import { Text } from './Text';
import { useTheme } from './theme';

const AMC = {
  atlas: require('../../assets/amc/atlas.webp'),
  mcb: require('../../assets/amc/mcb.webp'),
  meezan: require('../../assets/amc/meezan.webp'),
  nbp: require('../../assets/amc/nbp.webp'),
  ubl: require('../../assets/amc/ubl.webp'),
} as const;

/**
 * Inside a view that is saved as an image (receipts), bundled logos are drawn with React Native's Image: expo-image
 * (Glide) may hold them as hardware bitmaps, which a software capture cannot draw — the logo would be missing from the
 * saved receipt or the capture would fail. Stock logos are SVG (drawn as vectors) and stay on expo-image.
 */
export const CaptureSafe = createContext(false);

function Bundled({ source, style, fit }: { source: number; style: ImageStyle; fit: 'cover' | 'contain' }) {
  const plain = useContext(CaptureSafe);
  if (plain) return <PlainImage source={source as ImageSourcePropType} style={style} resizeMode={fit} accessibilityIgnoresInvertColors />;
  return <Image source={source} style={style} contentFit={fit} accessibilityIgnoresInvertColors />;
}

/**
 * Logo shape: a circle in lists (default), or a plain full-bleed square (`square`) for a frame drawn around it —
 * receipts put it in a squircle (ui/Squircle.tsx, owner 2026-12-11).
 */
export type LogoShape = 'circle' | 'square';
const radius = (size: number, shape: LogoShape = 'circle') => (shape === 'square' ? 0 : size / 2);

/** Letters on a soft tile whose hue comes from the name, so the same company always looks the same. */
function Initials({ text, size, shape }: { text: string; size: number; shape?: LogoShape }) {
  const p = useTheme();
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const bg = p.mode === 'dark' ? `hsl(${h}, 32%, 22%)` : `hsl(${h}, 55%, 90%)`;
  const fg = p.mode === 'dark' ? `hsl(${h}, 70%, 82%)` : `hsl(${h}, 45%, 30%)`;
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: radius(size, shape), backgroundColor: bg }]}>
      <Text variant="label" style={{ color: fg, fontSize: Math.round(size * 0.34), fontFamily: 'Inter_700Bold' }}>{text.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase()}</Text>
    </View>
  );
}

/** Banks with their own logo, bundled (UBL shows UBL Ameen as a bank; the UBL share keeps its stock logo). */
const BANK_LOGOS: Record<string, number> = {
  UBL: require('../../assets/bank-logos/UBL.webp'),
  MCBIB: require('../../assets/bank-logos/MCBIB.webp'),
  RAQAMI: require('../../assets/bank-logos/RAQAMI.webp'),
  EASYPAISA: require('../../assets/bank-logos/EASYPAISA.webp'),
};

/** A savings account's bank (owner, 2026-11-15): its own logo when bundled, otherwise its PSX stock logo. */
export const BankLogo = memo(function BankLogo({ symbol, size = 40, shape }: { symbol: string | null | undefined; size?: number; shape?: LogoShape }) {
  const p = useTheme();
  const own = symbol ? BANK_LOGOS[symbol.toUpperCase()] : undefined;
  if (!symbol) return <Initials text="B" size={size} shape={shape} />;
  if (!own) return <StockLogo symbol={symbol} size={size} shape={shape} />;
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: radius(size, shape), backgroundColor: p.surface3 }]}>
      <Bundled source={own} style={{ width: size, height: size }} fit="cover" />
    </View>
  );
});

/**
 * PSX company logo. The files are full-bleed squares made to be cropped to a circle — TradingView's 18×18 SVGs, or
 * the company's own art on white for the symbols in `OFFICIAL_STOCK_LOGOS` (WebP or SVG, `@core/stockLogos.js`) —
 * so the image fills the whole circle. Disk-cached by expo-image; initials if there is none. A WebP inside a
 * receipt capture is drawn with React Native's Image (see `CaptureSafe`).
 */
export const StockLogo = memo(function StockLogo({ symbol, size = 40, shape }: { symbol: string; size?: number; shape?: LogoShape }) {
  const p = useTheme();
  const plain = useContext(CaptureSafe);
  const [failed, setFailed] = useState(false);
  const path = stockLogoPath(symbol);
  if (failed || !path) return <Initials text={symbol} size={size} shape={shape} />;
  const uri = `${env.webApp}${path}`;
  if (plain && isBitmapStockLogo(symbol)) {
    return (
      <View style={[styles.circle, { width: size, height: size, borderRadius: radius(size, shape), backgroundColor: p.surface3 }]}>
        <PlainImage source={{ uri }} style={{ width: size, height: size }} resizeMode="cover" onError={() => setFailed(true)} accessibilityIgnoresInvertColors />
      </View>
    );
  }
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: radius(size, shape), backgroundColor: p.surface3 }]}>
      <Image
        source={{ uri }}
        style={{ width: size, height: size }}
        contentFit="cover"
        cachePolicy="disk"
        recyclingKey={symbol}
        transition={120}
        onError={() => setFailed(true)}
        accessibilityIgnoresInvertColors
      />
    </View>
  );
});

/**
 * Broker logos (scripts/build-broker-logos.mjs, 2026-12-11): full-bleed squares on the brand face (AKD on white,
 * KTrade on its green) with the mark fitted inside the circle crop, so one file reads as a circle, a squircle or a
 * small badge.
 */
const BROKER: Record<string, number> = {
  akd: require('../../assets/brokers/akd.webp'),
  ktrade: require('../../assets/brokers/ktrade.webp'),
};
/** A broker's short name, as receipts show it beside Buy / Sell (owner, 2026-12-11: no "Securities"). */
export const BROKER_SHORT: Record<string, string> = { akd: 'AKD', ktrade: 'KTrade' };
export const brokerShort = (code: string) => BROKER_SHORT[code.toLowerCase()] ?? code.toUpperCase();

export const BrokerLogo = memo(function BrokerLogo({ code, size = 44, shape }: { code: string; size?: number; shape?: LogoShape }) {
  const src = BROKER[code.toLowerCase()];
  if (!src) return <Initials text={code} size={size} shape={shape} />;
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: radius(size, shape), backgroundColor: '#FFFFFF' }]}>
      <Bundled source={src} style={{ width: size, height: size }} fit="cover" />
    </View>
  );
});

export const AmcLogo = memo(function AmcLogo({ code, name, size = 40, shape }: { code: string | null; name?: string | null; size?: number; shape?: LogoShape }) {
  const p = useTheme();
  const src = code ? AMC[code as keyof typeof AMC] : undefined;
  if (!src) return <Initials text={name ?? code ?? 'MF'} size={size} shape={shape} />;
  if (shape === 'square') {
    return (
      <View style={[styles.circle, { width: size, height: size, borderRadius: radius(size, shape), backgroundColor: '#FFFFFF' }]}>
        <Bundled source={src} style={{ width: size, height: size }} fit="cover" />
      </View>
    );
  }
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: '#FFFFFF', borderColor: p.border, borderWidth: StyleSheet.hairlineWidth }]}>
      <Bundled source={src} style={{ width: size * 0.74, height: size * 0.74 }} fit="contain" />
    </View>
  );
});

export const CategoryIcon = memo(function CategoryIcon({ icon, size = 40, tone = 'neutral', shape }: { icon: string | null | undefined; size?: number; tone?: 'neutral' | 'income' | 'selected' | 'accent' | 'glass'; shape?: LogoShape }) {
  const p = useTheme();
  // 'glass': a quiet translucent disc for glass rows (owner: sleek, not coloured).
  const glassBg = p.mode === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(16,20,12,0.05)';
  const bg = tone === 'glass' ? glassBg : tone === 'accent' ? p.accent : tone === 'selected' ? p.ink : tone === 'income' ? p.posSoft : p.surface2;
  const fg = tone === 'accent' ? p.accentInk : tone === 'selected' ? p.bg : tone === 'income' ? p.pos : p.ink;
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: radius(size, shape), backgroundColor: bg }]}>
      <MaterialIcons name={muiToGlyph(icon)} size={Math.round(size * 0.5)} color={fg} />
    </View>
  );
});

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});

/** Profile photo, or the first letter on an accent-tinted circle (no outline: owner). */
export const Avatar = memo(function Avatar({ uri, name, size = 46 }: { uri?: string | null; name: string; size?: number }) {
  const p = useTheme();
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: p.accentSoft }]}>
      {uri ? (
        // Cached by the file path, not the signed URL (its token changes every hour), so the photo shows at once from disk.
        <Image source={{ uri, cacheKey: uri.split('?')[0] }} style={{ width: size, height: size }} contentFit="cover" transition={120} cachePolicy="memory-disk" accessibilityIgnoresInvertColors />
      ) : (
        <Text variant="headline" style={{ color: p.mode === 'dark' ? p.accent : p.accentDeep, fontSize: Math.round(size * 0.42) }}>{(name || 'F').slice(0, 1).toUpperCase()}</Text>
      )}
    </View>
  );
});
