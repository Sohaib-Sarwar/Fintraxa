import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, ButtonBase, Drawer, IconButton, Typography, useMediaQuery } from '@mui/material';
import { AutoAwesomeRounded, CloseRounded, NorthEastRounded } from '@mui/icons-material';
import { useFx } from '../../components/fx';
import { useAiFacts, useAiInsight } from '../../lib/ai/useAi';
import { InsightBody, AiMeta, AiFootnote } from './InsightPanel';

const COPY = {
  portfolio: { button: 'AI review', title: 'AI review of your holdings', loading: 'Gemini is reviewing your holdings', ask: 'Is my portfolio diversified enough?' },
  dividends: { button: 'AI outlook', title: 'AI dividend outlook', loading: 'Gemini is reading your dividends', ask: 'Which dividends are coming up and how much will I get?' },
};

/**
 * "AI review" in a page header (PSX, Mutual Funds, Dividends): opens a side panel with the same cached insight the
 * AI Copilot page shows (one AI call a day per topic, however many pages show it). Nothing loads until it is opened.
 */
export default function AiReviewButton({ topic = 'portfolio' }) {
  const t = useFx();
  const nav = useNavigate();
  const isMobile = useMediaQuery('(max-width:768px)');
  const [open, setOpen] = useState(false);
  const c = COPY[topic];
  return (
    <>
      <ButtonBase onClick={() => setOpen(true)} aria-label={c.title} sx={{
        height: 34, px: 1.4, gap: 0.6, borderRadius: 999, border: `1px solid ${t.border}`, bgcolor: t.surface,
        fontSize: '0.76rem', fontWeight: 650, fontFamily: 'inherit', color: t.ink, '&:hover': { bgcolor: t.surface2 },
      }}>
        <AutoAwesomeRounded sx={{ fontSize: 16 }} />{isMobile ? 'AI' : c.button}
      </ButtonBase>
      {/* Above the floating top nav (1200–1300) and the Xyro orb (1300). */}
      <Drawer anchor={isMobile ? 'bottom' : 'right'} open={open} onClose={() => setOpen(false)} sx={{ zIndex: 1350 }}
        slotProps={{ paper: { sx: {
          width: isMobile ? '100%' : 440, maxHeight: isMobile ? '88dvh' : '100%', bgcolor: t.surface, backgroundImage: 'none',
          borderLeft: isMobile ? 0 : `1px solid ${t.border}`, borderRadius: isMobile ? '22px 22px 0 0' : 0,
          scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' },
        } } }}>
        {open && <Panel topic={topic} copy={c} onClose={() => setOpen(false)} onMore={() => { setOpen(false); nav('/ai'); }} />}
      </Drawer>
    </>
  );
}

function Panel({ topic, copy, onClose, onMore }) {
  const t = useFx();
  const facts = useAiFacts();
  const q = useAiInsight(topic, facts[topic], { enabled: !facts.loading });
  const empty = !facts.loading && !facts[topic]
    ? <Typography sx={{ fontSize: '0.8rem', color: t.muted }}>Nothing to review yet: add holdings first.</Typography> : null;
  const ask = () => window.dispatchEvent(new CustomEvent('fintraxa:open-xyro', { detail: { question: copy.ask } }));
  const link = (label, onClick) => (
    <ButtonBase onClick={onClick} sx={{ height: 36, px: 1.6, gap: 0.5, borderRadius: 999, border: `1px solid ${t.border}`, fontSize: '0.76rem', fontWeight: 650, fontFamily: 'inherit', color: t.ink }}>
      {label}<NorthEastRounded sx={{ fontSize: 14 }} />
    </ButtonBase>
  );
  return (
    <Box sx={{ p: 2.25, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <AutoAwesomeRounded sx={{ fontSize: 19, color: t.ink }} />
        <Typography component="h2" sx={{ flex: 1, fontSize: '1rem', fontWeight: 750, color: t.ink, letterSpacing: '-0.02em' }}>{copy.title}</Typography>
        <AiMeta data={q.data} fetching={q.isFetching} onRefresh={q.refresh} />
        <IconButton onClick={onClose} size="small" aria-label="Close" sx={{ color: t.ink2 }}><CloseRounded /></IconButton>
      </Box>
      {topic === 'portfolio' && facts.portfolio && (
        <Box sx={{ display: 'flex', gap: 2, p: 1.25, borderRadius: '14px', bgcolor: t.surface2 }}>
          <Box>
            <Typography sx={{ fontSize: '0.66rem', color: t.muted }}>Diversification</Typography>
            <Typography sx={{ fontSize: '1.1rem', fontWeight: 750, color: t.ink, fontVariantNumeric: 'tabular-nums' }}>{facts.portfolio.diversification.score}<Box component="span" sx={{ fontSize: '0.74rem', color: t.muted, fontWeight: 500 }}> / 100</Box></Typography>
          </Box>
          <Box>
            <Typography sx={{ fontSize: '0.66rem', color: t.muted }}>Largest holding</Typography>
            <Typography sx={{ fontSize: '1.1rem', fontWeight: 750, color: t.ink, fontVariantNumeric: 'tabular-nums' }}>{facts.portfolio.diversification.largestHolding.weightPct}%</Typography>
          </Box>
          <Box>
            <Typography sx={{ fontSize: '0.66rem', color: t.muted }}>Shares</Typography>
            <Typography sx={{ fontSize: '1.1rem', fontWeight: 750, color: t.ink, fontVariantNumeric: 'tabular-nums' }}>{facts.portfolio.totals.sharesPct}%</Typography>
          </Box>
        </Box>
      )}
      <InsightBody query={q} loadingLabel={copy.loading} dense empty={empty} />
      <AiFootnote />
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        {link('Ask Xyro', ask)}
        {link('Open AI Copilot', onMore)}
      </Box>
    </Box>
  );
}
