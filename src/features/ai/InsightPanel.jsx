import { useState } from 'react';
import { Box, Typography, IconButton, ButtonBase, Skeleton, Tooltip, Collapse } from '@mui/material';
import {
  RefreshRounded, CheckCircleOutlineRounded, VisibilityOutlined, ReportProblemOutlined, LightbulbOutlined,
  ExpandMoreRounded, NorthEastRounded,
} from '@mui/icons-material';
import { useReducedMotion } from 'framer-motion';
import { useFx, Num } from '../../components/fx';
import { useAppStore } from '../../store/appStore';
import { maskAmounts, askXyro } from '../../lib/ai/text';

/**
 * Building blocks of the AI screens (redesigned 2026-12-02, owner: less text, no scrolling, Apple-like, the app's own
 * theme). Flat surfaces from useFx, ink as the only accent, colour only on the small tone icons.
 */

const TONES = {
  good: { icon: CheckCircleOutlineRounded, word: 'Working well', color: (t) => t.pos },
  watch: { icon: VisibilityOutlined, word: 'Keep an eye on', color: (t) => t.warn },
  risk: { icon: ReportProblemOutlined, word: 'Risk', color: (t) => t.neg },
  idea: { icon: LightbulbOutlined, word: 'To research', color: (t) => t.ink2 },
};
const timeOf = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' }) : '');
const modelName = (id) => String(id ?? '').replace(/^gemini-/, 'Gemini ').replace(/-flash-lite/, ' Flash-Lite').replace(/-flash/, ' Flash').replace(/-pro/, ' Pro');

/** A thin ring: the score out of 100 in the figure face. No gradient. */
export function ScoreRing({ value = 0, size = 104, stroke = 8, caption = '/ 100', color }) {
  const t = useFx();
  const reduce = useReducedMotion();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <Box sx={{ position: 'relative', width: size, height: size, flexShrink: 0 }} role="img" aria-label={`Diversification score ${v} out of 100`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={t.track} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color ?? t.ink} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)}
          style={{ transition: reduce ? 'none' : 'stroke-dashoffset 900ms cubic-bezier(.2,.8,.2,1)' }} />
      </svg>
      <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
        <Box>
          <Num sx={{ display: 'block', fontSize: size * 0.3, fontWeight: 750, color: t.ink, lineHeight: 1 }}>{v}</Num>
          <Typography sx={{ fontSize: Math.max(10, size * 0.1), color: t.muted, mt: 0.25 }}>{caption}</Typography>
        </Box>
      </Box>
    </Box>
  );
}

/** One stacked bar in neutral shades + a small legend. */
export function MixBar({ parts, colors }) {
  const t = useFx();
  const shades = colors ?? [t.ink, t.ink2, t.muted, t.track];
  const list = (parts ?? []).filter((p) => p.weightPct > 0).slice(0, 4);
  return (
    <Box>
      <Box sx={{ display: 'flex', gap: '3px', height: 8, borderRadius: 4, overflow: 'hidden' }}>
        {list.map((p, i) => <Box key={p.name} sx={{ width: `${p.weightPct}%`, bgcolor: shades[i] }} />)}
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.5, mt: 1 }}>
        {list.map((p, i) => (
          <Box key={p.name} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6 }}>
            <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: shades[i], border: i === 3 ? `1px solid ${t.border}` : 0 }} />
            <Typography sx={{ fontSize: '0.7rem', color: t.ink2 }}>{p.name} <Num sx={{ color: t.ink }}>{p.weightPct}%</Num></Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/** Model · time and a refresh button, for a card header. */
export function AiMeta({ data, fetching, onRefresh }) {
  const t = useFx();
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
      {data?.model && <Typography sx={{ fontSize: '0.66rem', color: t.muted, whiteSpace: 'nowrap' }}>{modelName(data.model)} · {timeOf(data.at)}</Typography>}
      {onRefresh && (
        <Tooltip title="Ask again" arrow>
          <span>
            <IconButton size="small" onClick={onRefresh} disabled={fetching} aria-label="Refresh this insight" sx={{ color: t.ink2 }}>
              <RefreshRounded sx={{ fontSize: 16, animation: fetching ? 'ai-spin 0.9s linear infinite' : 'none', '@keyframes ai-spin': { to: { transform: 'rotate(360deg)' } } }} />
            </IconButton>
          </span>
        </Tooltip>
      )}
    </Box>
  );
}

export function AiLoading({ rows = 3 }) {
  const t = useFx();
  return (
    <Box role="status" aria-label="Gemini is writing" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, py: 0.5 }}>
      {Array.from({ length: rows }, (_, i) => (
        <Box key={i} sx={{ display: 'flex', gap: 1.25, alignItems: 'center' }}>
          <Skeleton variant="circular" width={18} height={18} sx={{ bgcolor: t.surface3, flexShrink: 0 }} />
          <Box sx={{ flex: 1 }}>
            <Skeleton variant="text" width={`${38 + ((i * 17) % 25)}%`} sx={{ bgcolor: t.surface3 }} />
            <Skeleton variant="text" width={`${70 + ((i * 11) % 20)}%`} sx={{ bgcolor: t.surface3, fontSize: '0.7rem' }} />
          </Box>
        </Box>
      ))}
    </Box>
  );
}

