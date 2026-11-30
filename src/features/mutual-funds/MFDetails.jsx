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
 * The fund's own NAV performance (owner, 2026-11-30): latest day, month to date, year to date (since 1 July), computed
 * from the NAVs the app holds (src/lib/mf/fundPerformance.js), annualized for money-market / income funds as MUFAP
 * reports them; hover a figure for its dates, NAVs and MUFAP's published return.
 */
function FundPerformance({ perf }) {
  const t = useFx();
  const ann = perf.basis === 'annualized';
  const tone = (v) => (v === null || v === 0 ? t.ink : signColor(t, v));
  return (
    <Box sx={{ mb: 1.5 }}>
      <Typography sx={{ fontSize: '0.72rem', color: t.muted, fontWeight: 650, mb: 0.75 }}>
        Fund performance · {ann ? 'annualized' : 'absolute'}
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1.25 }}>
        {perf.rows.map((r) => {
          const w = r.ours;
          const tip = (
            <Box sx={{ fontSize: '0.75rem', display: 'grid', gap: 0.25 }}>
              {w && <span>{fmtDate(w.from)} → {fmtDate(w.to)} · {w.days} day{w.days === 1 ? '' : 's'}</span>}
              {w && <span>NAV {w.fromNav.toFixed(4)} → {w.toNav.toFixed(4)}{ann ? ` · ${pct(w.absolute)} over the period` : ''}</span>}
              {r.mufap !== null && <span>MUFAP{perf.mufap?.asOf ? ` (${fmtDate(perf.mufap.asOf)})` : ''}: {pct(r.mufap, 2)}{ann ? ' p.a.' : ''}</span>}
              {r.agree !== null && <b>{r.agree ? 'Matches' : 'Differs from'} MUFAP for {perf.mufap?.asOf ? fmtDate(perf.mufap.asOf) : 'its date'}</b>}
              {r.note && <span>{PERF_NOTES[r.note]}{r.note === 'stale' && perf.latest ? ` (${fmtDate(perf.latest)})` : ''}</span>}
            </Box>
          );
          return (
            <Tooltip key={r.key} title={tip} arrow>
              <Box tabIndex={0} sx={{ bgcolor: t.surface2, borderRadius: '14px', px: 1.5, py: 1.1, cursor: 'help' }}>
                <Typography sx={{ fontSize: '0.66rem', color: t.muted, fontWeight: 600 }}>{r.label}</Typography>
                <Typography data-numeric noWrap sx={{ fontFamily: FONT_NUM, fontSize: '0.98rem', fontWeight: 650, letterSpacing: '-0.03em', color: tone(r.value) }}>
                  {r.value === null ? '—' : `${pct(r.value, 2)}${ann ? ' p.a.' : ''}`}
                </Typography>
                <Typography sx={{ fontSize: '0.62rem', color: t.muted }}>{r.source === 'mufap' ? 'MUFAP' : w ? `to ${fmtDate(w.to)}` : 'not enough prices'}</Typography>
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
