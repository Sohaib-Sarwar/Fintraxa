import { useEffect, useRef, useState } from 'react';
import { Box, useMediaQuery } from '@mui/material';
import { motion, useInView, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion';
import {
  ArrowDownRight, ArrowUpRight, Banknote, CandlestickChart, ChartColumn, ChartPie, CircleDashed, House, Nfc, PiggyBank,
  Plus, ShoppingBag, Smartphone, TrendingUp, Wallet,
} from 'lucide-react';
import { Cta, Eyebrow, Rise } from './parts';
import { T, LIME, EASE, MAX_W, GUTTER, FONT_DISPLAY, FONT_TEXT, headingInk } from './kit';

/*
 * "Fintraxa on your phone": the Expo app's dark Invest (Stocks) and Wallet screens, drawn in HTML from the
 * phone app's own design (mobile/src/ui/tokens.ts, ui/charts.tsx BarChart + hold card, features/today/
 * NetWorthCard + ChartCard, the floating tab bar in app/(app)/(tabs)/_layout.tsx). Everything inside a phone
 * is laid out in the app's dp at iPhone size (393 × 852) and the whole device is scaled, so the numbers here
 * are the app's numbers. Figures are made up (the demo account's).
 */

/* Phone palette (mobile/src/ui/tokens.ts, dark). */
const P = {
  bg: '#000000', ink: '#F3F5F1', ink2: '#B4BAB2', muted: '#9AA198', pos: '#6EE7A4',
  accent: LIME, accentInk: '#121707', barTop: '#9FA49F',
};
const CARD_INK = '#F5F5F3';
const CARD_INK2 = 'rgba(245,245,243,0.66)';
const TEXT = "'Inter Variable', 'Inter', -apple-system, 'Segoe UI', sans-serif";
const NUM = "'Inter Tight Variable', 'Inter Tight', 'Inter Variable', 'Inter', sans-serif";
const SHADOW = '0 1px 6px rgba(0,0,0,0.45)';

const SCREEN_W = 393;
const SCREEN_H = 852;
const BEZEL = 12;
const RIM = 4;
const OUT_W = SCREEN_W + 2 * (BEZEL + RIM);
const OUT_H = SCREEN_H + 2 * (BEZEL + RIM);
const PAD = 20; // SCREEN_PAD
const CARD_W = SCREEN_W - PAD * 2;
const CARD_H = CARD_W / 1.586; // a real card's shape
const K = Math.min(1, CARD_W / 360);
const CONTENT_TOP = 59 + 64; // safe area + header row
const FILL = SCREEN_H - 59 - 64 - 34 - 94; // the Invest screen's card + chart block

/* Demo figures (made up; match the web screenshots: PSX Rs 822,159). */
const STOCK_BARS = [
  { label: 'Jul', value: 771400 }, { label: 'Aug', value: 818900 }, { label: 'Sep', value: 856300 },
  { label: 'Oct', value: 801700 }, { label: 'Nov', value: 812600 }, { label: 'Dec', value: 822159 },
];
const HELD = 3; // October: pressed and held
const SPEND_BARS = [
  { label: 'Jul', value: 52140 }, { label: 'Aug', value: 61380 }, { label: 'Sep', value: 47920 },
  { label: 'Oct', value: 58260 }, { label: 'Nov', value: 55010 }, { label: 'Dec', value: 48320 },
];

/* ────────────────────────── device ────────────────────────── */

const titanium = 'linear-gradient(145deg, #a7a9ad 0%, #5d5f63 14%, #2b2c2f 42%, #3a3b3e 60%, #6b6d71 84%, #b4b6ba 100%)';

/** A titanium-edged phone with a Dynamic Island, drawn in CSS; `scale` sizes the whole device. */
function Device({ scale, children, dim = false }) {
  const side = (s) => ({ position: 'absolute', width: 4, borderRadius: 2, background: titanium, ...s });
  return (
    <div style={{ width: OUT_W * scale, height: OUT_H * scale, position: 'relative' }} aria-hidden="true">
      <div style={{ position: 'absolute', left: 0, top: 0, width: OUT_W, height: OUT_H, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
        {/* buttons: action + volume on the left, side button on the right */}
        <div style={side({ left: -3, top: 168, height: 30 })} />
        <div style={side({ left: -3, top: 228, height: 58 })} />
        <div style={side({ left: -3, top: 300, height: 58 })} />
        <div style={side({ right: -3, top: 258, height: 92 })} />
        {/* frame */}
        <div style={{
          position: 'absolute', inset: 0, borderRadius: 70, background: titanium,
          boxShadow: '0 60px 120px -40px rgba(0,0,0,0.95), 0 30px 60px -30px rgba(0,0,0,0.8), inset 0 0 0 1px rgba(255,255,255,0.22), inset 0 0 0 2px rgba(0,0,0,0.5)',
        }} />
        <div style={{ position: 'absolute', inset: RIM, borderRadius: 66, background: '#030303', boxShadow: 'inset 0 0 0 1.5px rgba(255,255,255,0.07)' }} />
        {/* screen */}
        <div style={{ position: 'absolute', left: RIM + BEZEL, top: RIM + BEZEL, width: SCREEN_W, height: SCREEN_H, borderRadius: 55, overflow: 'hidden', background: P.bg }}>
          {children}
          <StatusBar />
          <div style={{ position: 'absolute', top: 11, left: (SCREEN_W - 124) / 2, width: 124, height: 36, borderRadius: 20, background: '#000' }} />
          <div style={{ position: 'absolute', bottom: 8, left: (SCREEN_W - 134) / 2, width: 134, height: 5, borderRadius: 3, background: 'rgba(255,255,255,0.86)' }} />
          {/* a faint sheen across the glass */}
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(118deg, rgba(255,255,255,0.075) 0%, rgba(255,255,255,0) 30%)', pointerEvents: 'none' }} />
          {dim ? <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.28)' }} /> : null}
        </div>
      </div>
    </div>
  );
}

function StatusBar() {
  return (
    <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 54, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 32px 0 52px', color: '#fff' }}>
      <span style={{ fontFamily: TEXT, fontWeight: 600, fontSize: 17, letterSpacing: '-0.01em' }}>9:41</span>
      <svg width="76" height="14" viewBox="0 0 76 14" fill="#fff">
        {[4, 6.5, 9, 11.5].map((h, i) => <rect key={h} x={i * 4.6} y={12 - h} width="3.2" height={h} rx="0.8" />)}
        <path d="M30.5 4.3a8.6 8.6 0 0 1 11.9 0l1.2-1.3a10.4 10.4 0 0 0-14.3 0zm2.4 2.6a5.2 5.2 0 0 1 7.1 0l1.2-1.3a7 7 0 0 0-9.5 0zm3.6 3.8 2.3-2.4a3.3 3.3 0 0 0-4.6 0z" transform="translate(0 1)" />
        <rect x="49.5" y="1.5" width="22" height="11" rx="3.3" fill="none" stroke="rgba(255,255,255,0.4)" />
        <rect x="51.3" y="3.3" width="18.4" height="7.4" rx="2" />
        <rect x="72.6" y="5" width="1.6" height="4" rx="0.8" fill="rgba(255,255,255,0.45)" />
      </svg>
    </div>
  );
}

/* ────────────────────────── app parts ────────────────────────── */

/** Screen header: large title left, the glass period capsule right. */
function Header({ title }) {
  return (
    <div style={{ position: 'absolute', top: 59, left: PAD, right: PAD, height: 64, display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 4 }}>
      <span style={{ flex: 1, fontFamily: TEXT, fontWeight: 700, fontSize: 24, lineHeight: '30px', letterSpacing: -0.3, color: P.ink }}>{title}</span>
      <span style={{
        height: 36, padding: '0 14px', borderRadius: 18, display: 'inline-flex', alignItems: 'center', boxSizing: 'border-box',
        border: '1px solid rgba(255,255,255,0.12)', borderBottomColor: 'rgba(255,255,255,0.26)',
        background: 'linear-gradient(180deg, rgba(255,255,255,0.12), rgba(255,255,255,0.04))',
        fontFamily: NUM, fontWeight: 600, fontSize: 13.5, color: P.ink, letterSpacing: -0.1,
      }}>FY 2026-27</span>
    </div>
  );
}

/** The card (NetWorthCard / CardFace): art, contactless + mark, the big figure, three holder fields. */
function MoneyCard({ art, scrim, label, value, aside, holders }) {
  return (
    <div style={{
      position: 'relative', width: CARD_W, height: CARD_H, borderRadius: 22 * K, overflow: 'hidden', boxSizing: 'border-box',
      padding: `${16 * K}px ${20 * K}px`, display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
      border: '0.5px solid rgba(255,255,255,0.12)', background: `#0A0A0B url(${art}) center / cover no-repeat`,
    }}>
      {scrim ? <div style={{ position: 'absolute', inset: 0, background: scrim === 'strong' ? 'rgba(0,0,0,0.38)' : 'linear-gradient(180deg, rgba(0,0,0,0.30) 0%, rgba(0,0,0,0.05) 45%, rgba(0,0,0,0.55) 100%)' }} /> : null}
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Nfc size={24 * K} color={CARD_INK2} strokeWidth={1.7} />
        <img src="/brand/mark-256.png" alt="" width={42 * K} height={42 * K} style={{ display: 'block', objectFit: 'contain' }} />
      </div>
      <div style={{ position: 'relative' }}>
        <div style={{ fontFamily: TEXT, fontWeight: 500, fontSize: 13 * K, letterSpacing: 0.2, color: CARD_INK2, textShadow: SHADOW }}>{label}</div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
          <span style={{ fontFamily: NUM, fontWeight: 800, fontSize: 40 * K, lineHeight: 1.18, letterSpacing: -1, color: CARD_INK, textShadow: SHADOW, fontVariantNumeric: 'tabular-nums' }}>{value}</span>
          <span style={{ fontFamily: TEXT, fontWeight: 600, fontSize: 13, letterSpacing: 0.6, color: CARD_INK2, marginBottom: 8 * K, textShadow: SHADOW }}>PKR</span>
          <span style={{ marginLeft: 'auto', paddingLeft: 4, marginBottom: 6 * K }}>{aside}</span>
        </div>
      </div>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'flex-end' }}>
        {holders.map((h, i) => (
          <div key={h.label} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, ...(i ? { borderLeft: '0.5px solid rgba(255,255,255,0.22)', paddingLeft: 12, marginLeft: 12 } : null) }}>
            <span style={{ fontFamily: TEXT, fontWeight: 500, fontSize: 11.5 * K, letterSpacing: 0.2, color: CARD_INK2, textShadow: SHADOW }}>{h.label}</span>
            <span style={{ fontFamily: NUM, fontWeight: 500, fontSize: 16 * K, lineHeight: 1.18, letterSpacing: -0.2, color: h.color ?? CARD_INK, textShadow: SHADOW, whiteSpace: 'nowrap' }}>{h.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Right of the big figure: a slim arrow, the percentage, a word under it (GainChange / ChangePill). */
function Change({ up, good, pct, sub }) {
  const Arrow = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
        <Arrow size={14} color={good ? 'rgba(110,231,164,0.95)' : 'rgba(255,123,114,0.95)'} strokeWidth={2.4} />
        <span style={{ fontFamily: NUM, fontWeight: 500, fontSize: 14, lineHeight: '18px', letterSpacing: -0.2, color: CARD_INK, textShadow: SHADOW }}>{pct}</span>
      </span>
      <span style={{ fontFamily: TEXT, fontWeight: 500, fontSize: 10.5, lineHeight: '13px', color: 'rgba(245,245,243,0.6)' }}>{sub}</span>
    </span>
  );
}

/** The glass Bar | Pie switch (GlassToggle with icons): the first segment is on. */
function GlassToggle({ icons }) {
  return (
    <span style={{
      position: 'relative', display: 'inline-flex', padding: 3, borderRadius: 999, overflow: 'hidden', flexShrink: 0,
      border: '1px solid rgba(255,255,255,0.10)', borderBottomColor: 'rgba(255,255,255,0.22)',
      background: 'linear-gradient(180deg, rgba(255,255,255,0.08), rgba(255,255,255,0.03))',
    }}>
      <span style={{
        position: 'absolute', top: 3, left: 3, width: 44, height: 36, borderRadius: 18, border: '0.5px solid rgba(255,255,255,0.14)',
        background: 'linear-gradient(180deg, rgba(255,255,255,0.18), rgba(255,255,255,0.07))', boxShadow: '0 3px 8px rgba(0,0,0,0.35)', boxSizing: 'border-box',
      }} />
      {icons.map((Icon, i) => (
        <span key={i} style={{ position: 'relative', width: 44, height: 36, display: 'grid', placeItems: 'center' }}>
          <Icon size={18} color={i ? P.muted : P.ink} strokeWidth={i ? 2 : 2.3} />
        </span>
      ))}
    </span>
  );
}

/** Catmull-Rom → cubic Bézier through points (ui/charts.tsx `smooth`). */
function smooth(pts) {
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]; const p1 = pts[i]; const p2 = pts[i + 1]; const p3 = pts[i + 2] ?? p2;
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C${c1.x.toFixed(1)},${c1.y.toFixed(1)} ${c2.x.toFixed(1)},${c2.y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

/**
 * The monthly bars (ui/charts.tsx BarChart): rounded bars fading into the card, the selected month in lime,
 * a soft lime trend line through the tops. `held` = the bar being pressed: a dashed guide and the frosted
 * detail card (`tip`) above it; otherwise a small glass value label over the selected bar.
 * `on` starts the entrance: bars grow, the line draws, then the hold happens.
 */
function Bars({ bars, width, height, selected, held, tip, small, on, reduce, idPrefix }) {
  const top = 34; const plotH = height - top - 26;
  const slot = width / bars.length;
  const bw = Math.min(38, slot * 0.62);
  const max = Math.max(...bars.map((b) => b.value));
  const geo = bars.map((b, i) => {
    const h = Math.max(10, (b.value / max) * plotH);
    const x = slot * i + (slot - bw) / 2;
    return { ...b, i, x, cx: x + bw / 2, y: top + plotH - h, h };
  });
  const sel = held ?? selected;
  const s = geo[sel];
  const line = smooth(geo.map((g) => ({ x: g.cx, y: g.y + 4 })));
  const tipW = Math.min(220, width);
  const grow = (i) => (reduce ? { duration: 0 } : { duration: 0.75, ease: EASE, delay: 0.2 + i * 0.07 });
  return (
    <div style={{ position: 'relative', width, height }}>
      <svg width={width} height={height - 22} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        <defs>
          <linearGradient id={`${idPrefix}-idle`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={P.barTop} stopOpacity="0.85" /><stop offset="0.55" stopColor={P.barTop} stopOpacity="0.35" /><stop offset="1" stopColor={P.barTop} stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${idPrefix}-on`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={P.accent} stopOpacity="1" /><stop offset="0.55" stopColor={P.accent} stopOpacity="0.45" /><stop offset="1" stopColor={P.accent} stopOpacity="0" />
          </linearGradient>
        </defs>
        {geo.map((g) => (
          <motion.g key={g.label} initial={reduce ? false : { scaleY: 0 }} animate={{ scaleY: on || reduce ? 1 : 0 }} transition={grow(g.i)}
            style={{ transformBox: 'fill-box', transformOrigin: '50% 100%' }}>
            <rect x={g.x} y={g.y} width={bw} height={g.h} rx={Math.min(12, bw / 2)} fill={`url(#${idPrefix}-idle)`} />
            <motion.rect x={g.x} y={g.y} width={bw} height={g.h} rx={Math.min(12, bw / 2)} fill={`url(#${idPrefix}-on)`}
              initial={false} animate={{ opacity: g.i === sel ? 1 : 0 }} transition={{ duration: reduce ? 0 : 0.25 }} />
          </motion.g>
        ))}
        <motion.path d={line} stroke="rgba(198,241,109,0.55)" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round"
          initial={reduce ? false : { pathLength: 0, opacity: 0 }} animate={on || reduce ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0 }}
          transition={reduce ? { duration: 0 } : { duration: 1.1, ease: EASE, delay: 0.75 }} />
        {held != null ? (
          <motion.line x1={s.cx} x2={s.cx} y1={0} y2={height - 22} stroke={P.muted} strokeWidth="1" strokeDasharray="3 4"
            initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }} />
        ) : null}
      </svg>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, display: 'flex' }}>
        {geo.map((g) => (
          <span key={g.label} style={{ width: slot, textAlign: 'center', fontFamily: TEXT, fontSize: 11, lineHeight: '16px', fontWeight: g.i === sel ? 600 : 400, color: g.i === sel ? P.ink : P.muted }}>{g.label}</span>
        ))}
      </div>
      {held != null && tip ? (
        <>
          {/* where the finger is */}
          <motion.span initial={reduce ? false : { opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.35, ease: EASE }}
            style={{ position: 'absolute', left: s.cx - 21, top: s.y + s.h * 0.45 - 21, width: 42, height: 42, borderRadius: 21,
              background: 'rgba(255,255,255,0.16)', border: '1px solid rgba(255,255,255,0.35)', boxShadow: '0 0 0 8px rgba(255,255,255,0.05)' }} />
          <motion.div initial={reduce ? false : { opacity: 0, y: 8, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.45, ease: EASE, delay: reduce ? 0 : 0.12 }}
            style={{ position: 'absolute', top: 0, width: tipW, left: Math.min(Math.max(s.cx - tipW / 2, 0), width - tipW), ...glassTip(18), padding: '12px 14px', transformOrigin: '50% 100%' }}>
            {tip}
          </motion.div>
        </>
      ) : small ? (
        <motion.div initial={reduce ? false : { opacity: 0, y: 6 }} animate={on || reduce ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
          transition={{ duration: 0.4, ease: EASE, delay: reduce ? 0 : 1 }}
          style={{ position: 'absolute', width: 100, left: Math.min(Math.max(s.cx - 50, 0), width - 100), top: Math.max(0, s.y - 30), ...glassTip(10),
            padding: '4px 0', textAlign: 'center', fontFamily: NUM, fontWeight: 600, fontSize: 12, lineHeight: '16px', color: P.ink }}>
          {small}
        </motion.div>
      ) : null}
    </div>
  );
}

