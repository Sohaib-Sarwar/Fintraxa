import { useRef, useState } from 'react';
import { Box, ButtonBase, CircularProgress, Dialog, DialogContent, IconButton, Typography, useMediaQuery } from '@mui/material';
import { CloseRounded, UploadFileRounded, CheckCircleRounded, InfoOutlined } from '@mui/icons-material';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../store/authStore';
import { useAppStore } from '../../store/appStore';
import { useFx, FONT_NUM } from '../../components/fx';
import DateField from '../../components/fx/DateField';
import { formatCurrency } from '../../lib/formatters';
import { INVOICE_KINDS } from '../../lib/invoices/nust';
import { checkInvoiceFile, discardStaged, readInvoice, saveInvoice, sha256Hex, stageInvoice, InvoiceUploadError } from '../../lib/invoices/client';
import { useInvoicesRefresh } from '../../lib/invoices/useInvoices';
import { KindBadge } from './parts';
import BulkInvoiceUpload from './BulkInvoiceUpload';
import { fmtDate, numberLabel } from './format';

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Upload an official NUST invoice (fee, hostel rent, mess bill). The server reads it and says whether the payment is
 * already recorded; the user links it to that transaction or records a new expense, and the PDF is stored privately.
 * `txn` (optional): opened from a transaction, which is then offered first.
 * Mounted only while open, so every opening starts fresh.
 */
export default function UploadInvoiceDialog({ open, onClose, txn = null }) {
  return open ? <UploadFlow onClose={onClose} txn={txn} /> : null;
}

