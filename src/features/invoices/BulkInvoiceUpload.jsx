import { useEffect, useRef, useState } from 'react';
import { Box, ButtonBase, CircularProgress, Typography } from '@mui/material';
import { CheckCircleRounded, RemoveCircleOutlineRounded, ErrorOutlineRounded } from '@mui/icons-material';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../store/authStore';
import { useAppStore } from '../../store/appStore';
import { useFx, FONT_NUM } from '../../components/fx';
import { formatCurrency } from '../../lib/formatters';
import { checkInvoiceFile, discardStaged, readInvoice, saveInvoice, sha256Hex, stageInvoice, InvoiceUploadError } from '../../lib/invoices/client';
import { useInvoicesRefresh } from '../../lib/invoices/useInvoices';
import { KindBadge } from './parts';
import { fmtDate } from './format';

/**
 * Several invoices at once (owner, 2026-12-10: the existing NUST invoices). Each file is read by the server; only an
 * invoice whose number is written in an expense's note (and that expense has no invoice yet) is linked automatically.
 * Everything else is listed with the reason and left out. Nothing is saved until the user presses Save, after seeing
 * exactly which invoice goes to which transaction. Saves run one by one; each result is shown.
 *
 * Row status: reading | link (will be linked) | saved | skip (already saved / same file twice) | single (needs the
 * one-file upload: no recorded payment names it) | error
 */
