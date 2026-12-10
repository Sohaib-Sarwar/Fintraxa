import { useTheme, Box, Typography } from '@mui/material';
import { ResponsiveContainer, ComposedChart, Area, Line, XAxis, YAxis, Tooltip } from 'recharts';
import { useFx, FONT_NUM, earningsColors } from './tokens';
import { useWidth, useHoverLayer } from './hooks';
import { HoverLayerHost, HoverPortal } from './HoverLayer';
import { glassTipSx, tipInk } from './glassTip';
import { TipIcon } from './tipIcons';
import { hasTipIcon } from './tipIconKinds';
import { formatCurrency, compactNumber } from '../../lib/formatters';

const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Card placement that keeps it inside the chart near the edges (same rule as the other charts). */
function placeCard(cx, width, FW) {
  const HALF = 118; const PAD = 26;
  if (width && cx + HALF > width) return { x: cx - FW + PAD, justify: 'flex-end', caret: `calc(100% - ${PAD}px)` };
  if (cx < HALF) return { x: cx - PAD, justify: 'flex-start', caret: `${PAD}px` };
  return { x: cx - FW / 2, justify: 'center', caret: '50%' };
}

/**
 * Several money series over months (or fiscal years), drawn exactly like the
 * other line charts in the app: 3px lines with a soft glow and a fading fill,
 * no grid, a ring on the hovered point. Hover pins the same dark card: a
 * headline figure with its caption, then each series in its colour.
 *
 * points:   [{ month, label, tick?, title?, live?, [series.key]: number }]
 * series:   [{ key, label, color, icon? }]  each row shows the TipIcon of `icon ?? key` (fund, PSX, dividends…), else a colour dot
 * headline: (point) => ({ value: number, caption: string, signed?: boolean })  the big figure
 * seriesRows: false hides the per-series rows (one series whose sum is already the headline)
 * rows:     (point) => [{ label, value: string, tone?: 'pos'|'neg'|'muted', color?, icon?, kind?, muted? }]  kind: a TipIcon kind (tipIcons.jsx)         extra rows after the series (icon: an
 *           18px logo before the label, e.g. who paid; muted: a small grey note such as "+3 more")
 */
const MONEY = (n) => formatCurrency(n, 2);

