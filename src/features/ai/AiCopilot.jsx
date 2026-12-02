import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Typography, ButtonBase, Link, useMediaQuery } from '@mui/material';
import { AutoAwesomeRounded, DocumentScannerRounded, ForumRounded } from '@mui/icons-material';
import { useFx, PageHeader, FxCard, Num } from '../../components/fx';
import { useAppStore } from '../../store/appStore';
import { useAiFacts, useAiInsight, useAiNews } from '../../lib/ai/useAi';
import { InsightBody, AiMeta, AiFootnote, AiLoading, AiError } from './InsightPanel';
import { maskAmounts } from '../../lib/ai/text';
import ScanDialog from './ScanDialog';

const openXyro = () => window.dispatchEvent(new Event('fintraxa:open-xyro'));
const shortDate = (iso) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');

/**
 * AI Copilot (owner, 2026-12-02): the portfolio read by Gemini, grounded in figures Fintraxa computes itself.
 * Diversification and the dividend table are exact (lib/ai/facts.js); the reviews, ideas and news are model-written
 * through the xyro function (server key, daily allowance, numbers checked against the facts). Flat cards in the app's
 * theme; no gradients or coloured bars.
 */
export default function AiCopilot() {
  const t = useFx();
  const isMobile = useMediaQuery('(max-width:900px)');
  const facts = useAiFacts();
  const [scanOpen, setScanOpen] = useState(false);
  const review = useAiInsight('portfolio', facts.portfolio, { enabled: !facts.loading });
  const dividends = useAiInsight('dividends', facts.dividends, { enabled: !facts.loading });
  const ideas = useAiInsight('opportunities', facts.opportunities, { enabled: !facts.loading });
  const news = useAiNews(facts.newsHoldings, { enabled: !facts.loading });

  const pill = (label, Icon, onClick, primary = false) => (
    <ButtonBase onClick={onClick} sx={{
      height: 36, px: 1.6, gap: 0.75, borderRadius: 999, fontSize: '0.78rem', fontWeight: 650, fontFamily: 'inherit',
      ...(primary ? { bgcolor: t.inv, color: t.invInk } : { border: `1px solid ${t.border}`, color: t.ink, bgcolor: t.surface }),
    }}>
      <Icon sx={{ fontSize: 17 }} />{label}
    </ButtonBase>
  );

  const noHoldings = !facts.loading && !facts.portfolio;

  return (
    <Box sx={{ pb: 4 }}>
      <PageHeader title="AI Copilot" filter={false}
        icon={<Box sx={{ width: 34, height: 34, borderRadius: '10px', display: 'grid', placeItems: 'center', bgcolor: t.surface2, border: `1px solid ${t.border}` }}><AutoAwesomeRounded sx={{ fontSize: 19, color: t.ink }} /></Box>}
        sub="Gemini reads the figures Fintraxa computes from your records"
        actions={<>{pill(isMobile ? 'Scan' : 'Scan a receipt', DocumentScannerRounded, () => setScanOpen(true))}{pill('Ask Xyro', ForumRounded, openXyro, true)}</>} />

      {noHoldings ? (
        <FxCard>
          <Typography sx={{ fontSize: '0.9rem', fontWeight: 650, color: t.ink }}>Add shares or mutual funds to get a portfolio review</Typography>
          <Typography sx={{ fontSize: '0.8rem', color: t.ink2, mt: 0.5 }}>Xyro still answers questions about your income and spending, and can read receipts for you.</Typography>
        </FxCard>
      ) : (
        <Box sx={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(300px, 380px) minmax(0, 1fr)', gap: 2, alignItems: 'start' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <DiversificationCard facts={facts} />
            <UpcomingCard facts={facts} />
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <FxCard title="Portfolio review" right={<AiMeta data={review.data} fetching={review.isFetching} onRefresh={review.refresh} />}>
              <InsightBody query={review} loadingLabel="Gemini is reviewing your holdings" />
              <AiFootnote />
            </FxCard>
            <FxCard title="Dividend outlook" right={<AiMeta data={dividends.data} fetching={dividends.isFetching} onRefresh={dividends.refresh} />}>
              <InsightBody query={dividends} loadingLabel="Gemini is reading your dividends" empty={!facts.loading && !facts.dividends
                ? <Typography sx={{ fontSize: '0.8rem', color: t.muted }}>No shares held, so no dividends to look at.</Typography> : null} />
            </FxCard>
            <IdeasCard facts={facts} query={ideas} />
            <NewsCard holdings={facts.newsHoldings} query={news} loading={facts.loading} />
          </Box>
        </Box>
      )}
      <ScanDialog open={scanOpen} onClose={() => setScanOpen(false)} />
    </Box>
  );
}

/** A label and a thin neutral bar. */
function Bar({ label, value, pct }) {
  const t = useFx();
  return (
    <Box sx={{ py: 0.6 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
        <Typography noWrap sx={{ fontSize: '0.76rem', color: t.ink2, minWidth: 0 }}>{label}</Typography>
        <Num sx={{ fontSize: '0.76rem', color: t.ink, flexShrink: 0 }}>{value}</Num>
      </Box>
      <Box sx={{ mt: 0.5, height: 4, borderRadius: 2, bgcolor: t.track, overflow: 'hidden' }}>
        <Box sx={{ height: '100%', width: `${Math.max(1.5, Math.min(100, pct))}%`, bgcolor: t.ink2, borderRadius: 2 }} />
      </Box>
    </Box>
  );
}

function DiversificationCard({ facts }) {
  const t = useFx();
  const p = facts.portfolio;
  if (facts.loading || !p) return <FxCard title="Diversification"><AiLoading label="Working out your mix" rows={2} /></FxCard>;
  const d = p.diversification;
  const stat = (label, value) => (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: '0.66rem', color: t.muted }}>{label}</Typography>
      <Num sx={{ fontSize: '0.9rem', fontWeight: 650, color: t.ink }}>{value}</Num>
    </Box>
  );
  return (
    <FxCard title="Diversification" right={<Typography sx={{ fontSize: '0.68rem', color: t.muted }}>Calculated, not AI</Typography>}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75 }}>
        <Num sx={{ fontSize: '2.6rem', fontWeight: 750, color: t.ink, lineHeight: 1 }}>{d.score}</Num>
        <Typography sx={{ fontSize: '0.86rem', color: t.muted }}>/ 100</Typography>
      </Box>
      <Typography sx={{ fontSize: '0.84rem', fontWeight: 650, color: t.ink, mt: 0.5 }}>{d.label}</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 1, mt: 1.5, pb: 1.5, borderBottom: `1px solid ${t.hairline}` }}>
        {stat('Holdings', `${d.holdings}`)}
        {stat('Largest', `${d.largestHolding.weightPct}%`)}
        {stat('Top 3', `${d.top3WeightPct}%`)}
      </Box>
      <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, color: t.muted, mt: 1.5, mb: 0.25 }}>Asset mix</Typography>
      {p.assetMix.map((a) => <Bar key={a.name} label={a.name} value={`${a.weightPct}%`} pct={a.weightPct} />)}
      <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, color: t.muted, mt: 1.5, mb: 0.25 }}>Largest sectors</Typography>
      {p.sectors.slice(0, 5).map((s) => <Bar key={s.name} label={s.name} value={`${s.weightPct}%`} pct={s.weightPct} />)}
      <Typography sx={{ fontSize: '0.66rem', color: t.muted, mt: 1.25, lineHeight: 1.5 }}>
        Score out of 100: how evenly your money is spread across holdings (50), across sectors and fund types (30), and
        whether shares make up between 30% and 80% of it (20).
      </Typography>
    </FxCard>
  );
}

