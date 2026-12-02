/**
 * AI insights in React: the facts (lib/ai/facts.js) from the app's own cached queries, and the calls to the xyro
 * function. Answers are cached per user, topic and day (persisted with the rest of the query cache), so opening a page
 * again costs no AI call; Refresh asks again.
 */
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../../store/authStore';
import { usePsxPortfolio } from '../psx/usePsxPortfolio';
import { useMfAnalysis } from '../mf/useMfPortfolio';
import { useDividends } from '../psx/useDividends';
import { useUpcomingDividends } from '../psx/useUpcomingDividends';
import { useProfile } from '../profile/useProfile';
import { psxStocksQuery, mufapFundsQuery } from '../marketQueries';
import { ALL_TIME_START, todayIso } from '../dateRange';
import { callXyro } from '../xyro/server';
import { boardMap, portfolioFacts, dividendFacts, opportunityFacts } from './facts';

const DAY_MS = 24 * 60 * 60 * 1000;
const rowsOf = (payload) => payload?.data ?? (Array.isArray(payload) ? payload : []);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Facts for every topic, plus the held companies for news. null while the data loads. */
export function useAiFacts() {
  const today = todayIso();
  const allTime = useMemo(() => ({ id: 'all', start: ALL_TIME_START, end: today }), [today]);
  const { portfolio: psx, isLoading: psxLoading } = usePsxPortfolio(allTime);
  const { analysis: mf, ledger, isLoading: mfLoading } = useMfAnalysis(allTime);
  const { all: received, isLoading: divLoading } = useDividends();
  const upcoming = useUpcomingDividends();
  const { data: profile } = useProfile();
  const stocksBoard = useQuery(psxStocksQuery());
  const fundsBoard = useQuery(mufapFundsQuery());
  const loading = psxLoading || mfLoading || divLoading || upcoming.isLoading || stocksBoard.isLoading;

  return useMemo(() => {
    if (loading) return { loading: true };
    const board = boardMap(rowsOf(stocksBoard.data));
    const mufap = rowsOf(fundsBoard.data);
    const bySlug = new Map(mufap.map((f) => [f.slug, f]));
    const byName = new Map(mufap.map((f) => [norm(f.fund_name), f]));
    const fundRows = new Map((ledger?.funds ?? []).map((f) => [f.id, f]));
    const funds = (mf?.allPositions ?? []).map((p) => {
      const f = fundRows.get(p.fundId);
      const quote = (f?.mufap_slug && bySlug.get(f.mufap_slug)) || byName.get(norm(p.fundName)) || null;
      return { ...p, category: p.category ?? f?.category ?? quote?.category ?? null, return1y: quote?.returns?.d365 ?? null };
    });
    const stocks = psx?.allPositions ?? [];
    const portfolio = portfolioFacts({ today, stocks, funds, board });
    const dividends = stocks.some((p) => p.isOpen) || (received ?? []).length
      ? dividendFacts({ today, upcoming: upcoming.data ?? [], received: received ?? [], stocks, board, filerStatus: profile?.filer_status })
      : null;
    const opportunities = portfolio ? opportunityFacts({ today, stocks, funds, board, mufap }) : null;
    const newsHoldings = stocks.filter((p) => p.isOpen && Number(p.value) > 0)
      .sort((a, b) => Number(b.value) - Number(a.value)).slice(0, 6)
      .map((p) => ({ symbol: p.symbol, name: board.get(String(p.symbol).toUpperCase())?.name ?? p.companyName ?? p.symbol }));
    return { loading: false, today, portfolio, dividends, opportunities, newsHoldings };
  }, [loading, stocksBoard.data, fundsBoard.data, ledger, mf, psx, received, upcoming.data, profile?.filer_status, today]);
}

/** One topic's insight: { data: { headline, items, model, at }, isFetching, error, refresh }. */
export function useAiInsight(topic, facts, { enabled = true } = {}) {
  const uid = useAuthStore((s) => s.user?.id);
  const qc = useQueryClient();
  const key = ['ai-insight', topic, uid, todayIso()];
  const q = useQuery({
    queryKey: key,
    enabled: enabled && !!uid && !!facts,
    staleTime: 12 * 60 * 60 * 1000,
    gcTime: DAY_MS,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => callXyro('insights', { topic, facts }, { signal }),
  });
  return { ...q, refresh: () => qc.fetchQuery({ queryKey: key, queryFn: ({ signal }) => callXyro('insights', { topic, facts }, { signal }), staleTime: 0 }) };
}

/** News on the user's biggest holdings, grounded with Google Search. */
export function useAiNews(holdings, { enabled = true } = {}) {
  const uid = useAuthStore((s) => s.user?.id);
  const qc = useQueryClient();
  const symbols = (holdings ?? []).map((h) => h.symbol).join(',');
  const key = ['ai-news', uid, todayIso(), symbols];
  const fetchNews = ({ signal }) => callXyro('news', { holdings }, { signal });
  const q = useQuery({
    queryKey: key,
    enabled: enabled && !!uid && !!holdings?.length,
    staleTime: 12 * 60 * 60 * 1000,
    gcTime: DAY_MS,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: fetchNews,
  });
  return { ...q, refresh: () => qc.fetchQuery({ queryKey: key, queryFn: fetchNews, staleTime: 0 }) };
}

/** Read a receipt, bill or bank alert: { file: { mime, data }, categories: { expense, income } } → a draft. */
export function useDocumentScan() {
  return useMutation({ mutationFn: (payload) => callXyro('scan', payload) });
}
