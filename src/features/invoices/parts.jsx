import { Box, ButtonBase, CircularProgress, Drawer, Typography, useTheme } from '@mui/material';
import { ReceiptLongRounded, PictureAsPdfRounded } from '@mui/icons-material';
import CategoryBadge from '../income-expense/CategoryBadge';
import { INVOICE_KINDS } from '../../lib/invoices/nust';
import { KIND_ICON } from './format';

export const KindBadge = ({ kind, size = 36 }) => <CategoryBadge icon={KIND_ICON[kind]} name={INVOICE_KINDS[kind]} size={size} />;

/** A bottom sheet above any dialog (MUI Drawer sits below Dialog by default). Centred, narrow on desktop. */
export function BottomSheet({ open, onClose, title, sub, children }) {
  const dark = useTheme().palette.mode === 'dark';
  return (
    <Drawer anchor="bottom" open={open} onClose={onClose} sx={{ zIndex: (th) => th.zIndex.modal + 1 }}
      slotProps={{
        backdrop: { sx: { bgcolor: dark ? 'rgba(0,0,0,0.45)' : 'rgba(15,23,42,0.18)', backdropFilter: 'blur(6px)' } },
        // Frosted glass with a lit top edge, dark or light with the theme (owner, 2026-12-10: Apple glass from the bottom).
        paper: { sx: { mx: 'auto', width: '100%', maxWidth: 460, borderRadius: '26px 26px 0 0',
          bgcolor: dark ? 'rgba(14,14,16,0.72)' : 'rgba(255,255,255,0.72)', color: dark ? '#fff' : '#0b0d12',
          backgroundImage: `linear-gradient(180deg, ${dark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.6)'}, rgba(255,255,255,0) 120px)`,
          backdropFilter: 'blur(28px) saturate(170%)', WebkitBackdropFilter: 'blur(28px) saturate(170%)',
          border: '1px solid', borderColor: dark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)',
          borderTopColor: dark ? 'rgba(255,255,255,0.22)' : '#fff', borderBottom: 0,
          boxShadow: dark ? 'none' : '0 -12px 40px -18px rgba(15,23,42,0.3)',
          px: 2, pt: 1, pb: 'calc(16px + env(safe-area-inset-bottom))' } },
      }}>
      <Box sx={{ width: 36, height: 5, borderRadius: 3, bgcolor: dark ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.18)', mx: 'auto', mb: 1.75 }} />
      {title && <Typography sx={{ fontSize: '1rem', fontWeight: 750, letterSpacing: '-0.01em' }}>{title}</Typography>}
      {sub && <Typography sx={{ fontSize: '0.74rem', color: dark ? 'rgba(255,255,255,0.6)' : 'rgba(60,60,67,0.66)', mt: 0.25 }}>{sub}</Typography>}
      <Box sx={{ mt: title || sub ? 1.5 : 0 }}>{children}</Box>
    </Drawer>
  );
}

/** One choice in a glass sheet: icon and name; optional spinner while it works. */
export function SheetOption({ icon, label, onClick, busy = false, disabled = false }) {
  const dark = useTheme().palette.mode === 'dark';
  return (
    <ButtonBase onClick={onClick} disabled={disabled || busy}
      sx={{ width: '100%', height: 54, display: 'flex', alignItems: 'center', gap: 1.75, px: 2.25, borderRadius: '16px', textAlign: 'left', fontFamily: 'inherit',
        color: 'inherit', border: '1px solid', borderColor: dark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.07)',
        bgcolor: dark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.7)', mb: 1,
        '&:hover': { bgcolor: dark ? 'rgba(255,255,255,0.10)' : '#fff' }, opacity: disabled ? 0.5 : 1 }}>
      {icon}
      <Typography sx={{ flex: 1, fontSize: '0.95rem', fontWeight: 600, letterSpacing: '-0.01em' }}>{label}</Typography>
      {busy && <CircularProgress size={18} sx={{ color: 'inherit', opacity: 0.6 }} />}
    </ButtonBase>
  );
}

/** Receipt or official invoice (owner, 2026-12-10): shown when a transaction has an invoice linked. */
export function DownloadChoice({ open, onClose, onReceipt, onInvoice, busy }) {
  return (
    <BottomSheet open={open} onClose={onClose}>
      <SheetOption icon={<ReceiptLongRounded sx={{ fontSize: 21 }} />} label="Receipt" onClick={onReceipt} disabled={busy} />
      <SheetOption icon={<PictureAsPdfRounded sx={{ fontSize: 21 }} />} label="Official invoice" busy={busy} onClick={onInvoice} />
    </BottomSheet>
  );
}