function UpcomingCard({ facts }) {
  const t = useFx();
  const hidden = useAppStore((s) => s.hideAmounts);
  const d = facts.dividends;
  if (facts.loading) return <FxCard title="Upcoming dividends"><AiLoading label="Checking announcements" rows={2} /></FxCard>;
  const rows = d?.upcoming ?? [];
  return (
    <FxCard title="Upcoming dividends" right={rows.length ? <Num sx={{ fontSize: '0.8rem', fontWeight: 650, color: t.ink }}>{maskAmounts(d.expectedNet, hidden)}</Num> : null}>
      {rows.length ? rows.map((u) => (
        <Box key={`${u.symbol}-${u.bookClosure}`} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, py: 1, borderTop: `1px solid ${t.hairline}`, '&:first-of-type': { borderTop: 0, pt: 0 } }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.82rem', fontWeight: 650, color: t.ink }}>{u.symbol} <Box component="span" sx={{ fontWeight: 500, color: t.muted }}>· {u.type} · {u.perShare}/share</Box></Typography>
            <Typography sx={{ fontSize: '0.7rem', color: t.ink2, mt: 0.25 }}>
              {u.lastDayToHold ? `Hold until ${shortDate(u.lastDayToHold)}` : u.bookClosure ? `Book closure ${u.bookClosure}` : 'Dates to follow'}
              {u.expectedBy ? ` · paid by ${shortDate(u.expectedBy)}` : ''}
            </Typography>
          </Box>
          <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
            <Num sx={{ fontSize: '0.82rem', fontWeight: 650, color: t.ink }}>{maskAmounts(u.netExpected, hidden)}</Num>
            <Typography sx={{ fontSize: '0.66rem', color: t.muted }}>after {maskAmounts(u.tax, hidden)} tax</Typography>
          </Box>
        </Box>
      )) : <Typography sx={{ fontSize: '0.8rem', color: t.muted }}>No dividends announced for your shares right now. Fintraxa checks PSX every night.</Typography>}
      {d?.last12Months?.payments > 0 && (
        <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1.25, pt: 1.25, borderTop: `1px solid ${t.hairline}` }}>
          <Typography sx={{ fontSize: '0.74rem', color: t.ink2 }}>Received, last 12 months</Typography>
          <Num sx={{ fontSize: '0.78rem', fontWeight: 650, color: t.ink }}>{maskAmounts(d.last12Months.net, hidden)}</Num>
        </Box>
      )}
    </FxCard>
  );
}

