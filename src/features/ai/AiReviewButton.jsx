import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, ButtonBase, Drawer, IconButton, Typography, useMediaQuery, useTheme } from '@mui/material';
import { AutoAwesomeRounded, CloseRounded, NorthEastRounded } from '@mui/icons-material';
import { useFx, Num } from '../../components/fx';
import { useAppStore } from '../../store/appStore';
import { useAiFacts, useAiInsight } from '../../lib/ai/useAi';
import { maskAmounts, askXyro } from '../../lib/ai/text';
import { InsightBody, AiMeta, AiNote, ScoreRing } from './InsightPanel';
import { xyroTheme } from '../xyro/theme';

/** The panel as Apple-style frosted glass (the Xyro panel's tokens): translucent, blurred, a thin light edge. */
const glassPaper = (x, isMobile) => ({
  width: isMobile ? '100%' : 420, maxHeight: isMobile ? '88dvh' : 'calc(100% - 24px)', m: isMobile ? 0 : '12px',
  bgcolor: x.glass, backgroundImage: 'none', backdropFilter: x.blur, WebkitBackdropFilter: x.blur,
  border: `1px solid ${x.glassBorder}`, boxShadow: x.shadow, borderRadius: isMobile ? '24px 24px 0 0' : '26px',
});
const lightScrim = { backdrop: { sx: { bgcolor: 'rgba(0,0,0,0.18)' } } };

const COPY = {
  portfolio: { button: 'AI review', title: 'AI review', ask: 'Is my portfolio diversified enough?' },
  dividends: { button: 'AI outlook', title: 'Dividend outlook', ask: 'Which dividends are coming up and how much will I get?' },
  opportunities: { button: 'AI ideas', title: 'Ideas to research', ask: 'Which sectors am I missing?' },
};

/** The same side panel, opened from elsewhere (the AI Copilot tiles). */
export function AiDrawer({ topic, open, onClose }) {
  const x = xyroTheme(useTheme().palette.mode);
  const nav = useNavigate();
  const isMobile = useMediaQuery('(max-width:768px)');
  const c = COPY[topic] ?? COPY.portfolio;
  return (
    <Drawer anchor={isMobile ? 'bottom' : 'right'} open={open} onClose={onClose} sx={{ zIndex: 1350 }}
      slotProps={{ ...lightScrim, paper: { sx: glassPaper(x, isMobile) } }}>
      {open && <Panel topic={topic} copy={c} onClose={onClose} onMore={() => { onClose(); nav('/ai'); }} />}
    </Drawer>
  );
}

/**
 * "AI review" in a page header (PSX, Mutual Funds, Dividends): a compact side panel with the same cached insight the
 * AI Copilot page shows (one AI call a day per topic). Redesigned 2026-12-02: key figures first, one line per insight.
 */
export default function AiReviewButton({ topic = 'portfolio' }) {
  const t = useFx();
  const x = xyroTheme(useTheme().palette.mode);
  const nav = useNavigate();
  const isMobile = useMediaQuery('(max-width:768px)');
  const [open, setOpen] = useState(false);
  const c = COPY[topic];
  return (
    <>
      <ButtonBase onClick={() => setOpen(true)} aria-label={c.title} sx={{
        height: 34, px: 1.4, gap: 0.6, borderRadius: 999, bgcolor: t.inv, color: t.invInk,
        fontSize: '0.76rem', fontWeight: 650, fontFamily: 'inherit',
      }}>
        <AutoAwesomeRounded sx={{ fontSize: 16 }} />{isMobile ? 'AI' : c.button}
      </ButtonBase>
      {/* Above the floating top nav (1200–1300) and the Xyro orb (1300). */}
      <Drawer anchor={isMobile ? 'bottom' : 'right'} open={open} onClose={() => setOpen(false)} sx={{ zIndex: 1350 }}
        slotProps={{ ...lightScrim, paper: { sx: glassPaper(x, isMobile) } }}>
        {open && <Panel topic={topic} copy={c} onClose={() => setOpen(false)} onMore={() => { setOpen(false); nav('/ai'); }} />}
      </Drawer>
    </>
  );
}

