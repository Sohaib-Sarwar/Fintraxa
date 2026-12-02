import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Typography, ButtonBase, Skeleton, useMediaQuery } from '@mui/material';
import {
  DocumentScannerRounded, ShieldOutlined, DonutLargeRounded, TrendingUpRounded, PaymentsOutlined, ReportProblemOutlined,
  LightbulbOutlined, PieChartOutlineRounded, ArrowUpwardRounded, NorthEastRounded, AutoAwesomeRounded,
} from '@mui/icons-material';
import { useFx, Num, FitPage } from '../../components/fx';
import { useAppStore } from '../../store/appStore';
import { useAuthStore } from '../../store/authStore';
import { useProfile } from '../../lib/profile/useProfile';
import { useAiFacts, useAiInsight } from '../../lib/ai/useAi';
import { maskAmounts, askXyro } from '../../lib/ai/text';
import { SERIF } from '../xyro/theme';
import XyroOrb from '../xyro/XyroOrb';
import { ScoreRing, MixBar } from './InsightPanel';
import { AiDrawer } from './AiReviewButton';
import ScanDialog from './ScanDialog';

const QUICK = [
  { q: 'Am I diversified enough?', icon: DonutLargeRounded },
  { q: 'Which dividends are coming up?', icon: PaymentsOutlined },
  { q: 'What is my biggest loser?', icon: TrendingUpRounded },
];
const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
/** Hero figures scale with the screen and stay readable. */
const HERO = { fontSize: 'clamp(1.35rem, 1.9vw, 1.95rem)', fontWeight: 750, letterSpacing: '-0.035em', lineHeight: 1.05 };

/** A tinted version of a solid colour (flat, no gradient). */
const tint = (hex, a) => {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/** Figures inside a sentence in bold ink. */
function Emph({ text }) {
  const t = useFx();
  const hidden = useAppStore((s) => s.hideAmounts);
  const parts = String(maskAmounts(text ?? '', hidden)).split(/(Rs\s?[-•\d,]+(?:\.\d+)?|[+-]?\d[\d,]*(?:\.\d+)?%)/g);
  return parts.map((p, i) => (i % 2 ? <Box key={i} component="b" sx={{ color: t.ink, fontWeight: 650 }}>{p}</Box> : p));
}

/** One tile: a coloured icon badge with the financial term, a hero figure, one short caption, a visual, a link. */
function Tile({ icon: Icon, color, label, hero, heroColor, caption, visual, foot, onFoot, onClick }) {
  const t = useFx();
  const body = (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box sx={{ width: 28, height: 28, borderRadius: '9px', display: 'grid', placeItems: 'center', bgcolor: tint(color, 0.16), color, flexShrink: 0 }}><Icon sx={{ fontSize: 16 }} /></Box>
        <Typography noWrap sx={{ fontSize: '0.74rem', fontWeight: 650, color: t.ink2 }}>{label}</Typography>
      </Box>
      {hero !== undefined && <Num sx={{ ...HERO, display: 'block', mt: 1.5, color: heroColor ?? t.ink }}>{hero}</Num>}
      {caption && <Box sx={{ mt: 0.75, fontSize: '0.78rem', lineHeight: 1.5, color: t.ink2, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{caption}</Box>}
      <Box sx={{ flex: 1, minHeight: 8 }} />
      {visual}
      {foot && (
        <Box component="span" onClick={onFoot ? (e) => { e.stopPropagation(); onFoot(); } : undefined} role={onFoot ? 'button' : undefined} tabIndex={onFoot ? 0 : undefined}
          onKeyDown={onFoot ? (e) => { if (e.key === 'Enter') onFoot(); } : undefined}
          sx={{ mt: 1.25, alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 0.4, fontSize: '0.7rem', fontWeight: 650, color: t.muted, cursor: onFoot ? 'pointer' : 'default', '&:hover': { color } }}>
          {foot}{onFoot && <NorthEastRounded sx={{ fontSize: 12 }} />}
        </Box>
      )}
    </>
  );
  const base = { bgcolor: t.surface, border: `1px solid ${t.border}`, borderRadius: '20px', p: 2, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', textAlign: 'left', boxShadow: t.shadow };
  return onClick
    ? <ButtonBase onClick={onClick} sx={{ ...base, alignItems: 'stretch', fontFamily: 'inherit', transition: 'background-color .2s', '&:hover': { bgcolor: t.surface2 } }}>{body}</ButtonBase>
    : <Box component="section" sx={base}>{body}</Box>;
}

/** Small vertical bars, largest first, in the tile's colour. */
function MiniBars({ data, color }) {
  const t = useFx();
  const max = Math.max(...data.map((d) => d.v), 1);
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 0.75, height: 64 }}>
      {data.map((d, i) => (
        <Box key={d.k} sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.4, minWidth: 0 }}>
          <Box sx={{ width: '100%', maxWidth: 26, height: Math.max(6, (d.v / max) * 46), borderRadius: '6px', bgcolor: i === 0 ? color : tint(color, 0.35) }} />
          <Typography noWrap sx={{ fontSize: '0.56rem', color: t.muted, maxWidth: '100%' }}>{d.k}</Typography>
        </Box>
      ))}
    </Box>
  );
}