/** fmt formats a magnitude (sign is added here); axisFormat the y-axis ticks. Defaults: rupees. */
export default function FlowChart({ points, series, height = 260, headline, rows, seriesRows = true, emptyText = 'Nothing recorded in this period', fmt = MONEY, axisFormat = compactNumber, zeroBased = true }) {
  const t = useFx();
  const mode = useTheme().palette.mode;
  const c = earningsColors(mode);
  const [wrapRef, width] = useWidth();
  const [layer, layerRef] = useHoverLayer();
  const any = points.some((p) => series.some((s) => Number(p[s.key])));
  if (!points.length || !any) {
    return <Box sx={{ height, display: 'grid', placeItems: 'center' }}><Typography sx={{ fontSize: '0.8rem', color: t.muted }}>{emptyText}</Typography></Box>;
  }
  const long = points.length <= 7;
  const data = points.map((p, i) => ({
    ...p,
    __x: i,
    tick: p.tick ?? (long ? MONTHS_LONG[Number(p.month.slice(5, 7)) - 1] : p.label),
    __top: Math.max(...series.map((s) => Number(p[s.key]) || 0)),
  }));
  const axis = { axisLine: false, tickLine: false, tick: { fontSize: 11.5, fill: c.axis, fontFamily: FONT_NUM } };
  return (
    <Box ref={wrapRef} sx={{ position: 'relative', height, '& .recharts-surface': { overflow: 'visible' }, '& .recharts-wrapper': { overflow: 'visible' } }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
          <defs>
            {series.map((s, i) => (
              <g key={s.key}>
                <linearGradient id={`flow-fill-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  {/* The first series gets the full fill like the other charts; the rest a lighter one so fills never muddy. */}
                  <stop offset="0%" stopColor={s.color} stopOpacity={(mode === 'dark' ? 0.22 : 0.14) * (i === 0 ? 1 : 0.6)} />
                  <stop offset="100%" stopColor={s.color} stopOpacity={0} />
                </linearGradient>
                <filter id={`flow-glow-${s.key}`} x="-10%" y="-30%" width="120%" height="160%">
                  <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor={s.color} floodOpacity={mode === 'dark' ? 0.45 : 0.3} />
                </filter>
              </g>
            ))}
          </defs>
          {/* Keyed by position, not by label: daily labels repeat across years ("3 Mar"), and a
              repeated category made the hover land on the first match, not the day under the mouse. */}
          <XAxis dataKey="__x" type="category" tickFormatter={(i) => data[i]?.tick ?? ''} {...axis} interval="preserveStartEnd" minTickGap={8} dy={8} height={34} />
          <YAxis {...axis} width={48} tickCount={6} tickFormatter={(v) => axisFormat(v)} domain={zeroBased ? [(min) => Math.min(0, min), 'auto'] : ['auto', 'auto']} />
          <Tooltip cursor={false} content={() => null} isAnimationActive={false} />
          {series.map((s) => (
            <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={3} fill={`url(#flow-fill-${s.key})`} filter={`url(#flow-glow-${s.key})`}
              dot={false} activeDot={<Ring color={s.color} surface={t.surface} />} animationDuration={600} />
          ))}
          {/* Invisible line along the highest series: its hover point anchors the card above every line. */}
          <Line dataKey="__top" stroke="transparent" dot={false} isAnimationActive={false} legendType="none"
            activeDot={(p) => <Card {...p} layer={layer} mode={mode} series={seriesRows ? series : []} headline={headline} rows={rows} fmt={fmt} chartWidth={width} key={`fc-${p.index}`} />} />
        </ComposedChart>
      </ResponsiveContainer>
      <HoverLayerHost ref={layerRef} />
    </Box>
  );
}

function Ring({ cx, cy, color, surface }) {
  if (cx === undefined || cy === undefined) return null;
  return <circle cx={cx} cy={cy} r={6.5} fill={surface} stroke={color} strokeWidth={3} />;
}

function Card({ layer, cx, cy, payload: p, mode, series, headline, rows, fmt, chartWidth }) {
  if (cx === undefined || cy === undefined || !p) return null;
  const FW = 360; const FH = 300;
  const place = placeCard(cx, chartWidth, FW);
  const k = tipInk(mode);
  const muted = k.muted;
  const head = headline ? headline(p) : null;
  const extra = rows ? rows(p) : [];
  const line = (label, value, color, dot, icon, key = label) => (
    <Box key={key} sx={{ display: 'flex', alignItems: icon ? 'center' : 'baseline', justifyContent: 'space-between', gap: 2.5, fontSize: '0.72rem', lineHeight: 1.6, py: icon ? 0.2 : 0 }}>
      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, color: muted, minWidth: 0 }}>
        {dot && <Box component="span" sx={{ width: 8, height: 8, borderRadius: 999, bgcolor: dot, flexShrink: 0 }} />}
        {icon && <Box component="span" sx={{ width: 18, height: 18, display: 'inline-grid', placeItems: 'center', flexShrink: 0 }}>{icon}</Box>}
        {/* Long names (funds, accounts) end in an ellipsis instead of widening the card. */}
        <Box component="span" sx={{ maxWidth: 210, overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</Box>
      </Box>
      <Box component="span" sx={{ fontFamily: FONT_NUM, fontWeight: 600, color: color ?? k.ink, letterSpacing: '-0.01em' }}>{value}</Box>
    </Box>
  );
  const big = head ? `${head.signed && head.value > 0 ? '+' : head.value < 0 ? '−' : ''}${fmt(Math.abs(head.value))}` : null;
  return (
    <g style={{ pointerEvents: 'none' }}>
      <HoverPortal layer={layer} x={place.x} y={cy - FH - 16} width={FW} height={FH}>
        <Box sx={{ width: FW, height: FH, display: 'flex', alignItems: 'flex-end', justifyContent: place.justify }}>
          <Box sx={{ minWidth: 196, ...glassTipSx(mode) }}>
            <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, color: k.ink2 }}>
              {p.title ?? (p.live ? 'This month so far' : `${MONTHS_LONG[Number(p.month.slice(5, 7)) - 1]} ${p.month.slice(0, 4)}`)}
            </Typography>
            {head && (
              <>
                <Typography sx={{ fontFamily: FONT_NUM, fontSize: '1.3rem', fontWeight: 650, letterSpacing: '-0.03em', lineHeight: 1.2, mt: 0.5, color: head.value < 0 ? k.neg : k.ink }}>{big}</Typography>
                <Typography sx={{ fontSize: '0.7rem', color: muted, mb: 0.75 }}>{head.caption}</Typography>
              </>
            )}
            <Box sx={{ borderTop: head ? `1px solid ${k.rule}` : 0, pt: head ? 0.6 : 0.25 }}>
              {series.map((s) => {
                const raw = p[s.key]; const v = Number(raw) || 0; const kind = s.icon ?? s.key;
                // A small formal icon of the asset (fund, PSX, dividends…); the colour dot only for kinds without one.
                const icon = hasTipIcon(kind) ? <TipIcon kind={kind} mode={mode} /> : null;
                return line(s.label, raw === null || raw === undefined ? '—' : `${v < 0 ? '−' : ''}${fmt(Math.abs(v))}`, k.ink, icon ? null : s.color, icon, s.key);
              })}
              {extra.map((x, i) => (x.muted
                ? <Typography key={`m-${i}`} sx={{ fontSize: '0.66rem', color: muted, pl: x.indent ? 3.25 : 0 }}>{x.label}</Typography>
                : line(x.label, x.value, x.tone ? k[x.tone === 'muted' ? 'ink2' : x.tone] : x.color, null, x.icon ?? (x.kind ? <TipIcon kind={x.kind} mode={mode} /> : null), x.key ?? x.label)))}
            </Box>
          </Box>
        </Box>
      </HoverPortal>
    </g>
  );
}