function UploadFlow({ onClose, txn }) {
  const t = useFx();
  const isMobile = useMediaQuery('(max-width:768px)');
  const user = useAuthStore((s) => s.user);
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const refresh = useInvoicesRefresh();
  const input = useRef(null);
  const [phase, setPhase] = useState('pick');          // pick | reading | review | saving
  const [error, setError] = useState(null);
  const [res, setRes] = useState(null);
  const [staged, setStaged] = useState(null);
  const [choice, setChoice] = useState('new');
  const [paidOn, setPaidOn] = useState(todayIso());
  const [drag, setDrag] = useState(false);
  const [bulk, setBulk] = useState(null);              // several files picked → BulkInvoiceUpload

  const close = () => {
    if (bulk || phase === 'reading' || phase === 'saving') return;   // the bulk list closes through its own buttons
    if (staged) discardStaged(supabase, staged);   // nothing kept that was not saved
    onClose?.();
  };

  const handleFiles = (list) => {
    const files = [...(list ?? [])];
    if (files.length > 1 && !txn) { setError(null); setBulk(files.slice(0, 100)); return; }
    handleFile(files[0]);
  };

  const handleFile = async (file) => {
    if (!file || !user) return;
    setError(null);
    setPhase('reading');
    let path = null;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      checkInvoiceFile(bytes);
      const sha = await sha256Hex(bytes);
      path = await stageInvoice(supabase, user.id, bytes, sha);
      const r = await readInvoice(supabase, path);
      if (r?.kind !== 'invoice') {                  // the server already removed the staged copy
        setError(r?.message ?? 'This is not a NUST semester fee, hostel rent or mess invoice.');
        setPhase('pick');
        return;
      }
      setStaged(path);
      setRes(r);
      const open_ = (r.candidates ?? []).filter((c) => !c.has_document);
      const pre = txn && open_.some((c) => c.id === txn.id) ? txn.id
        : txn && !(r.candidates ?? []).some((c) => c.id === txn.id) ? txn.id
          : r.suggested_transaction_id ?? 'new';
      setChoice(r.duplicate ? 'none' : pre);
      const due = r.invoice?.due_on;
      setPaidOn(due && due < todayIso() ? due : todayIso());
      setPhase('review');
    } catch (e) {
      if (path) discardStaged(supabase, path);
      setError(e instanceof InvoiceUploadError ? e.message : 'This file could not be read. Please try again.');
      setPhase('pick');
    }
  };

  const save = async () => {
    if (!res || !staged || choice === 'none') return;
    setPhase('saving');
    try {
      const out = await saveInvoice(supabase, { storagePath: staged, ...(choice === 'new' ? { paidOn } : { transactionId: choice }) });
      setStaged(null);
      refresh();
      showSnackbar(out.created ? `${out.title} saved · expense recorded` : `${out.title} saved and linked`, 'success');
      onClose?.(out);
    } catch (e) {
      setError(e instanceof InvoiceUploadError ? e.message : 'Saving the invoice failed. Please try again.');
      setPhase('review');
    }
  };

  const inv = res?.invoice;
  const candidates = res?.candidates ?? [];
  const named = candidates.find((c) => c.reason === 'invoice_no' && !c.has_document);
  const extraTxn = txn && res && !candidates.some((c) => c.id === txn.id) ? txn : null;
  const minPaid = inv?.issued_on ? addDays(inv.issued_on, -60) : undefined;

  const option = (key, title, sub, tag, disabled = false) => {
    const on = choice === key;
    return (
      <ButtonBase key={key} onClick={() => setChoice(key)} disabled={disabled} role="radio" aria-checked={on}
        sx={{ width: '100%', display: 'flex', alignItems: 'flex-start', gap: 1.25, p: 1.25, borderRadius: '14px', textAlign: 'left', fontFamily: 'inherit', mb: 0.75,
          border: `1.5px solid ${on ? t.ink : t.border}`, bgcolor: on ? t.surface2 : 'transparent', opacity: disabled ? 0.5 : 1 }}>
        <Box sx={{ width: 18, height: 18, mt: 0.2, borderRadius: '50%', border: `2px solid ${on ? t.ink : t.muted}`, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          {on && <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: t.ink }} />}
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: '0.8rem', fontWeight: 700 }}>{title}</Typography>
          {sub && <Typography sx={{ fontSize: '0.7rem', color: t.muted, overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{sub}</Typography>}
        </Box>
        {tag && <Box component="span" sx={{ fontSize: '0.62rem', fontWeight: 700, px: 0.85, py: 0.3, borderRadius: 999, bgcolor: tag.bg, color: tag.fg, whiteSpace: 'nowrap', flexShrink: 0 }}>{tag.label}</Box>}
      </ButtonBase>
    );
  };

  const banner = (tone, text) => (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', p: 1.25, borderRadius: '14px', mb: 1.5,
      bgcolor: tone === 'pos' ? t.posSoft : tone === 'warn' ? t.warnSoft : t.surface2, color: tone === 'pos' ? t.pos : tone === 'warn' ? t.warn : t.ink2 }}>
      {tone === 'pos' ? <CheckCircleRounded sx={{ fontSize: 18, mt: 0.1 }} /> : <InfoOutlined sx={{ fontSize: 18, mt: 0.1 }} />}
      <Typography sx={{ fontSize: '0.76rem', fontWeight: 600, lineHeight: 1.4 }}>{text}</Typography>
    </Box>
  );

  return (
    <Dialog open onClose={close} fullWidth maxWidth={bulk ? "sm" : "xs"}
      slotProps={{ paper: { sx: { borderRadius: '24px', bgcolor: t.surface, backgroundImage: 'none', m: isMobile ? 1.25 : 4, width: isMobile ? 'calc(100% - 20px)' : undefined } } }}>
      <DialogContent sx={{ p: isMobile ? 2 : 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.75 }}>
          <Box sx={{ flex: 1 }}>
            <Typography sx={{ fontSize: '1rem', fontWeight: 750, letterSpacing: '-0.01em' }}>Official invoice</Typography>
            <Typography sx={{ fontSize: '0.72rem', color: t.muted }}>NUST semester fee, hostel rent or mess bill (PDF)</Typography>
          </Box>
          <IconButton size="small" aria-label="Close" onClick={close} disabled={phase === 'reading' || phase === 'saving'}><CloseRounded fontSize="small" /></IconButton>
        </Box>

        <input ref={input} type="file" accept="application/pdf,.pdf" hidden multiple={!txn}
          onChange={(e) => { const fs = e.target.files; handleFiles(fs); e.target.value = ''; }} />

        {bulk && <BulkInvoiceUpload files={bulk} onDone={() => onClose?.()} />}

        {!bulk && (phase === 'pick' || phase === 'reading') && (
          <>
            {error && banner('warn', error)}
            <ButtonBase onClick={() => input.current?.click()} disabled={phase === 'reading'}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); handleFiles(e.dataTransfer.files); }}
              sx={{ width: '100%', flexDirection: 'column', gap: 1, py: 4, borderRadius: '18px', fontFamily: 'inherit',
                border: `1.5px dashed ${drag ? t.ink : t.border}`, bgcolor: drag ? t.surface2 : 'transparent' }}>
              {phase === 'reading'
                ? <><CircularProgress size={26} sx={{ color: t.muted }} /><Typography sx={{ fontSize: '0.8rem', fontWeight: 650 }}>Reading the invoice…</Typography></>
                : <><UploadFileRounded sx={{ fontSize: 30, color: t.muted }} />
                  <Typography sx={{ fontSize: '0.84rem', fontWeight: 700 }}>{txn ? 'Choose a PDF' : 'Choose PDFs'}</Typography>
                  <Typography sx={{ fontSize: '0.7rem', color: t.muted }}>{txn ? 'Up to 2 MB' : isMobile ? 'One or several · up to 2 MB each' : 'One or several, or drop them here · up to 2 MB each'}</Typography></>}
            </ButtonBase>
          </>
        )}

        {!bulk && (phase === 'review' || phase === 'saving') && inv && (
          <>
            {/* What the invoice is */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, p: 1.25, borderRadius: '16px', border: `1px solid ${t.border}`, mb: 1.5 }}>
              <KindBadge kind={inv.kind} size={40} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography noWrap sx={{ fontSize: '0.86rem', fontWeight: 750 }}>{res.title}</Typography>
                <Typography noWrap sx={{ fontSize: '0.7rem', color: t.muted }}>{INVOICE_KINDS[inv.kind]} · {numberLabel(inv)} · due {fmtDate(inv.due_on)}</Typography>
              </Box>
              <Typography sx={{ fontFamily: FONT_NUM, fontWeight: 750, fontSize: '0.92rem', color: t.neg, whiteSpace: 'nowrap' }}>{formatCurrency(Number(inv.amount), 0)}</Typography>
            </Box>

            {error && banner('warn', error)}

            {res.duplicate ? (
              banner('info', res.duplicate.same_file
                ? `This file is already saved as “${res.duplicate.title}”.`
                : `${numberLabel(inv)} is already saved as “${res.duplicate.title}”.`)
            ) : (
              <>
                {named
                  ? banner('pos', `Already recorded: ${formatCurrency(Number(named.amount), 0)} paid on ${fmtDate(named.date)}. The official invoice will be saved and linked to it.`)
                  : candidates.some((c) => !c.has_document)
                    ? banner('info', 'A recorded payment looks like this invoice. Link it, or record a new expense.')
                    : banner('info', 'No recorded payment matches this invoice. Record it as a new expense, or link it to a transaction.')}

                <Box role="radiogroup" aria-label="Where to save the invoice">
                  {candidates.map((c) => option(c.id, `${formatCurrency(Number(c.amount), 0)} · ${fmtDate(c.date)}`, [c.category, c.notes].filter(Boolean).join(' · '),
                    c.has_document ? { label: 'Has an invoice', bg: t.surface3, fg: t.muted }
                      : c.reason === 'invoice_no' ? { label: 'Number matches', bg: t.posSoft, fg: t.pos } : { label: 'Same amount', bg: t.surface3, fg: t.ink2 },
                    c.has_document))}
                  {extraTxn && option(extraTxn.id, `This transaction · ${formatCurrency(Number(extraTxn.amount), 0)} · ${fmtDate(extraTxn.date)}`,
                    [extraTxn.categories?.name, extraTxn.notes].filter(Boolean).join(' · '),
                    Math.abs(Number(extraTxn.amount) - Number(inv.amount)) > 2 ? { label: 'Amount differs', bg: t.warnSoft, fg: t.warn } : null)}
                  {option('new', 'Record as a new expense', `${formatCurrency(Number(inv.amount), 0)} in ${res.category?.name ?? `${INVOICE_KINDS[inv.kind] === 'NUST Fee' ? 'NUST' : INVOICE_KINDS[inv.kind]} (new category)`} · note: ${res.note}`)}
                </Box>
                {choice === 'new' && (
                  <Box sx={{ mt: 0.5, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    <Box component="span" sx={{ fontSize: '0.68rem', fontWeight: 600, color: t.muted }}>Paid on</Box>
                    <DateField value={paidOn} onChange={setPaidOn} min={minPaid} max={todayIso()} label="Paid on" />
                  </Box>
                )}
              </>
            )}

            <Box sx={{ display: 'flex', gap: 1, mt: 2.25, justifyContent: 'flex-end' }}>
              <ButtonBase onClick={() => { if (staged) discardStaged(supabase, staged); setStaged(null); setRes(null); setError(null); setPhase('pick'); }} disabled={phase === 'saving'}
                sx={{ height: 40, px: 2, borderRadius: 999, border: `1px solid ${t.border}`, fontSize: '0.8rem', fontWeight: 650, fontFamily: 'inherit' }}>
                {res.duplicate ? 'Another file' : 'Back'}
              </ButtonBase>
              {res.duplicate ? (
                <ButtonBase onClick={close} sx={{ height: 40, px: 2.5, borderRadius: 999, bgcolor: t.inv, color: t.invInk, fontSize: '0.8rem', fontWeight: 650, fontFamily: 'inherit' }}>Done</ButtonBase>
              ) : (
                <ButtonBase onClick={save} disabled={phase === 'saving' || (choice === 'new' && !paidOn)}
                  sx={{ height: 40, px: 2.5, borderRadius: 999, bgcolor: t.inv, color: t.invInk, fontSize: '0.8rem', fontWeight: 650, fontFamily: 'inherit', opacity: phase === 'saving' ? 0.6 : 1 }}>
                  {phase === 'saving' ? 'Saving…' : choice === 'new' ? 'Save & record' : 'Save & link'}
                </ButtonBase>
              )}
            </Box>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
