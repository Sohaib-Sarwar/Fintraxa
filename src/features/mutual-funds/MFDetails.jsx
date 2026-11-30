import { Box, Dialog, DialogContent, Typography, IconButton, Tooltip, useMediaQuery } from '@mui/material';
import { CloseRounded } from '@mui/icons-material';
import { formatCurrency, formatNumber } from '../../lib/formatters';
import { useFx, FONT_NUM, GainCard, PeriodProfit } from '../../components/fx';
import { signColor } from '../../components/fx/tokens';
import { fmtDate } from './mfLabels';
import AmcLogo from './AmcLogo';
import { fundStamp, fetchedShort } from '../../lib/market/priceStamp';
import { PERF_NOTES } from '../../lib/mf/fundPerformance';
import PriceStampTip from '../../components/PriceStampTip';

/**
 * One fund at a glance: what it is worth, what it cost, what it earned over
 * the last day / 7 / 30 days, and realized vs unrealized. Sales, lots and the
 * full transaction list live on the Transactions page (where entries are edited).
 */
export function FundDetailsDialog({ open, onClose, position: p }) {
  const t = useFx();
  const isMobile = useMediaQuery('(max-width:768px)');
  if (!p) return null;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth fullScreen={isMobile}
      slotProps={{ paper: { sx: { borderRadius: isMobile ? 0 : '26px', bgcolor: t.surface, backgroundImage: 'none', p: 0 } } }}>
      <DialogContent sx={{ p: isMobile ? 2 : 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2.5 }}>
          <AmcLogo code={p.amcCode} name={p.amcName} size={46} />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: '1.1rem', fontWeight: 750, letterSpacing: '-0.02em' }}>{p.fundName ?? 'Fund'}</Typography>
            <Typography sx={{ fontSize: '0.74rem', color: t.muted }}>{[p.amcName, p.unitClass, p.account?.account_ref_masked && `Account ${p.account.account_ref_masked}`].filter(Boolean).join(' · ')}</Typography>
          </Box>
          <IconButton aria-label="Close" onClick={onClose}><CloseRounded /></IconButton>
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.25, mb: 1.5 }}>
          <Stat label="Value" value={p.value === null ? '—' : formatCurrency(p.value, 2)} />
          <Stat label="Invested" value={formatCurrency(p.invested, 2)} />
          <Stat label="Units" value={formatNumber(p.units, 4)} />
          <PriceStampTip stamp={fundStamp(p.price, p.fundName)}>
            <Stat label="Price" value={p.price ? formatNumber(p.price.value, 4) : '—'}
              sub={p.price ? [fmtDate(p.price.date), fetchedShort(p.price.fetchedAt)].filter(Boolean).join(' · ') : null} />
          </PriceStampTip>
        </Box>

        {p.performance && <FundPerformance perf={p.performance} />}

        <PeriodProfit assetType="mf" assetKey={p.key} />

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
          <GainCard kind="realized" compact title="Realized" net={p.realized.net} gross={p.realized.gross} tax={p.realized.cgt} cgt={{ paid: p.realized.cgtPaid, refunded: p.realized.cgtRefunded }} />
          <GainCard kind="unrealized" compact title="Unrealized" net={p.unrealized.net} gross={p.unrealized.gross} tax={p.unrealized.tax} />
        </Box>
      </DialogContent>
    </Dialog>
  );
}

const pct = (v, dp = Math.abs(v) < 0.1 ? 4 : 2) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(dp)}%`;

/**
 * The fund's own NAV performance (owner, 2026-11-30): 1 day, month to date, year to date. MUFAP's published (official)
 * figure leads; the app's own, by MUFAP's method, fills in when MUFAP has none (src/lib/mf/fundPerformance.js).
 * Hover — or tap, on a phone — a figure for its period, NAVs and source.
 */
const SHORT = { day: '1D', mtd: 'MTD', ytd: 'YTD' };
const shortDay = (iso) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
function FundPerformance({ perf }) {
  const t = useFx();
  const ann = perf.basis === 'annualized';
  const tone = (v) => (v === null || v === 0 ? t.ink : signColor(t, v));
  return (
    <Box sx={{ mb: 1.5 }}>
      <Typography sx={{ fontSize: '0.72rem', color: t.muted, fontWeight: 650, mb: 0.75 }}>
        Fund performance · {ann ? 'annualized' : 'absolute'}
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: { xs: 0.75, sm: 1.25 } }}>
        {perf.rows.map((r) => {
          const tip = (
            <Box sx={{ fontSize: '0.75rem', display: 'grid', gap: 0.25 }}>
              <b>{r.label}</b>
              {r.from && <span>{fmtDate(r.from)} → {fmtDate(r.to)} · {r.days}d</span>}
              {r.nav && <span>NAV {r.nav.from.toFixed(4)} → {r.nav.to.toFixed(4)}{ann ? ` · actual ${pct(r.nav.absolute)}` : ''}</span>}
              {r.value !== null && <span>{r.source === 'mufap' ? `MUFAP${r.agree ? ' · checked against NAVs' : ''}` : 'Computed from NAVs'}</span>}
              {r.note && <span>{PERF_NOTES[r.note]}</span>}
            </Box>
          );
          return (
            <Tooltip key={r.key} title={tip} arrow enterTouchDelay={0} leaveTouchDelay={5000}>
              <Box tabIndex={0} sx={{ bgcolor: t.surface2, borderRadius: '14px', px: { xs: 1, sm: 1.5 }, py: 1.1, cursor: 'help', minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.66rem', color: t.muted, fontWeight: 600 }}>{SHORT[r.key]}</Typography>
                <Typography data-numeric noWrap sx={{ fontFamily: FONT_NUM, fontSize: { xs: '0.9rem', sm: '0.98rem' }, fontWeight: 650, letterSpacing: '-0.03em', color: tone(r.value) }}>
                  {r.value === null ? '—' : pct(r.value, 2)}
                  {r.value !== null && ann && <Box component="span" sx={{ fontSize: '0.68rem', fontWeight: 500, color: t.muted, letterSpacing: 0 }}> p.a.</Box>}
                </Typography>
                <Typography noWrap sx={{ fontSize: '0.62rem', color: t.muted }}>
                  {r.value === null ? (r.note ? PERF_NOTES[r.note] : 'No figure yet') : `${r.source === 'mufap' ? 'MUFAP' : 'NAV'} · ${shortDay(r.to)}`}
                </Typography>
              </Box>
            </Tooltip>
          );
        })}
      </Box>
    </Box>
  );
}

function Stat({ label, value, sub }) {
  const t = useFx();
  return (
    <Box sx={{ bgcolor: t.surface2, borderRadius: '14px', px: 1.5, py: 1.1 }}>
      <Typography sx={{ fontSize: '0.66rem', color: t.muted, fontWeight: 600 }}>{label}</Typography>
      <Typography data-numeric noWrap sx={{ fontFamily: FONT_NUM, fontSize: '0.98rem', fontWeight: 650, letterSpacing: '-0.03em' }}>{value}</Typography>
      {sub && <Typography sx={{ fontSize: '0.62rem', color: t.muted }}>{sub}</Typography>}
    </Box>
  );
}