export default function BulkInvoiceUpload({ files, onDone }) {
  const t = useFx();
  const user = useAuthStore((s) => s.user);
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const refresh = useInvoicesRefresh();
  const [rows, setRows] = useState(() => files.map((f, i) => ({ id: i, name: f.name, status: 'reading', note: '' })));
  const [phase, setPhase] = useState('reading');       // reading | review | saving | done
  const staged = useRef(new Map());                    // row id → staged path still to save or discard
  const cancelled = useRef(false);

  const patch = (id, p) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));

  // Read every file once, in order (one at a time: the server serialises a user's invoices anyway).
  useEffect(() => {
    let live = true;                                   // per run: React may mount effects twice in development
    const stop = () => !live || cancelled.current;
    const shas = new Set();
    const claimed = new Set();
    const run = async () => {
      for (let i = 0; i < files.length; i++) {
        if (stop()) return;
        let path = null;
        try {
          const bytes = new Uint8Array(await files[i].arrayBuffer());
          checkInvoiceFile(bytes);
          const sha = await sha256Hex(bytes);
          if (shas.has(sha)) { patch(i, { status: 'skip', note: 'Same file picked twice' }); continue; }
          shas.add(sha);
          path = await stageInvoice(supabase, user.id, bytes, sha);
          const r = await readInvoice(supabase, path);
          if (r?.kind !== 'invoice') { patch(i, { status: 'error', note: r?.message ?? 'Not a NUST invoice' }); continue; }
          const base = { title: r.title, kind: r.invoice.kind, amount: r.invoice.amount };
          if (r.duplicate) { await discardStaged(supabase, path); patch(i, { ...base, status: 'skip', note: 'Already saved' }); continue; }
          const named = (r.candidates ?? []).find((c) => c.reason === 'invoice_no' && !c.has_document && !claimed.has(c.id));
          if (!named) {
            await discardStaged(supabase, path);
            patch(i, { ...base, status: 'single', note: 'No recorded payment names this invoice — upload it on its own to link or record it' });
            continue;
          }
          claimed.add(named.id);
          staged.current.set(i, path);
          patch(i, { ...base, status: 'link', txn: named, path });
        } catch (e) {
          if (path) discardStaged(supabase, path);
          patch(i, { status: 'error', note: e instanceof InvoiceUploadError ? e.message : 'Could not be read' });
        }
      }
      if (!stop()) setPhase('review');
    };
    run();
    return () => { live = false; };
    // Runs once per opening: the file list is fixed for this dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toLink = rows.filter((r) => r.status === 'link');

  const saveAll = async () => {
    setPhase('saving');
    let ok = 0;
    for (const r of toLink) {
      try {
        await saveInvoice(supabase, { storagePath: r.path, transactionId: r.txn.id });
        staged.current.delete(r.id);
        ok += 1;
        patch(r.id, { status: 'saved', note: '' });
      } catch (e) {
        patch(r.id, { status: 'error', note: e instanceof InvoiceUploadError ? e.message : 'Saving failed' });
      }
    }
    refresh();
    showSnackbar(`${ok} invoice${ok === 1 ? '' : 's'} saved and linked`, ok ? 'success' : 'error');
    setPhase('done');
  };

  const finish = () => {
    cancelled.current = true;
    for (const p of staged.current.values()) discardStaged(supabase, p);   // nothing kept that was not saved
    staged.current.clear();
    onDone();
  };

  const icon = (s) => (s === 'reading' ? <CircularProgress size={16} sx={{ color: t.muted }} />
    : s === 'saved' ? <CheckCircleRounded sx={{ fontSize: 18, color: t.pos }} />
      : s === 'error' ? <ErrorOutlineRounded sx={{ fontSize: 18, color: t.warn }} />
        : s === 'link' ? null : <RemoveCircleOutlineRounded sx={{ fontSize: 18, color: t.muted }} />);
  const counts = rows.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {});

  return (
    <>
      <Typography sx={{ fontSize: '0.74rem', color: t.ink2, mb: 1.25 }}>
        {phase === 'reading' ? `Reading ${rows.length - (counts.reading ?? 0)} of ${rows.length}…`
          : `${counts.link ?? 0} to link · ${counts.saved ?? 0} saved · ${counts.skip ?? 0} already saved · ${(counts.single ?? 0) + (counts.error ?? 0)} need attention`}
      </Typography>
      <Box sx={{ maxHeight: 420, overflowY: 'auto', border: `1px solid ${t.border}`, borderRadius: '14px' }}>
        {rows.map((r, i) => (
          <Box key={r.id} sx={{ display: 'flex', alignItems: 'center', gap: 1.1, px: 1.25, py: 0.9, borderTop: i ? `1px solid ${t.border}` : 0 }}>
            {r.kind ? <KindBadge kind={r.kind} size={30} /> : <Box sx={{ width: 30, flexShrink: 0 }} />}
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography noWrap sx={{ fontSize: '0.78rem', fontWeight: 700 }}>{r.title ?? r.name}</Typography>
              <Typography sx={{ fontSize: '0.68rem', color: t.muted, lineHeight: 1.35 }}>
                {r.status === 'link' || (r.status === 'saved' && r.txn)
                  ? `→ ${fmtDate(r.txn.date)} · ${formatCurrency(Number(r.txn.amount), 0)}${r.txn.category ? ` · ${r.txn.category}` : ''}`
                  : r.note}
              </Typography>
            </Box>
            {r.amount && <Typography sx={{ fontFamily: FONT_NUM, fontSize: '0.76rem', fontWeight: 650, whiteSpace: 'nowrap' }}>{formatCurrency(Number(r.amount), 0)}</Typography>}
            <Box sx={{ width: 20, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{icon(r.status)}</Box>
          </Box>
        ))}
      </Box>
      <Box sx={{ display: 'flex', gap: 1, mt: 2, justifyContent: 'flex-end' }}>
        <ButtonBase onClick={finish} disabled={phase === 'saving'}
          sx={{ height: 40, px: 2, borderRadius: 999, border: `1px solid ${t.border}`, fontSize: '0.8rem', fontWeight: 650, fontFamily: 'inherit' }}>
          {phase === 'done' ? 'Done' : 'Cancel'}
        </ButtonBase>
        {phase !== 'done' && (
          <ButtonBase onClick={saveAll} disabled={phase !== 'review' || !toLink.length}
            sx={{ height: 40, px: 2.5, borderRadius: 999, bgcolor: t.inv, color: t.invInk, fontSize: '0.8rem', fontWeight: 650, fontFamily: 'inherit', opacity: phase !== 'review' || !toLink.length ? 0.5 : 1 }}>
            {phase === 'saving' ? 'Saving…' : `Save & link ${toLink.length}`}
          </ButtonBase>
        )}
      </Box>
    </>
  );
}
