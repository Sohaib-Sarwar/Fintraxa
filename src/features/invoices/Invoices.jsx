import { useMemo, useState } from 'react';
import { Box, ButtonBase, IconButton, InputBase, Skeleton, Tooltip, Typography, useMediaQuery } from '@mui/material';
import { SearchRounded, UploadFileRounded, FileDownloadOutlined, DeleteOutlineRounded } from '@mui/icons-material';
import { supabase } from '../../lib/supabase';
import { useAppStore } from '../../store/appStore';
import { useFx, PageHeader, Seg, FxCard, FONT_NUM } from '../../components/fx';
import { formatCurrency } from '../../lib/formatters';
import { INVOICE_KINDS, KIND_ORDER, fileSize, searchInvoices } from '../../lib/invoices/nust';
import { deleteInvoice, invoiceLink, missingInvoices, InvoiceUploadError } from '../../lib/invoices/client';
import { useInvoices, useInvoicesRefresh } from '../../lib/invoices/useInvoices';
import { useFinanceTransactions } from '../../lib/finance/useFinance';
import UploadInvoiceDialog from './UploadInvoiceDialog';
import { KindBadge } from './parts';
import { fmtDate, numberLabel, saveFromUrl } from './format';

/** Official invoices (NUST fee, hostel rent, mess bills): search, download, and what is still missing. */
export default function Invoices() {
  const t = useFx();
  const isMobile = useMediaQuery('(max-width:768px)');
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const showConfirm = useAppStore((s) => s.showConfirm);
  const refresh = useInvoicesRefresh();
  const { data: docs = [], isLoading } = useInvoices();
  const { data: txns = [] } = useFinanceTransactions();
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');
  const [upload, setUpload] = useState(null);           // null | { txn }
  const [busy, setBusy] = useState(null);

  const shown = useMemo(() => searchInvoices(docs, q, kind), [docs, q, kind]);
  const missing = useMemo(() => missingInvoices(txns, docs).filter((m) => kind === 'all' || m.kind === kind), [txns, docs, kind]);
  const count = (k) => docs.filter((d) => k === 'all' || d.kind === k).length;

  const download = async (doc) => {
    setBusy(doc.id);
    try { saveFromUrl(await invoiceLink(supabase, doc)); } catch (e) {
      showSnackbar(e instanceof InvoiceUploadError ? e.message : 'The invoice could not be downloaded', 'error');
    } finally { setBusy(null); }
  };
  const remove = (doc) => showConfirm('Delete this invoice?', `“${doc.title}” is removed permanently. The transaction stays.`, async () => {
    try { await deleteInvoice(supabase, doc.id); refresh(); showSnackbar('Invoice deleted', 'success'); } catch (e) {
      showSnackbar(e instanceof InvoiceUploadError ? e.message : 'Could not delete the invoice', 'error');
    }
  });

  const uploadBtn = (
    <ButtonBase onClick={() => setUpload({ txn: null })}
      sx={{ height: 36, px: 1.75, gap: 0.75, borderRadius: 999, bgcolor: t.inv, color: t.invInk, fontSize: '0.78rem', fontWeight: 650, fontFamily: 'inherit' }}>
      <UploadFileRounded sx={{ fontSize: 17 }} />Upload
    </ButtonBase>
  );

  return (
    <Box sx={{ pb: 4 }}>
      <PageHeader title="Invoices" filter={false} sub="Official NUST fee, hostel and mess invoices" actions={uploadBtn} />

      <Box sx={{ display: 'flex', gap: 0.75, mb: 1.25, flexWrap: 'wrap', alignItems: 'center' }}>
        <Seg size="sm" label="Invoice type" value={kind} onChange={setKind}
          options={[{ value: 'all', label: `All ${count('all')}` }, ...KIND_ORDER.map((k) => ({ value: k, label: `${isMobile ? INVOICE_KINDS[k].split(' ')[0] : INVOICE_KINDS[k]} ${count(k)}` }))]} />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, height: 34, px: 1.25, borderRadius: 999, border: `1px solid ${t.border}`, bgcolor: t.surface, flex: isMobile ? '1 1 100%' : '0 1 280px' }}>
          <SearchRounded sx={{ fontSize: 16, color: t.muted }} />
          <InputBase value={q} onChange={(e) => setQ(e.target.value)} placeholder="Term, month, number or amount" inputProps={{ 'aria-label': 'Search invoices' }} sx={{ fontSize: '0.76rem', flex: 1 }} />
        </Box>
      </Box>

      <FxCard bodySx={{ p: 0 }}>
        {isLoading ? (
          [0, 1, 2].map((i) => <Skeleton key={i} variant="rounded" height={52} sx={{ m: 1.5, borderRadius: '12px' }} />)
        ) : shown.length === 0 ? (
          <Box sx={{ py: 5, textAlign: 'center' }}>
            <Typography sx={{ fontSize: '0.84rem', fontWeight: 700 }}>{docs.length ? 'No invoice matches' : 'No invoices yet'}</Typography>
            <Typography sx={{ fontSize: '0.72rem', color: t.muted, mt: 0.5 }}>{docs.length ? 'Try a term, month, number or amount.' : 'Upload the PDFs from the NUST portal.'}</Typography>
          </Box>
        ) : shown.map((d, i) => (
          <Box key={d.id} sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 1.5, py: 1.1, borderTop: i ? `1px solid ${t.border}` : 0 }}>
            <KindBadge kind={d.kind} size={36} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography noWrap sx={{ fontSize: '0.84rem', fontWeight: 700 }}>{d.title}</Typography>
              <Typography noWrap sx={{ fontSize: '0.7rem', color: t.muted }}>
                {numberLabel(d)} · due {fmtDate(d.due_on)} · {fileSize(d.bytes)}{d.transaction_id ? '' : ' · not linked'}
              </Typography>
            </Box>
            <Typography sx={{ fontFamily: FONT_NUM, fontWeight: 700, fontSize: '0.84rem', whiteSpace: 'nowrap' }}>{formatCurrency(Number(d.amount), 0)}</Typography>
            <Tooltip title="Download" arrow>
              <span><IconButton aria-label={`Download ${d.title}`} onClick={() => download(d)} disabled={busy === d.id} size="small" sx={{ color: t.ink }}><FileDownloadOutlined sx={{ fontSize: 19 }} /></IconButton></span>
            </Tooltip>
            <Tooltip title="Delete" arrow>
              <IconButton aria-label={`Delete ${d.title}`} onClick={() => remove(d)} size="small" sx={{ color: t.neg }}><DeleteOutlineRounded sx={{ fontSize: 18 }} /></IconButton>
            </Tooltip>
          </Box>
        ))}
      </FxCard>

      {missing.length > 0 && !q && (
        <FxCard title={`Missing invoices · ${missing.length}`} sx={{ mt: 1.5 }} bodySx={{ p: 0 }}>
          <Typography sx={{ fontSize: '0.72rem', color: t.muted, px: 1.5, pb: 1 }}>Recorded payments without their official invoice. Upload the PDF to attach it.</Typography>
          <Box sx={{ maxHeight: 360, overflowY: 'auto' }}>
            {missing.map(({ txn, kind: k }) => (
              <Box key={txn.id} sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 1.5, py: 1, borderTop: `1px solid ${t.border}` }}>
                <KindBadge kind={k} size={32} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography noWrap sx={{ fontSize: '0.8rem', fontWeight: 650 }}>{txn.notes || txn.categories?.name}</Typography>
                  <Typography noWrap sx={{ fontSize: '0.7rem', color: t.muted }}>{txn.categories?.name} · paid {fmtDate(txn.date)}</Typography>
                </Box>
                <Typography sx={{ fontFamily: FONT_NUM, fontWeight: 650, fontSize: '0.8rem', whiteSpace: 'nowrap' }}>{formatCurrency(Number(txn.amount), 0)}</Typography>
                <ButtonBase onClick={() => setUpload({ txn })} sx={{ height: 30, px: 1.25, borderRadius: 999, border: `1px solid ${t.border}`, fontSize: '0.72rem', fontWeight: 650, fontFamily: 'inherit' }}>Attach</ButtonBase>
              </Box>
            ))}
          </Box>
        </FxCard>
      )}

      <UploadInvoiceDialog open={!!upload} txn={upload?.txn ?? null} onClose={() => setUpload(null)} />
    </Box>
  );
}
