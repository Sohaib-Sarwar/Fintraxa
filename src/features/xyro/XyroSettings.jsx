import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Box, Typography, IconButton, ButtonBase, CircularProgress } from '@mui/material';
import { CheckCircleRounded, LockRounded, BoltRounded, RefreshRounded, MemoryRounded } from '@mui/icons-material';
import { useAuthStore } from '../../store/authStore';
import { useAppStore } from '../../store/appStore';
import { useFx, PillSelect } from '../../components/fx';
import { supabase } from '../../lib/supabase';
import { setModel, clearSessions, getSessions, useXyroConfig } from '../../lib/xyro/storage';
import { listModels } from '../../lib/xyro/gemini';
import { xyroConnection } from '../../lib/xyro/server';
import { setCachedModels, getCachedModels, modelOptions } from '../../lib/xyro/models';
import XyroOrb from './XyroOrb';

/** Daily allowance per action; the same numbers as LIMITS in supabase/functions/xyro/handler.js. */
const ALLOWANCE = [
  { action: 'chat', label: 'Questions', limit: 150 },
  { action: 'insights', label: 'Insights', limit: 60 },
  { action: 'news', label: 'News look-ups', limit: 20 },
  { action: 'scan', label: 'Document scans', limit: 40 },
];
const todayPkt = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);

/**
 * Settings, Xyro AI. Xyro runs on Fintraxa's own Gemini key, kept on the server (Edge Function `xyro`), so there is
 * nothing to paste (owner, 2026-12-02). Shows the connection, today's allowance, the model and the chat history.
 */
