import { Box, Typography, IconButton, ButtonBase, Skeleton, Tooltip } from '@mui/material';
import {
  RefreshRounded, CheckCircleOutlineRounded, VisibilityOutlined, ReportProblemOutlined, LightbulbOutlined, NorthEastRounded,
} from '@mui/icons-material';
import { useFx } from '../../components/fx';
import { useAppStore } from '../../store/appStore';
import { maskAmounts, askXyro } from '../../lib/ai/text';

/** Tone → a small icon in a semantic colour and a word. No coloured bars or fills (owner, 2026-12-02). */
const TONES = {
  good: { icon: CheckCircleOutlineRounded, word: 'Working well', color: (t) => t.pos },
  watch: { icon: VisibilityOutlined, word: 'Keep an eye on', color: (t) => t.warn },
  risk: { icon: ReportProblemOutlined, word: 'Risk', color: (t) => t.neg },
  idea: { icon: LightbulbOutlined, word: 'To research', color: (t) => t.ink2 },
};


const timeOf = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' }) : '');
const modelName = (id) => String(id ?? '').replace(/^gemini-/, 'Gemini ').replace(/-flash-lite/, ' Flash-Lite').replace(/-flash/, ' Flash').replace(/-pro/, ' Pro');

/** Meta line + refresh, for a card's header. */
export function AiMeta({ data, fetching, onRefresh }) {
  const t = useFx();
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      {data?.model && <Typography sx={{ fontSize: '0.68rem', color: t.muted, whiteSpace: 'nowrap' }}>{modelName(data.model)} · {timeOf(data.at)}</Typography>}
      {onRefresh && (
        <Tooltip title="Ask again" arrow>
          <span>
            <IconButton size="small" onClick={onRefresh} disabled={fetching} aria-label="Refresh this insight" sx={{ color: t.ink2 }}>
              <RefreshRounded sx={{ fontSize: 17, animation: fetching ? 'ai-spin 0.9s linear infinite' : 'none', '@keyframes ai-spin': { to: { transform: 'rotate(360deg)' } } }} />
            </IconButton>
          </span>
        </Tooltip>
      )}
    </Box>
  );
}

/** Loading rows: plain skeletons and one line saying what is happening. */
export function AiLoading({ label = 'Reading your figures', rows = 3 }) {
  const t = useFx();
  return (
    <Box role="status" aria-live="polite" sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Typography sx={{ fontSize: '0.74rem', color: t.muted }}>{label}…</Typography>
      {Array.from({ length: rows }, (_, i) => (
        <Box key={i} sx={{ display: 'flex', gap: 1.25 }}>
          <Skeleton variant="circular" width={18} height={18} sx={{ bgcolor: t.surface3, flexShrink: 0 }} />
          <Box sx={{ flex: 1 }}>
            <Skeleton variant="text" width="45%" sx={{ bgcolor: t.surface3 }} />
            <Skeleton variant="text" width="92%" sx={{ bgcolor: t.surface3 }} />
          </Box>
        </Box>
      ))}
    </Box>
  );
}

export function AiError({ error, onRetry }) {
  const t = useFx();
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 1, flexWrap: 'wrap' }}>
      <Typography sx={{ fontSize: '0.8rem', color: t.ink2, flex: 1, minWidth: 180 }}>{error?.message || 'Xyro could not answer just now.'}</Typography>
      {onRetry && error?.code !== 'limit' && (
        <ButtonBase onClick={onRetry} sx={{ height: 32, px: 1.5, borderRadius: 999, border: `1px solid ${t.border}`, fontSize: '0.76rem', fontWeight: 650, fontFamily: 'inherit', color: t.ink }}>Try again</ButtonBase>
      )}
    </Box>
  );
}

/** The headline and the items of an insight. */
export function InsightList({ data, dense = false, limit }) {
  const t = useFx();
  const hidden = useAppStore((s) => s.hideAmounts);
  const items = limit ? (data?.items ?? []).slice(0, limit) : data?.items ?? [];
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column' }}>
      {data?.headline && (
        <Typography sx={{ fontSize: dense ? '0.86rem' : '0.95rem', fontWeight: 650, color: t.ink, lineHeight: 1.45, mb: 1.25, letterSpacing: '-0.01em' }}>
          {maskAmounts(data.headline, hidden)}
        </Typography>
      )}
      {items.map((it, i) => {
        const tone = TONES[it.tone] ?? TONES.watch;
        const Icon = tone.icon;
        return (
          <Box key={i} sx={{ display: 'flex', gap: 1.25, py: dense ? 1 : 1.25, borderTop: `1px solid ${t.hairline}` }}>
            <Tooltip title={tone.word} arrow placement="left">
              <Icon aria-label={tone.word} sx={{ fontSize: 18, color: tone.color(t), mt: 0.2, flexShrink: 0 }} />
            </Tooltip>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography sx={{ fontSize: '0.84rem', fontWeight: 650, color: t.ink, lineHeight: 1.35 }}>{maskAmounts(it.title, hidden)}</Typography>
              <Typography sx={{ fontSize: '0.78rem', color: t.ink2, lineHeight: 1.55, mt: 0.35 }}>{maskAmounts(it.detail, hidden)}</Typography>
              {(it.symbols?.length > 0 || it.ask) && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 0.85, flexWrap: 'wrap' }}>
                  {it.symbols?.map((s) => (
                    <Box key={s} component="span" sx={{ height: 22, px: 0.9, display: 'inline-flex', alignItems: 'center', borderRadius: 999, border: `1px solid ${t.border}`, fontSize: '0.68rem', fontWeight: 650, color: t.ink2 }}>{s}</Box>
                  ))}
                  {it.ask && (
                    <ButtonBase onClick={() => askXyro(it.ask)} aria-label={`Ask Xyro: ${it.ask}`} sx={{
                      minHeight: 22, px: 0.5, py: 0.25, borderRadius: 1, justifyContent: 'flex-start', textAlign: 'left', display: 'inline-block',
                      fontSize: '0.7rem', fontWeight: 600, lineHeight: 1.45, color: t.ink2, fontFamily: 'inherit', '&:hover': { color: t.ink },
                    }}>
                      <Box component="span" sx={{ color: t.ink }}>Ask Xyro</Box> · {it.ask}
                      <NorthEastRounded sx={{ fontSize: 12, ml: 0.4, verticalAlign: '-2px' }} />
                    </ButtonBase>
                  )}
                </Box>
              )}
            </Box>
          </Box>
        );
      })}
      {data && !items.length && <Typography sx={{ fontSize: '0.8rem', color: t.muted }}>Nothing stands out right now.</Typography>}
    </Box>
  );
}

/** A query's state → loading / error / the list. */
export function InsightBody({ query, loadingLabel, dense, limit, empty }) {
  if (empty) return empty;
  if (query.isLoading || (query.isFetching && !query.data)) return <AiLoading label={loadingLabel} rows={dense ? 2 : 3} />;
  if (query.error && !query.data) return <AiError error={query.error} onRetry={query.refresh} />;
  return <InsightList data={query.data} dense={dense} limit={limit} />;
}

/** Footnote shown under AI content. */
export function AiFootnote({ children }) {
  const t = useFx();
  return (
    <Typography sx={{ fontSize: '0.66rem', color: t.muted, mt: 1.25, lineHeight: 1.5 }}>
      {children ?? 'Written by Gemini from figures Fintraxa computed; numbers it did not get from your data are removed. Information only, not investment advice.'}
    </Typography>
  );
}