/** The frosted glass over the chart (charts.tsx `Glass`). */
const glassTip = (radius) => ({
  borderRadius: radius, overflow: 'hidden', boxSizing: 'border-box', border: '1px solid rgba(255,255,255,0.14)', borderTopColor: 'rgba(255,255,255,0.30)',
  background: 'linear-gradient(180deg, rgba(255,255,255,0.14), rgba(255,255,255,0.05))',
  backdropFilter: 'blur(14px) saturate(140%)', WebkitBackdropFilter: 'blur(14px) saturate(140%)',
});

/** Hold card for a month (invest.tsx `ValueTip`). */
function ValueTip() {
  const row = (k, v, c = P.ink) => (
    <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span style={{ fontFamily: TEXT, fontSize: 12, lineHeight: '16px', color: P.ink2 }}>{k}</span>
      <span style={{ flex: 1, textAlign: 'right', fontFamily: NUM, fontWeight: 600, fontSize: 12.5, color: c }}>{v}</span>
    </div>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontFamily: TEXT, fontWeight: 600, fontSize: 15, lineHeight: '22px', color: P.ink }}>October</span>
      <span style={{ fontFamily: NUM, fontWeight: 800, fontSize: 18, lineHeight: '23px', letterSpacing: -0.3, color: P.ink }}>Rs 801,700</span>
      <span style={{ fontFamily: TEXT, fontSize: 12, lineHeight: '16px', color: P.muted }}>Value at the end of the month</span>
      <div style={{ height: 0.5, background: 'rgba(255,255,255,0.12)', margin: '3px 0' }} />
      {row('Invested', 'Rs 763,213')}
      {row('Unrealized', '+Rs 38,487', P.pos)}
      {row('Realized', '+Rs 3,205')}
    </div>
  );
}