function IdeasCard({ facts, query }) {
  const t = useFx();
  const nav = useNavigate();
  const o = facts.opportunities;
  const byName = new Map((o?.candidates ?? []).map((c) => [c.symbol, c]));
  const shown = [...new Set((query.data?.items ?? []).flatMap((i) => i.symbols ?? []))].map((s) => byName.get(s)).filter(Boolean);
  return (
    <FxCard title="Ideas to research" right={<AiMeta data={query.data} fetching={query.isFetching} onRefresh={query.refresh} />}>
      <InsightBody query={query} loadingLabel="Screening the market for gaps in your portfolio"
        empty={!facts.loading && o && !o.candidates.length && !o.fundCandidates.length
          ? <Typography sx={{ fontSize: '0.8rem', color: t.muted }}>No shares or funds passed the screen today.</Typography> : null} />
      {shown.length > 0 && (
        <Box sx={{ mt: 1.5, overflowX: 'auto', scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' } }}>
          <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', minWidth: 420, '& td, & th': { py: 0.75, px: 0.5, fontSize: '0.74rem', borderTop: `1px solid ${t.hairline}`, textAlign: 'right', whiteSpace: 'nowrap' }, '& th': { color: t.muted, fontWeight: 600, borderTop: 0 }, '& td:first-of-type, & th:first-of-type': { textAlign: 'left' } }}>
            <thead><tr><th>Share</th><th>Sector</th><th>P/E</th><th>Dividend yield</th><th>1 year</th></tr></thead>
            <tbody>
              {shown.map((c) => (
                <Box component="tr" key={c.symbol} onClick={() => nav('/stocks/shares')} sx={{ cursor: 'pointer', '&:hover td': { color: t.ink } }}>
                  <td><Box component="b" sx={{ color: t.ink }}>{c.symbol}</Box></td>
                  <Box component="td" sx={{ color: t.ink2, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.sector}</Box>
                  <td><Num>{c.peRatio ?? '–'}</Num></td>
                  <td><Num>{c.dividendYieldPct ?? '–'}%</Num></td>
                  <td><Num>{c.change1yPct ?? '–'}%</Num></td>
                </Box>
              ))}
            </tbody>
          </Box>
        </Box>
      )}
      <AiFootnote>
        Screened by Fintraxa from today’s PSX and MUFAP data: KSE-100 shares in sectors you don’t hold, P/E up to 15, dividend
        yield 4% or more, actively traded; funds in asset classes you don’t hold. Ideas to research, not recommendations.
      </AiFootnote>
    </FxCard>
  );
}

function NewsCard({ holdings, query, loading }) {
  const t = useFx();
  const items = query.data?.items ?? [];
  let body;
  if (!loading && !holdings?.length) body = <Typography sx={{ fontSize: '0.8rem', color: t.muted }}>News appears here for the shares you hold.</Typography>;
  else if (loading || query.isLoading || (query.isFetching && !query.data)) body = <AiLoading label="Searching recent news on your shares" rows={3} />;
  else if (query.error && !query.data) body = <AiError error={query.error} onRetry={query.refresh} />;
  else if (!items.length) body = <Typography sx={{ fontSize: '0.8rem', color: t.muted }}>Nothing new found for your shares in the last month.</Typography>;
  else {
    body = items.map((n, i) => (
      <Box key={i} sx={{ py: 1.1, borderTop: `1px solid ${t.hairline}`, '&:first-of-type': { borderTop: 0, pt: 0 } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
          <Box component="span" sx={{ height: 20, px: 0.8, display: 'inline-flex', alignItems: 'center', borderRadius: 999, border: `1px solid ${t.border}`, fontSize: '0.66rem', fontWeight: 700, color: t.ink2 }}>{n.symbol}</Box>
          <Typography sx={{ fontSize: '0.68rem', color: n.kind === 'upcoming' ? t.ink : t.muted, fontWeight: n.kind === 'upcoming' ? 650 : 500 }}>
            {n.kind === 'upcoming' ? 'Upcoming' : 'News'}{n.date ? ` · ${shortDate(n.date)}` : ''}{n.source ? ` · ${n.source}` : ''}
          </Typography>
        </Box>
        <Typography sx={{ fontSize: '0.84rem', fontWeight: 650, color: t.ink, mt: 0.5, lineHeight: 1.35 }}>{n.title}</Typography>
        {n.summary && <Typography sx={{ fontSize: '0.78rem', color: t.ink2, mt: 0.3, lineHeight: 1.55 }}>{n.summary}</Typography>}
      </Box>
    ));
  }
  return (
    <FxCard title="News on your shares" right={<AiMeta data={query.data} fetching={query.isFetching} onRefresh={holdings?.length ? query.refresh : null} />}>
      {body}
      {query.data?.sources?.length > 0 && (
        <Box sx={{ mt: 1.25, pt: 1.25, borderTop: `1px solid ${t.hairline}` }}>
          <Typography sx={{ fontSize: '0.68rem', fontWeight: 600, color: t.muted, mb: 0.5 }}>Sources (Google Search)</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, columnGap: 1.25 }}>
            {query.data.sources.map((s) => (
              <Link key={s.uri} href={s.uri} target="_blank" rel="noopener noreferrer" underline="hover" sx={{ fontSize: '0.72rem', color: t.ink2 }}>{s.title}</Link>
            ))}
          </Box>
          {query.data.queries?.length > 0 && (
            <Typography sx={{ fontSize: '0.66rem', color: t.muted, mt: 0.75 }}>
              Searched:{' '}
              {query.data.queries.map((q, i) => (
                <span key={q}>{i ? ', ' : ''}<Link href={`https://www.google.com/search?q=${encodeURIComponent(q)}`} target="_blank" rel="noopener noreferrer" underline="hover" sx={{ color: t.muted }}>{q}</Link></span>
              ))}
            </Typography>
          )}
        </Box>
      )}
      <AiFootnote>Found with Gemini and Google Search; check the source before acting on anything here.</AiFootnote>
    </FxCard>
  );
}
