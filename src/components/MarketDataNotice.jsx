import { useState } from 'react';
import { Box, IconButton, Typography } from '@mui/material';
import { CloseRounded, WarningAmberRounded } from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { staleFeeds, staleHoldings, expectedSession } from '../lib/market/health';
import { useFx } from './fx';

const fmt = (iso) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'never');
const KEY = 'fintraxa.marketNotice.dismissed';

/**
 * A quiet warning when a price behind this page is old: one of the user's own holdings (`funds` / `stocks`, the engines'
 * positions at `asOf`), or a market feed the page draws (`feeds`: the KSE-100 index, public.market_feed_health).
 * Dismissed for the day; shows again the next day if still behind. Renders nothing while everything is current.
 */
export default function MarketDataNotice({ funds, stocks, asOf = null, feeds = [] }) {
  const t = useFx();
  const today = expectedSession();
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(KEY) === today; } catch { return false; } });
  const { data } = useQuery({
    queryKey: ['market-feed-health'],
    staleTime: 15 * 60_000,
    enabled: feeds.length > 0,
    queryFn: async () => {
      const { data: rows, error } = await supabase.rpc('market_feed_health');
      if (error) throw error;
      return rows ?? [];
    },
  });
  const held = staleHoldings({ funds, stocks, asOf });
  const stale = [
    ...held.slice(0, 3).map((h) => ({ name: h.name, latest: h.date })),
    ...(held.length > 3 ? [{ name: `${held.length - 3} more`, latest: held[3].date }] : []),
    ...(data ? staleFeeds(data, new Date()).filter((f) => feeds.includes(f.feed)) : []),
  ];
  if (!stale.length || dismissed) return null;
  const dismiss = () => { try { localStorage.setItem(KEY, today); } catch { /* private mode */ } setDismissed(true); };

  return (
    <Box role="status" sx={{
      display: 'flex', alignItems: 'flex-start', gap: 1.25, mb: 1.5, px: 1.75, py: 1.25, borderRadius: '16px',
      bgcolor: t.warnSoft, border: `1px solid ${t.border}`, color: t.ink, flexShrink: 0,
    }}>
      <WarningAmberRounded sx={{ fontSize: 20, color: t.warn, mt: '1px' }} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: '0.82rem', fontWeight: 650 }}>Some prices are out of date</Typography>
        <Typography sx={{ fontSize: '0.74rem', color: t.ink2, lineHeight: 1.45 }}>
          {stale.map((f) => `${f.name}: last ${fmt(f.latest)}`).join(' · ')}. Values use the last prices received.
        </Typography>
      </Box>
      <IconButton size="small" aria-label="Dismiss for today" onClick={dismiss}><CloseRounded fontSize="small" /></IconButton>
    </Box>
  );
}