export default function XyroSettings() {
  const t = useFx();
  const uid = useAuthStore((s) => s.user?.id);
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const showConfirm = useAppStore((s) => s.showConfirm);
  const { model } = useXyroConfig(uid);
  const [catalog, setCatalog] = useState(() => getCachedModels(uid));
  const [refreshing, setRefreshing] = useState(false);
  const [chats, setChats] = useState(() => getSessions(uid).length);

  const usage = useQuery({
    queryKey: ['ai-usage', uid, todayPkt()],
    enabled: !!uid,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('ai_usage').select('action, calls').eq('user_id', uid).eq('day', todayPkt());
      if (error) throw error;
      return Object.fromEntries((data ?? []).map((r) => [r.action, r.calls]));
    },
  });

  // Look for newer models (Google adds and retires them); a chosen model that is gone goes back to automatic.
  const refresh = async () => {
    setRefreshing(true);
    try {
      const next = setCachedModels(uid, await listModels(await xyroConnection()));
      setCatalog(next);
      if (model !== 'auto' && !next.ids.includes(model)) { setModel(uid, 'auto'); showSnackbar(`${model} is no longer available. Xyro is back on automatic.`, 'info'); }
      else showSnackbar('Model list updated', 'success');
    } catch (e) { showSnackbar(e.message, 'error'); } finally { setRefreshing(false); }
  };
  const options = modelOptions(catalog);
  const fastest = options[0] ?? null;
  const nameOf = (id) => catalog?.labels?.[id] ?? id;
  const inUse = model === 'auto' ? fastest : model;

  const clear = () => showConfirm('Clear chat history', 'Every Xyro chat saved on this device will be deleted. This cannot be undone.', () => {
    clearSessions(uid); setChats(0); showSnackbar('Chat history cleared', 'success');
  });

  const label = (text) => <Box component="span" sx={{ fontSize: '0.7rem', fontWeight: 600, color: t.muted }}>{text}</Box>;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1.5, borderRadius: '16px', bgcolor: t.surface2, border: `1px solid ${t.border}` }}>
        <XyroOrb size={44} />
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: t.ink }}>Xyro, your money assistant</Typography>
          <Typography sx={{ fontSize: '0.74rem', color: t.ink2 }}>Ask about your income, spending, funds, shares and dividends in plain words.</Typography>
        </Box>
      </Box>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        {label('Connection')}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.25, py: 1.1, borderRadius: '12px', border: `1px solid ${t.border}`, maxWidth: 480 }}>
          <CheckCircleRounded sx={{ fontSize: 18, color: t.pos }} />
          <Typography sx={{ fontSize: '0.8rem', color: t.ink }}>Ready. Xyro runs on Fintraxa’s server with Google Gemini; no API key needed.</Typography>
        </Box>
      </Box>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        {label('Today’s allowance')}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, 1fr)' }, gap: 1, maxWidth: 560 }}>
          {ALLOWANCE.map((a) => {
            const used = usage.data?.[a.action] ?? 0;
            return (
              <Box key={a.action} sx={{ p: 1.1, borderRadius: '12px', bgcolor: t.surface2 }}>
                <Typography sx={{ fontSize: '0.68rem', color: t.muted }}>{a.label}</Typography>
                <Typography sx={{ fontSize: '0.86rem', fontWeight: 650, color: t.ink, fontVariantNumeric: 'tabular-nums' }}>
                  {usage.isLoading ? '…' : used}<Box component="span" sx={{ color: t.muted, fontWeight: 500 }}> / {a.limit}</Box>
                </Typography>
                <Box sx={{ mt: 0.75, height: 3, borderRadius: 2, bgcolor: t.track, overflow: 'hidden' }}>
                  <Box sx={{ height: '100%', width: `${Math.min(100, (used / a.limit) * 100)}%`, bgcolor: t.ink2 }} />
                </Box>
              </Box>
            );
          })}
        </Box>
        <Typography sx={{ fontSize: '0.7rem', color: t.muted }}>Resets at midnight (Pakistan time).</Typography>
      </Box>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        {label('Model')}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, maxWidth: 480 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <PillSelect value={options.includes(model) || model === 'auto' ? model : 'auto'} onChange={(v) => setModel(uid, v)} label="Model" width="100%"
              items={[
                { value: 'auto', label: fastest ? `Automatic: fastest (${fastest})` : 'Automatic: fastest available', icon: <BoltRounded sx={{ fontSize: 17, color: t.ink2 }} /> },
                ...options.map((id) => ({ value: id, label: nameOf(id) === id ? id : `${nameOf(id)} (${id})`, icon: <MemoryRounded sx={{ fontSize: 16, color: t.muted }} /> })),
              ]} />
          </Box>
          <IconButton onClick={refresh} disabled={refreshing} aria-label="Check for newer models" title="Check for newer models" sx={{ border: `1px solid ${t.border}`, width: 34, height: 34 }}>
            {refreshing ? <CircularProgress size={15} /> : <RefreshRounded sx={{ fontSize: 18 }} />}
          </IconButton>
        </Box>
        <Typography sx={{ fontSize: '0.72rem', color: t.ink2, maxWidth: 480, lineHeight: 1.5 }}>
          {inUse ? <>In use: <Box component="b" sx={{ color: t.ink }}>{nameOf(inUse)}</Box>. </> : 'Xyro picks the fastest model on your first question. '}
          {model === 'auto' ? 'Automatic follows the fastest available model as Google adds or retires them; a busy model hands over to the next.' : 'If this model is retired, Xyro falls back to the fastest available.'}
        </Typography>
      </Box>

      <Box sx={{ display: 'flex', gap: 1.25, p: 1.5, borderRadius: '14px', bgcolor: t.surface2 }}>
        <LockRounded sx={{ fontSize: 18, color: t.muted, mt: 0.1 }} />
        <Typography sx={{ fontSize: '0.74rem', color: t.ink2, lineHeight: 1.55 }}>
          When you ask Xyro something, a summary of your Fintraxa data and your question go through Fintraxa’s server to Google Gemini to
          produce the answer. Fintraxa does not store your questions or answers on the server; chats are saved on this device only.
          Answers are information, not investment advice.
        </Typography>
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap', pt: 0.5, borderTop: `1px solid ${t.hairline}` }}>
        <Box sx={{ pt: 1 }}>
          <Typography sx={{ fontSize: '0.8rem', fontWeight: 650, color: t.ink }}>Chat history</Typography>
          <Typography sx={{ fontSize: '0.7rem', color: t.muted }}>{chats ? `${chats} chat${chats === 1 ? '' : 's'} saved on this device` : 'No saved chats'}</Typography>
        </Box>
        <Box sx={{ pt: 1 }}>
          <ButtonBase onClick={clear} disabled={!chats} sx={{ height: 40, px: 2.25, borderRadius: 999, fontSize: '0.8rem', fontWeight: 650, fontFamily: 'inherit', border: `1px solid ${t.border}`, color: t.neg, opacity: chats ? 1 : 0.45 }}>
            Clear history
          </ButtonBase>
        </Box>
      </Box>
    </Box>
  );
}
