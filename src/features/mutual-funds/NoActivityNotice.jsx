import { Box, Typography, useTheme } from '@mui/material';
import { CheckRounded, PriorityHighRounded } from '@mui/icons-material';
import { motion, useReducedMotion } from 'framer-motion';
import { formatNumber } from '../../lib/formatters';
import { noActivityView } from '../../lib/mf/noActivity';
import { fmtDate } from './mfLabels';

const TONE = {
  ok: { color: '#30d158', Icon: CheckRounded },
  warn: { color: '#ff9f0a', Icon: PriorityHighRounded },
};

const titleCase = (s) => String(s ?? '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

/** Frosted-glass notice for a fund statement with no transactions. Renders nothing when it had some. */
export default function NoActivityNotice({ summary, rowCount = 0, sx }) {
  const view = noActivityView(summary, rowCount);
  const dark = useTheme().palette.mode === 'dark';
  const reduce = useReducedMotion();
  if (!view) return null;
  const tone = TONE[view.tone];
  const ink2 = dark ? 'rgba(245,245,247,0.62)' : 'rgba(11,12,14,0.58)';
  const line = dark ? 'rgba(255,255,255,0.08)' : 'rgba(11,12,14,0.08)';

  return (
    <motion.div initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
      <Box role="status" sx={{
        p: 2, borderRadius: '22px', color: dark ? '#f5f5f7' : '#0b0c0e',
        background: dark
          ? 'linear-gradient(180deg, rgba(44,44,48,0.72) 0%, rgba(28,28,31,0.66) 100%)'
          : 'linear-gradient(180deg, rgba(255,255,255,0.82) 0%, rgba(246,247,249,0.74) 100%)',
        backdropFilter: 'blur(30px) saturate(190%)', WebkitBackdropFilter: 'blur(30px) saturate(190%)',
        border: dark ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(11,12,14,0.08)',
        boxShadow: dark
          ? '0 18px 48px -18px rgba(0,0,0,0.85), inset 0 1px 0 rgba(255,255,255,0.10)'
          : '0 18px 48px -22px rgba(10,12,16,0.28), inset 0 1px 0 rgba(255,255,255,0.95)',
        ...sx,
      }}>
        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
          <Box sx={{
            width: 34, height: 34, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center',
            bgcolor: `${tone.color}26`, border: `1px solid ${tone.color}55`,
          }}>
            <tone.Icon sx={{ fontSize: 18, color: tone.color }} />
          </Box>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography sx={{ fontSize: '0.9rem', fontWeight: 700, lineHeight: 1.3 }}>{view.title}</Typography>
            {view.from && view.to && (
              <Typography sx={{ fontSize: '0.68rem', color: ink2, mt: 0.25 }}>{fmtDate(view.from)} – {fmtDate(view.to)}</Typography>
            )}
            <Typography sx={{ fontSize: '0.76rem', lineHeight: 1.45, color: ink2, mt: 0.75 }}>{view.body}</Typography>
          </Box>
        </Box>

        {view.funds.length > 0 && (
          <Box sx={{ mt: 1.5 }}>
            {view.funds.map((f) => (
              <Box key={f.key} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1, borderTop: `1px solid ${line}` }}>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography noWrap sx={{ fontSize: '0.78rem', fontWeight: 650 }}>{titleCase(f.fund)}</Typography>
                  <Typography noWrap sx={{ fontSize: '0.66rem', color: ink2 }}>
                    {f.units != null ? `${formatNumber(Number(f.units), 4)} units` : 'Units not printed'}{f.unitClass ? ` · ${titleCase(f.unitClass)}` : ''}
                  </Typography>
                </Box>
                {f.value != null && (
                  <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 650, fontFeatureSettings: '"tnum"' }}>Rs {formatNumber(Number(f.value), 2)}</Typography>
                    {f.valueDate && <Typography sx={{ fontSize: '0.64rem', color: ink2 }}>on {fmtDate(f.valueDate)}</Typography>}
                  </Box>
                )}
                <Box sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, bgcolor: f.ok ? TONE.ok.color : TONE.warn.color }} />
              </Box>
            ))}
          </Box>
        )}

        {view.notes.map((n) => (
          <Typography key={n} sx={{
            mt: 1, p: 1.25, borderRadius: '14px', fontSize: '0.72rem', lineHeight: 1.45,
            bgcolor: `${TONE.warn.color}1a`, border: `1px solid ${TONE.warn.color}40`,
          }}>{n}</Typography>
        ))}
      </Box>
    </motion.div>
  );
}