export function AiError({ error, onRetry }) {
  const t = useFx();
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 1 }}>
      <Typography sx={{ fontSize: '0.78rem', color: t.ink2, flex: 1 }}>{error?.code === 'limit' ? error.message : 'Gemini is busy right now.'}</Typography>
      {onRetry && error?.code !== 'limit' && (
        <ButtonBase onClick={onRetry} sx={{ height: 30, px: 1.4, borderRadius: 999, bgcolor: t.surface2, fontSize: '0.74rem', fontWeight: 650, fontFamily: 'inherit', color: t.ink }}>Try again</ButtonBase>
      )}
    </Box>
  );
}

/**
 * Insight rows: one line each (icon, title, the first line of the detail); a tap opens the full sentence, the
 * holdings it is about, any figures (`metrics(item)`) and a follow-up question for Xyro.
 */
export function InsightRows({ items, limit = 5, metrics, dense = false }) {
  const t = useFx();
  const hidden = useAppStore((s) => s.hideAmounts);
  const [open, setOpen] = useState(-1);
  const list = (items ?? []).slice(0, limit);
  if (!list.length) return <Typography sx={{ fontSize: '0.8rem', color: t.muted, py: 1 }}>Nothing stands out right now.</Typography>;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
      {list.map((it, i) => {
        const tone = TONES[it.tone] ?? TONES.watch;
        const Icon = tone.icon;
        const isOpen = open === i;
        const extra = metrics?.(it) ?? [];
        return (
          <Box key={i} sx={{ borderRadius: '14px', bgcolor: isOpen ? t.hover : 'transparent', transition: 'background-color .2s' }}>
            <ButtonBase onClick={() => setOpen(isOpen ? -1 : i)} aria-expanded={isOpen}
              sx={{ width: '100%', display: 'flex', alignItems: 'center', gap: 1.25, px: 1.25, py: dense ? 0.9 : 1.1, borderRadius: '14px', textAlign: 'left', fontFamily: 'inherit', '&:hover': { bgcolor: isOpen ? 'transparent' : t.hover } }}>
              <Tooltip title={tone.word} arrow placement="left"><Icon aria-label={tone.word} sx={{ fontSize: 18, color: tone.color(t), flexShrink: 0 }} /></Tooltip>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography noWrap sx={{ fontSize: '0.84rem', fontWeight: 650, color: t.ink, lineHeight: 1.3 }}>{maskAmounts(it.title, hidden)}</Typography>
                {!isOpen && <Typography noWrap sx={{ fontSize: '0.74rem', color: t.ink2, mt: 0.2 }}>{maskAmounts(it.detail, hidden)}</Typography>}
              </Box>
              <ExpandMoreRounded sx={{ fontSize: 20, color: t.muted, transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s', flexShrink: 0 }} />
            </ButtonBase>
            <Collapse in={isOpen} timeout={200} unmountOnExit>
              <Box sx={{ px: 1.25, pb: 1.25, pl: 5.25 }}>
                <Typography sx={{ fontSize: '0.78rem', color: t.ink2, lineHeight: 1.55 }}>{maskAmounts(it.detail, hidden)}</Typography>
                {(it.symbols?.length > 0 || extra.length > 0 || it.ask) && (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, mt: 1, flexWrap: 'wrap' }}>
                    {it.symbols?.map((s) => (
                      <Box key={s} component="span" sx={{ height: 22, px: 0.9, display: 'inline-flex', alignItems: 'center', borderRadius: 999, bgcolor: t.surface3, fontSize: '0.66rem', fontWeight: 700, color: t.ink }}>{s}</Box>
                    ))}
                    {extra.map((m) => (
                      <Box key={m.label} component="span" sx={{ height: 22, px: 0.9, display: 'inline-flex', alignItems: 'center', gap: 0.5, borderRadius: 999, border: `1px solid ${t.border}`, fontSize: '0.66rem', color: t.muted }}>
                        {m.label} <Num sx={{ color: t.ink, fontWeight: 650 }}>{m.value}</Num>
                      </Box>
                    ))}
                    {it.ask && (
                      <ButtonBase onClick={() => askXyro(it.ask)} sx={{ ml: 'auto', height: 26, px: 1.2, gap: 0.4, borderRadius: 999, bgcolor: t.inv, color: t.invInk, fontSize: '0.7rem', fontWeight: 650, fontFamily: 'inherit' }}>
                        Ask Xyro<NorthEastRounded sx={{ fontSize: 13 }} />
                      </ButtonBase>
                    )}
                  </Box>
                )}
              </Box>
            </Collapse>
          </Box>
        );
      })}
    </Box>
  );
}

/** Loading / error / rows for a query. */
export function InsightBody({ query, limit, metrics, dense, empty }) {
  if (empty) return empty;
  if (query.isLoading || (query.isFetching && !query.data)) return <AiLoading rows={dense ? 3 : 4} />;
  if (query.error && !query.data) return <AiError error={query.error} onRetry={query.refresh} />;
  return <InsightRows items={query.data?.items} limit={limit} metrics={metrics} dense={dense} />;
}

/** One quiet line under AI content. */
export function AiNote({ children }) {
  const t = useFx();
  return <Typography sx={{ fontSize: '0.64rem', color: t.muted }}>{children ?? 'Written by Gemini from your figures · numbers are checked · not investment advice'}</Typography>;
}