/** The chart card (ChartCard): pitch black with a hairline edge, title + glass switch, then the bars. */
function ChartPanel({ title, icons, height, children }) {
  return (
    <div style={{ marginTop: 12, height, boxSizing: 'border-box', borderRadius: 24, background: '#000', border: '0.5px solid rgba(255,255,255,0.10)', padding: '20px 20px 12px', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <span style={{ flex: 1, fontFamily: TEXT, fontWeight: 600, fontSize: 18, lineHeight: '24px', letterSpacing: -0.1, color: P.ink }}>{title}</span>
        <GlassToggle icons={icons} />
      </div>
      {children}
    </div>
  );
}

/** The floating dark-glass capsule: round grey icon buttons, the open tab as a lime pill; `fab` adds the "+". */
function TabBar({ items, fab }) {
  return (
    <div style={{ position: 'absolute', left: 12, right: 12, bottom: 34 + 47 - 33, display: 'flex', alignItems: 'center', gap: 10 }}>
      <div style={{
        position: 'relative', flex: 1, height: 66, borderRadius: 33, overflow: 'hidden', boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, padding: '0 9px',
        border: '1px solid rgba(255,255,255,0.12)', borderTopColor: 'rgba(255,255,255,0.26)', background: 'rgba(10,10,12,0.58)',
        backdropFilter: 'blur(24px) saturate(150%)', WebkitBackdropFilter: 'blur(24px) saturate(150%)',
      }}>
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(255,255,255,0.10), rgba(255,255,255,0) 60%)', pointerEvents: 'none' }} />
        {items.map(({ icon: Icon, label, active }) => (active ? (
          <div key={label} style={{ position: 'relative', flexGrow: 1, flexShrink: 1, maxWidth: 140, minWidth: 0 }}>
            <div style={{ height: 48, borderRadius: 24, background: P.accent, display: 'flex', alignItems: 'center', gap: 7, paddingLeft: 5, paddingRight: 12 }}>
              <span style={{ width: 36, height: 36, borderRadius: 18, background: P.accentInk, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                <Icon size={18} color={P.accent} strokeWidth={2.2} />
              </span>
              <span style={{ flex: 1, textAlign: 'center', fontFamily: TEXT, fontWeight: 600, fontSize: 13, color: P.accentInk }}>{label}</span>
            </div>
          </div>
        ) : (
          <span key={label} style={{ position: 'relative', width: 46, height: 46, borderRadius: 23, background: 'rgba(255,255,255,0.09)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            <Icon size={20} color="#D5DAD3" strokeWidth={1.9} />
          </span>
        )))}
      </div>
      {fab ? (
        <span style={{ width: 62, height: 62, borderRadius: 31, background: P.accent, border: '1px solid rgba(255,255,255,0.45)', display: 'grid', placeItems: 'center', flexShrink: 0, boxSizing: 'border-box', boxShadow: '0 6px 12px rgba(0,0,0,0.3)' }}>
          <Plus size={28} color={P.accentInk} strokeWidth={2.6} />
        </span>
      ) : null}
    </div>
  );
}

/* ────────────────────────── screens ────────────────────────── */

const chartH = FILL - CARD_H - 12;
const barsH = chartH - 20 - 12 - 44 - 12;
const barsW = CARD_W - 40;

function InvestScreen({ on, reduce }) {
  // The hold happens after the bars have grown, like a finger pressing October.
  const [held, setHeld] = useState(reduce ? HELD : null);
  useEffect(() => {
    if (!on || reduce) return undefined;
    const t = setTimeout(() => setHeld(HELD), 1500);
    return () => clearTimeout(t);
  }, [on, reduce]);
  return (
    <>
      <Header title="Stocks" />
      <div style={{ position: 'absolute', top: CONTENT_TOP, left: PAD, width: CARD_W }}>
        <MoneyCard art="/landing/card-saturn.webp" scrim="strong" label="PSX shares" value="822,159"
          aside={<Change up good pct="7.72%" sub="unrealized" />}
          holders={[{ label: 'Invested', value: '763,213' }, { label: 'Unrealized', value: '58,946', color: P.pos }, { label: 'Realized', value: '3,205' }]} />
        <ChartPanel title="December 2026" icons={[ChartColumn, CircleDashed]} height={chartH}>
          <Bars idPrefix="inv" bars={STOCK_BARS} width={barsW} height={barsH} selected={5} held={held} tip={<ValueTip />} on={on} reduce={reduce} />
        </ChartPanel>
      </div>
      <TabBar items={[
        { icon: House, label: 'Home' }, { icon: Wallet, label: 'Wallet' }, { icon: ChartPie, label: 'Funds' },
        { icon: CandlestickChart, label: 'Stocks', active: true }, { icon: PiggyBank, label: 'Passive' },
      ]} />
    </>
  );
}

function WalletScreen({ on, reduce }) {
  return (
    <>
      <Header title="Wallet" />
      <div style={{ position: 'absolute', top: CONTENT_TOP, left: PAD, width: CARD_W }}>
        <MoneyCard art="/landing/card-leaves.webp" scrim label="Spent in December" value="48,320"
          aside={<Change good pct="12.4%" sub="vs Nov" />}
          holders={[{ label: 'Earned', value: '185,000' }, { label: 'Saved', value: '126,680' }, { label: 'Passive', value: '9,669' }]} />
        <ChartPanel title="Expenses" icons={[ShoppingBag, Banknote]} height={chartH}>
          <Bars idPrefix="wal" bars={SPEND_BARS} width={barsW} height={barsH} selected={5} small="Rs 48.3K" on={on} reduce={reduce} />
        </ChartPanel>
      </div>
      <TabBar fab items={[
        { icon: House, label: 'Home' }, { icon: Wallet, label: 'Wallet', active: true }, { icon: TrendingUp, label: 'Invest' }, { icon: PiggyBank, label: 'Passive' },
      ]} />
    </>
  );
}

/* ────────────────────────── section ────────────────────────── */

export default function PhoneShowcase() {
  const reduce = useReducedMotion();
  const stage = useRef(null);
  const on = useInView(stage, { once: true, amount: 0.35 });
  const { scrollYProgress } = useScroll({ target: stage, offset: ['start end', 'end start'] });
  const p = useSpring(scrollYProgress, { stiffness: 120, damping: 26, mass: 0.4 });
  const narrow = useMediaQuery('(max-width:599.95px)');
  // The front phone turns towards the reader as it rises (less on a narrow screen); the Wallet phone trails behind it.
  const frontRotY = useTransform(p, [0, 0.45, 1], narrow ? [-14, 0, 2] : [-26, -7, 3]);
  const frontRotX = useTransform(p, [0, 0.45, 1], narrow ? [8, 0, -2] : [12, 3, -3]);
  const frontY = useTransform(p, [0, 0.45], [110, 0]);
  const backRotY = useTransform(p, [0, 0.45, 1], [36, 17, 10]);
  const backX = useTransform(p, [0, 0.45], [70, 0]);
  const backY = useTransform(p, [0, 0.45, 1], [170, 46, 20]);
  const still = reduce;

  return (
    <Box component="section" id="mobile" sx={{ position: 'relative', px: GUTTER, py: { xs: 9, md: 13 }, overflow: 'clip' }}>
      <Box sx={{ maxWidth: MAX_W, mx: 'auto', display: 'grid', alignItems: 'center', gap: { xs: 6, md: 4 }, gridTemplateColumns: { xs: '1fr', md: '5fr 7fr' } }}>
        <Box sx={{ textAlign: { xs: 'center', md: 'left' } }}>
          <Rise><Eyebrow color={LIME}>Mobile</Eyebrow></Rise>
          <Rise delay={0.06}>
            <Box component="h2" sx={{ m: 0, mt: 2, fontFamily: FONT_DISPLAY, fontWeight: 700, letterSpacing: '-0.04em', lineHeight: 1.04,
              fontSize: { xs: '2.15rem', sm: '2.7rem', md: '3.4rem' }, textWrap: 'balance', ...headingInk }}>
              Fintraxa on your phone.
            </Box>
          </Rise>
          <Rise delay={0.12}>
            <Box component="p" sx={{ m: 0, mt: 2, color: T.ink2, fontFamily: FONT_TEXT, fontSize: { xs: '1rem', md: '1.125rem' }, lineHeight: 1.55, maxWidth: 440, mx: { xs: 'auto', md: 0 } }}>
              Built with Expo and React Native. Install it on iPhone or Android from <Box component="span" sx={{ color: T.ink, whiteSpace: 'nowrap' }}>fintraxa.vercel.app/m</Box> with Add to Home Screen.
            </Box>
          </Rise>
          <Rise delay={0.18} sx={{ mt: 4 }}>
            <Cta href="/m" variant="glass" startIcon={<Smartphone size={17} />}>Open the phone app</Cta>
          </Rise>
        </Box>

        <Box ref={stage} role="img" aria-label="The Fintraxa phone app: the Stocks screen with a month held on the chart, and the Wallet screen behind it"
          sx={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'flex-start', perspective: '1800px', minHeight: { xs: 610, sm: 680, md: 720 } }}>
          {/* behind: Wallet (wide screens only) */}
          <Box component={motion.div} style={still ? { rotateY: 14, y: 40 } : { rotateY: backRotY, x: backX, y: backY }}
            sx={{ display: { xs: 'none', md: 'block' }, position: 'absolute', top: 0, left: { md: '2%', lg: '6%' }, transformStyle: 'preserve-3d', zIndex: 0 }}>
            <Device scale={0.66} dim><WalletScreen on={on} reduce={reduce} /></Device>
          </Box>
          {/* front: Stocks, a month held */}
          <Box component={motion.div} style={still ? { rotateY: -6 } : { rotateY: frontRotY, rotateX: frontRotX, y: frontY }}
            sx={{ position: 'relative', zIndex: 1, ml: { md: '22%', lg: '26%' }, transformStyle: 'preserve-3d' }}>
            <Device scale={narrow ? 0.68 : 0.76}><InvestScreen on={on} reduce={reduce} /></Device>
          </Box>
          {/* floor shadow */}
          <Box aria-hidden sx={{ position: 'absolute', bottom: { xs: -10, md: 0 }, left: '50%', width: '70%', height: 60, transform: 'translateX(-40%)',
            background: 'radial-gradient(closest-side, rgba(0,0,0,0.9), transparent)', filter: 'blur(10px)', zIndex: -1 }} />
        </Box>
      </Box>
    </Box>
  );
}