const lines = (n) => Array.from({ length: n }, (_, i) => <Skeleton key={i} variant="text" width={`${90 - i * 18}%`} />);
const chip = (t, k, v, c) => (
  <Box key={k} component="span" sx={{ height: 24, px: 1, display: 'inline-flex', alignItems: 'center', gap: 0.5, borderRadius: 999, bgcolor: t.surface2, fontSize: '0.66rem', color: t.muted }}>
    {k} <Num sx={{ color: c ?? t.ink, fontWeight: 650 }}>{v}</Num>
  </Box>
);

/**
 * AI Copilot (owner 2026-12-02: little text, no scrolling, Apple-like, the app's theme, colour with meaning, financial
 * terms, big readable figures; layout after Midday's open-source assistant overview). A greeting, eight tiles — a
 * financial term, a hero figure, one short caption, a small visual, a link to the detail panel — and Ask Xyro.
 * Figures: lib/ai/facts.js; AI text: xyro function.
 */
export default function AiCopilot() {
  const t = useFx();
  const nav = useNavigate();
  const isMobile = useMediaQuery('(max-width:900px)');
  const hidden = useAppStore((s) => s.hideAmounts);
  const user = useAuthStore((s) => s.user);
  const { data: profile } = useProfile();
  const facts = useAiFacts();
  const ready = !facts.loading;
  const review = useAiInsight('portfolio', facts.portfolio, { enabled: ready });
  const ideas = useAiInsight('opportunities', facts.opportunities, { enabled: ready });
  const [drawer, setDrawer] = useState(null);
  const [scanOpen, setScanOpen] = useState(false);
  const name = String(profile?.full_name ?? user?.user_metadata?.full_name ?? '').trim().split(/\s+/)[0] || 'there';
  const [green, blue, amber, violet, pink, teal] = t.series;

  const p = facts.portfolio; const d = p?.diversification; const div = facts.dividends;
  const risk = (review.data?.items ?? []).find((i) => i.tone === 'risk') ?? review.data?.items?.[0];
  const idea = ideas.data?.items?.[0];
  const cand = (facts.opportunities?.candidates ?? []).find((c) => c.symbol === idea?.symbols?.[0]);
  const scoreColor = d ? (d.score >= 70 ? t.pos : d.score >= 45 ? t.warn : t.neg) : t.ink;
  const up = Number(p?.totals.unrealizedPct ?? 0) >= 0;
  const money = (v) => maskAmounts(v, hidden);

  const tiles = p ? [
    <Tile key="health" icon={ShieldOutlined} color={green} label="Diversification score" foot="AI review" onFoot={() => setDrawer('portfolio')}
      caption={<Emph text={`${d.label} · ${d.effectiveHoldings} effective holdings of ${d.holdings}`} />}
      visual={<ScoreRing value={d.score} size={88} stroke={8} caption="of 100" color={scoreColor} />} />,
    <Tile key="conc" icon={PieChartOutlineRounded} color={blue} label="Concentration risk"
      hero={`${d.largestHolding.weightPct}%`} heroColor={d.largestHolding.weightPct > 20 ? t.warn : t.ink}
      caption={<><b style={{ color: t.ink }}>{d.largestHolding.name}</b> is your largest position · top 3 = <b style={{ color: t.ink }}>{d.top3WeightPct}%</b></>}
      visual={<MiniBars color={blue} data={p.holdings.slice(0, 6).map((h) => ({ k: h.symbol ?? h.name.split(' ')[0], v: h.weightPct }))} />}
      foot="Ask Xyro" onFoot={() => askXyro('Which holdings make up most of my portfolio?')} />,
    <Tile key="pnl" icon={TrendingUpRounded} color={up ? green : pink} label="Unrealized P&L"
      hero={money(`${up ? '+' : ''}${p.totals.unrealizedGain}`)} heroColor={up ? t.pos : t.neg}
      caption={<Emph text={`${up ? '+' : ''}${p.totals.unrealizedPct}% on cost basis · market value ${p.totals.investments}`} />}
      foot="Holdings" onFoot={() => nav('/stocks')} />,
    <Tile key="div" icon={PaymentsOutlined} color={teal} label="Dividend income · TTM"
      hero={div ? money(div.last12Months.net) : undefined} heroColor={t.pos}
      caption={div ? `Net of withholding tax · ${div.last12Months.payments} payments · ${div.upcomingCount ? `${div.upcomingCount} announced` : 'none announced'}` : lines(2)}
      visual={div?.last12Months?.byStock?.length ? <MiniBars color={teal} data={div.last12Months.byStock.slice(0, 6).map((x) => ({ k: x.symbol, v: Number(String(x.net).replace(/[^\d.]/g, '')) || 0 }))} /> : null}
      foot="Dividend outlook" onFoot={() => setDrawer('dividends')} />,
    <Tile key="risk" icon={ReportProblemOutlined} color={pink} label="Sector exposure · Gemini"
      hero={`${d.largestSector.weightPct}%`} heroColor={d.largestSector.weightPct > 40 ? t.neg : t.ink}
      caption={risk ? <><b style={{ color: t.ink }}>{d.largestSector.name}.</b> <Emph text={risk.detail} /></> : lines(2)}
      foot="AI review" onFoot={() => setDrawer('portfolio')} />,
    <Tile key="idea" icon={LightbulbOutlined} color={amber} label="Idea to research · Gemini"
      hero={cand?.symbol ?? (idea ? idea.symbols?.[0] : undefined)}
      caption={idea ? <Emph text={`${cand?.sector ?? ''}${cand ? ' · ' : ''}${idea.detail}`} /> : lines(2)}
      visual={cand ? <Box sx={{ display: 'flex', gap: 0.6, flexWrap: 'wrap' }}>
        {chip(t, 'P/E', cand.peRatio)}{chip(t, 'Div. yield', `${cand.dividendYieldPct}%`, t.pos)}
        {chip(t, '1Y', `${cand.change1yPct > 0 ? '+' : ''}${cand.change1yPct}%`, cand.change1yPct >= 0 ? t.pos : t.neg)}
      </Box> : null}
      foot="All ideas" onFoot={() => setDrawer('opportunities')} />,
    <Tile key="mix" icon={DonutLargeRounded} color={violet} label="Asset allocation"
      hero={`${d.equityPct}%`} caption={`Equity · fixed income ${d.fixedIncomePct}% · shares ${p.totals.sharesPct}% of investments`}
      visual={<MixBar parts={p.assetMix} colors={[violet, teal, amber, blue]} />} />,
    <Tile key="scan" icon={DocumentScannerRounded} color={blue} label="Documents · Gemini" onClick={() => setScanOpen(true)}
      hero="Scan" caption="A receipt or bill becomes a transaction: amount, date, merchant and category."
      visual={<Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, alignSelf: 'flex-start', height: 34, px: 1.5, borderRadius: 999, bgcolor: t.inv, color: t.invInk, fontSize: '0.76rem', fontWeight: 650 }}><DocumentScannerRounded sx={{ fontSize: 16 }} />Scan a receipt</Box>} />,
  ] : [];

  return (
    <FitPage sx={{ pb: isMobile ? 4 : 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 2, mb: 2, flexShrink: 0, flexWrap: 'wrap' }}>
        <Box>
          <Typography component="h1" sx={{ fontSize: 'clamp(1.6rem, 2.4vw, 2.2rem)', fontWeight: 750, letterSpacing: '-0.035em', color: t.ink, lineHeight: 1.1 }}>
            {greet()}, <Box component="span" sx={{ fontFamily: SERIF, fontWeight: 500, fontStyle: 'italic', letterSpacing: '-0.01em' }}>{name}</Box>
          </Typography>
          <Typography sx={{ fontSize: '0.84rem', color: t.ink2, mt: 0.6 }}>Here’s what Xyro sees in your portfolio today.</Typography>
        </Box>
        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, height: 30, px: 1.25, borderRadius: 999, bgcolor: t.surface2, color: t.ink2, fontSize: '0.7rem', fontWeight: 600 }}>
          <AutoAwesomeRounded sx={{ fontSize: 14 }} />Gemini · every figure checked against your data
        </Box>
      </Box>

      {ready && !p ? (
        <Tile icon={ShieldOutlined} color={green} label="Getting started" caption="Add shares or mutual funds and Xyro will review them here." />
      ) : (
        <Box sx={{ flex: 1, minHeight: 0, display: 'grid', gap: 1.5, gridTemplateColumns: isMobile ? 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))' : 'repeat(4, minmax(0, 1fr))', gridAutoRows: isMobile ? 'minmax(200px, auto)' : 'minmax(0, 1fr)' }}>
          {p ? tiles : Array.from({ length: 8 }, (_, i) => <Skeleton key={i} variant="rounded" sx={{ borderRadius: '20px', height: '100%', minHeight: 160 }} />)}
        </Box>
      )}

      <Box sx={{ flexShrink: 0, mt: 1.75, display: 'flex', flexDirection: 'column', gap: 1, alignItems: 'center' }}>
        <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', justifyContent: 'center' }}>
          {QUICK.map(({ q, icon: Icon }) => (
            <ButtonBase key={q} onClick={() => askXyro(q)} sx={{ height: 32, px: 1.25, gap: 0.6, borderRadius: 999, border: `1px solid ${t.border}`, bgcolor: t.surface, color: t.ink2, fontSize: '0.72rem', fontWeight: 600, fontFamily: 'inherit', '&:hover': { color: t.ink, bgcolor: t.surface2 } }}>
              <Icon sx={{ fontSize: 15 }} />{q}
            </ButtonBase>
          ))}
        </Box>
        <ButtonBase onClick={() => window.dispatchEvent(new Event('fintraxa:open-xyro'))} aria-label="Ask Xyro"
          sx={{ width: '100%', maxWidth: 760, height: 52, px: 1, pl: 1.25, gap: 1.25, borderRadius: 999, justifyContent: 'flex-start', bgcolor: t.surface, border: `1px solid ${t.border}`, boxShadow: t.shadow, fontFamily: 'inherit', '&:hover': { bgcolor: t.surface2 } }}>
          <XyroOrb size={30} />
          <Typography sx={{ flex: 1, textAlign: 'left', fontSize: '0.86rem', color: t.muted }}>Ask Xyro about your portfolio…</Typography>
          <Box sx={{ width: 36, height: 36, borderRadius: '50%', display: 'grid', placeItems: 'center', bgcolor: t.inv, color: t.invInk }}><ArrowUpwardRounded sx={{ fontSize: 19 }} /></Box>
        </ButtonBase>
      </Box>

      <AiDrawer topic={drawer ?? 'portfolio'} open={!!drawer} onClose={() => setDrawer(null)} />
      <ScanDialog open={scanOpen} onClose={() => setScanOpen(false)} />
    </FitPage>
  );
}
