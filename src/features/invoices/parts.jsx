import { Box, ButtonBase, CircularProgress, Drawer, Typography } from '@mui/material';
import { ReceiptLongRounded, PictureAsPdfRounded } from '@mui/icons-material';
import { useFx } from '../../components/fx';
import CategoryBadge from '../income-expense/CategoryBadge';
import { INVOICE_KINDS, fileSize } from '../../lib/invoices/nust';
import { KIND_ICON } from './format';

export const KindBadge = ({ kind, size = 36 }) => <CategoryBadge icon={KIND_ICON[kind]} name={INVOICE_KINDS[kind]} size={size} />;

/** A bottom sheet above any dialog (MUI Drawer sits below Dialog by default). Centred, narrow on desktop. */
export function BottomSheet({ open, onClose, title, sub, children }) {
  const t = useFx();
  return (
    <Drawer anchor="bottom" open={open} onClose={onClose} sx={{ zIndex: (th) => th.zIndex.modal + 1 }}
      slotProps={{ paper: { sx: { mx: 'auto', width: '100%', maxWidth: 460, borderRadius: '22px 22px 0 0', bgcolor: t.surface, backgroundImage: 'none', px: 2, pt: 1, pb: 'calc(16px + env(safe-area-inset-bottom))' } } }}>
      <Box sx={{ width: 36, height: 4, borderRadius: 2, bgcolor: t.border, mx: 'auto', mb: 1.5 }} />
      {title && <Typography sx={{ fontSize: '1rem', fontWeight: 750, letterSpacing: '-0.01em' }}>{title}</Typography>}
      {sub && <Typography sx={{ fontSize: '0.74rem', color: t.muted, mt: 0.25 }}>{sub}</Typography>}
      <Box sx={{ mt: title || sub ? 1.5 : 0 }}>{children}</Box>
    </Drawer>
  );
}

/** One choice in a sheet: icon, label, a line under it; optional spinner while it works. */
export function SheetOption({ icon, label, sub, onClick, busy = false, disabled = false }) {
  const t = useFx();
  return (
    <ButtonBase onClick={onClick} disabled={disabled || busy}
      sx={{ width: '100%', display: 'flex', alignItems: 'center', gap: 1.5, p: 1.5, borderRadius: '16px', textAlign: 'left', fontFamily: 'inherit',
        border: `1px solid ${t.border}`, bgcolor: t.surface2, mb: 1, '&:hover': { bgcolor: t.hover }, opacity: disabled ? 0.5 : 1 }}>
      <Box sx={{ width: 40, height: 40, borderRadius: '12px', display: 'grid', placeItems: 'center', bgcolor: t.surface3, color: t.ink, flexShrink: 0 }}>{icon}</Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: '0.86rem', fontWeight: 700 }}>{label}</Typography>
        {sub && <Typography noWrap sx={{ fontSize: '0.72rem', color: t.muted }}>{sub}</Typography>}
      </Box>
      {busy && <CircularProgress size={18} sx={{ color: t.muted }} />}
    </ButtonBase>
  );
}

/** Receipt or official invoice (owner, 2026-12-10): shown when a transaction has an invoice linked. */
export function DownloadChoice({ open, onClose, doc, onReceipt, onInvoice, busy }) {
  const t = useFx();
  return (
    <BottomSheet open={open} onClose={onClose} title="Download" sub="Choose what to save">
      <SheetOption icon={<ReceiptLongRounded sx={{ fontSize: 21 }} />} label="Receipt" sub="This transaction as an image" onClick={onReceipt} disabled={busy} />
      <SheetOption icon={<PictureAsPdfRounded sx={{ fontSize: 21 }} />} label="Official invoice" busy={busy}
        sub={doc ? `${doc.title} · PDF · ${fileSize(doc.bytes)}` : ''} onClick={onInvoice} />
      <ButtonBase onClick={onClose} sx={{ width: '100%', height: 44, borderRadius: 999, mt: 0.5, fontSize: '0.84rem', fontWeight: 650, fontFamily: 'inherit', color: t.ink2 }}>Cancel</ButtonBase>
    </BottomSheet>
  );
}