function Panel({ topic, copy, onClose, onMore }) {
  const t = useFx();
  const x = xyroTheme(useTheme().palette.mode);
  const hidden = useAppStore((s) => s.hideAmounts);
  const facts = useAiFacts();
  const q = useAiInsight(topic, facts[topic], { enabled: !facts.loading });
  const bySymbol = new Map((facts.opportunities?.candidates ?? []).map((x) => [x.symbol, x]));
  const metrics = topic === 'opportunities' ? (it) => {
    const x = bySymbol.get(it.symbols?.[0]);
    return x ? [{ label: 'P/E', value: x.peRatio ?? '–' }, { label: 'Yield', value: `${x.dividendYieldPct}%` }, ...(x.change1yPct !== null ? [{ label: '1Y', value: `${x.change1yPct > 0 ? '+' : ''}${x.change1yPct}%` }] : [])] : [];
  } : undefined;
  const empty = !facts.loading && !facts[topic] ? <Typography sx={{ fontSize: '0.8rem', color: t.muted }}>Add holdings first.</Typography> : null;
  const p = facts.portfolio; const d = facts.dividends;
  const stat = (label, value) => (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: '0.64rem', color: t.muted }}>{label}</Typography>
      <Num sx={{ fontSize: '1rem', fontWeight: 700, color: t.ink }}>{value}</Num>
    </Box>
  );
  const btn = (label, onClick, primary) => (
    <ButtonBase onClick={onClick} sx={{ flex: 1, height: 42, gap: 0.5, borderRadius: 999, fontSize: '0.8rem', fontWeight: 650, fontFamily: 'inherit',
      ...(primary ? { bgcolor: t.inv, color: t.invInk } : { bgcolor: x.chip, border: `1px solid ${x.chipBorder}`, color: t.ink }) }}>{label}{!primary && <NorthEastRounded sx={{ fontSize: 15 }} />}</ButtonBase>
  );
  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', p: 2.25, gap: 1.75 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <AutoAwesomeRounded sx={{ fontSize: 19, color: t.ink }} />
        <Typography component="h2" sx={{ flex: 1, fontSize: '1.05rem', fontWeight: 750, color: t.ink, letterSpacing: '-0.02em' }}>{copy.title}</Typography>
        <AiMeta data={q.data} fetching={q.isFetching} onRefresh={q.refresh} />
        <IconButton onClick={onClose} size="small" aria-label="Close" sx={{ color: t.ink2 }}><CloseRounded /></IconButton>
      </Box>

      {topic === 'portfolio' && p && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, p: 1.5, borderRadius: '18px', bgcolor: x.chip, border: `1px solid ${x.chipBorder}` }}>
          <ScoreRing value={p.diversification.score} size={64} stroke={6} caption="score" />
          <Box sx={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 1 }}>
            {stat('Largest', `${p.diversification.largestHolding.weightPct}%`)}
            {stat('Top sector', `${p.diversification.largestSector.weightPct}%`)}
            {stat('Shares', `${p.totals.sharesPct}%`)}
          </Box>
        </Box>
      )}
      {topic === 'dividends' && d && (
        <Box sx={{ p: 1.5, borderRadius: '18px', bgcolor: x.chip, border: `1px solid ${x.chipBorder}` }}>
          <Typography sx={{ fontSize: '0.66rem', color: t.muted }}>Received, last 12 months</Typography>
          <Num sx={{ display: 'block', fontSize: '1.45rem', fontWeight: 750, color: t.ink, letterSpacing: '-0.03em' }}>{maskAmounts(d.last12Months.net, hidden)}</Num>
          <Typography sx={{ fontSize: '0.7rem', color: t.ink2 }}>{d.upcomingCount ? `${d.upcomingCount} announced · ${maskAmounts(d.expectedNet, hidden)} expected` : 'Nothing announced right now'}</Typography>
        </Box>
      )}

      {q.data?.headline && <Typography sx={{ fontSize: '0.95rem', fontWeight: 700, color: t.ink, lineHeight: 1.4, letterSpacing: '-0.01em' }}>{q.data.headline}</Typography>}
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', mx: -1.25 }}>
        <InsightBody query={q} dense limit={5} empty={empty} metrics={metrics} />
      </Box>
      <AiNote />
      <Box sx={{ display: 'flex', gap: 1 }}>
        {btn('Ask Xyro', () => askXyro(copy.ask), true)}
        {btn('AI Copilot', onMore, false)}
      </Box>
    </Box>
  );
}
