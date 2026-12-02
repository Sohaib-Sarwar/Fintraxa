import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Dialog, Typography, ButtonBase, IconButton, LinearProgress, useMediaQuery } from '@mui/material';
import { CloseRounded, UploadFileRounded } from '@mui/icons-material';
import { useFx, Num } from '../../components/fx';
import { useCategories, categoryMatches } from '../../lib/finance/useFinance';
import { useDocumentScan } from '../../lib/ai/useAi';

const TYPES = 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf';
const MAX_BYTES = 5 * 1024 * 1024;
const KIND = { receipt: 'Receipt', bill: 'Bill', invoice: 'Invoice', bank_alert: 'Bank alert', other: 'Document' };
const fmt = (n) => Number(n).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const longDate = (iso) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Not printed');

/** A photo is scaled to at most 1600 px and re-encoded as JPEG (small upload, same reading); PDFs and HEIC go as they are. */
async function prepare(file) {
  const mime = (file.type || '').toLowerCase();
  const toB64 = (blob) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(new Error('That file could not be read.'));
    r.readAsDataURL(blob);
  });
  if (/^image\/(jpeg|png|webp)$/.test(mime)) {
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
      if (blob) return { mime: 'image/jpeg', data: await toB64(blob), preview: URL.createObjectURL(blob) };
    } catch { /* fall back to the original file */ }
  }
  if (file.size > MAX_BYTES) throw new Error('That file is larger than 5 MB.');
  return { mime, data: await toB64(file), preview: mime.startsWith('image/') && !/hei[cf]/.test(mime) ? URL.createObjectURL(file) : null };
}

/**
 * Scan a receipt, bill or bank alert: Gemini reads it (through the xyro function) and returns a transaction draft —
 * amount, date, merchant, a category from the user's own list — that the user checks before anything is saved.
 * onUse(draft) fills the Add transaction form; without it the draft opens that page.
 */
export default function ScanDialog({ open, onClose, onUse }) {
  const t = useFx();
  const navigate = useNavigate();
  const isMobile = useMediaQuery('(max-width:600px)');
  const { data: categories = [] } = useCategories();
  const scan = useDocumentScan();
  const input = useRef(null);
  const [file, setFile] = useState(null); // { name, preview }
  const [err, setErr] = useState(null);

  const reset = () => { scan.reset(); setFile(null); setErr(null); };
  const choose = () => input.current?.click();
  const again = () => { reset(); choose(); };
  const close = () => { reset(); onClose(); };
  const pick = async (f) => {
    if (!f) return;
    reset();
    try {
      const p = await prepare(f);
      setFile({ name: f.name, preview: p.preview });
      const names = (type) => categories.filter((c) => categoryMatches(c, type)).map((c) => c.name);
      scan.mutate({ file: { mime: p.mime, data: p.data }, categories: { expense: names('debit'), income: names('credit') } });
    } catch (e) { setErr(e.message); }
  };
  const use = () => {
    const d = scan.data;
    if (!d?.readable) return;
    if (onUse) onUse(d); else navigate('/add-transaction', { state: { scan: d } });
    close();
  };

  const r = scan.data;
  const row = (label, value) => (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 0.85, borderTop: `1px solid ${t.hairline}` }}>
      <Typography sx={{ fontSize: '0.78rem', color: t.muted }}>{label}</Typography>
      <Typography sx={{ fontSize: '0.8rem', color: t.ink, textAlign: 'right', minWidth: 0 }}>{value}</Typography>
    </Box>
  );
  const btnSx = (primary, disabled) => ({
    height: 40, px: 2.25, borderRadius: 999, fontSize: '0.8rem', fontWeight: 650, fontFamily: 'inherit', opacity: disabled ? 0.45 : 1,
    ...(primary ? { bgcolor: t.inv, color: t.invInk } : { border: `1px solid ${t.border}`, color: t.ink }),
  });

  return (
    <Dialog open={open} onClose={close} fullScreen={isMobile} maxWidth="sm" fullWidth
      slotProps={{ paper: { sx: { bgcolor: t.surface, backgroundImage: 'none', borderRadius: isMobile ? 0 : '22px', border: `1px solid ${t.border}`, boxShadow: t.shadowLg } } }}>
      <Box sx={{ p: { xs: 2, sm: 2.5 }, display: 'flex', flexDirection: 'column', gap: 1.75, maxHeight: isMobile ? 'none' : '86vh', overflowY: 'auto', scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' } }}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
          <Box sx={{ flex: 1 }}>
            <Typography component="h2" sx={{ fontSize: '1.05rem', fontWeight: 750, color: t.ink, letterSpacing: '-0.02em' }}>Scan a receipt or bill</Typography>
            <Typography sx={{ fontSize: '0.76rem', color: t.ink2, mt: 0.25 }}>A photo or PDF of a receipt, utility bill, invoice or bank alert. Gemini reads it; you check it before saving.</Typography>
          </Box>
          <IconButton onClick={close} aria-label="Close" size="small" sx={{ color: t.ink2 }}><CloseRounded /></IconButton>
        </Box>

        <input ref={input} type="file" accept={TYPES} hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        {!file && (
          <ButtonBase onClick={choose}
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0]); }}
            sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, py: 5, borderRadius: '16px', border: `1px dashed ${t.border}`, bgcolor: t.surface2, color: t.ink2, fontFamily: 'inherit', '&:hover': { bgcolor: t.surface3 } }}>
            <UploadFileRounded sx={{ fontSize: 30, color: t.ink2 }} />
            <Typography sx={{ fontSize: '0.84rem', fontWeight: 650, color: t.ink }}>Choose a file or drop it here</Typography>
            <Typography sx={{ fontSize: '0.7rem', color: t.muted }}>JPG, PNG, WebP, HEIC or PDF, up to 5 MB</Typography>
          </ButtonBase>
        )}

        {file && (
          <Box sx={{ display: 'flex', gap: 1.75, alignItems: 'flex-start', flexDirection: { xs: 'column', sm: 'row' } }}>
            {file.preview && (
              <Box component="img" src={file.preview} alt="The document being read"
                sx={{ width: { xs: '100%', sm: 150 }, maxHeight: { xs: 220, sm: 230 }, objectFit: 'contain', borderRadius: '12px', border: `1px solid ${t.border}`, bgcolor: t.surface2, flexShrink: 0 }} />
            )}
            <Box sx={{ flex: 1, minWidth: 0, width: '100%' }}>
              <Typography noWrap sx={{ fontSize: '0.72rem', color: t.muted }}>{file.name}</Typography>
              {scan.isPending && (
                <Box sx={{ mt: 1.25 }}>
                  <Typography sx={{ fontSize: '0.8rem', color: t.ink2, mb: 1 }}>Gemini is reading the document…</Typography>
                  <LinearProgress sx={{ height: 3, borderRadius: 2, bgcolor: t.track, '& .MuiLinearProgress-bar': { bgcolor: t.ink2 } }} />
                </Box>
              )}
              {scan.error && <Typography sx={{ fontSize: '0.8rem', color: t.neg, mt: 1.25 }}>{scan.error.message}</Typography>}
              {r && !r.readable && (
                <Typography sx={{ fontSize: '0.8rem', color: t.ink2, mt: 1.25 }}>This doesn’t look like a receipt or bill, or the total can’t be read. Try a clearer photo.</Typography>
              )}
              {r?.readable && (
                <Box sx={{ mt: 1 }}>
                  <Typography sx={{ fontSize: '0.7rem', color: t.muted }}>{KIND[r.kind] ?? 'Document'} · {r.direction === 'income' ? 'Money in' : 'Money out'}</Typography>
                  <Num sx={{ display: 'block', fontSize: '1.9rem', fontWeight: 750, color: t.ink, lineHeight: 1.15, mt: 0.25 }}>
                    {r.currency && r.currency !== 'PKR' ? `${r.currency} ` : 'Rs '}{fmt(r.amount)}
                  </Num>
                  <Box sx={{ mt: 1 }}>
                    {row('Date', longDate(r.date))}
                    {row('From', r.merchant ?? 'Not printed')}
                    {row('Category', r.category ?? 'Choose in the form')}
                    {r.note && row('Note', r.note)}
                  </Box>
                  {r.items?.length > 0 && (
                    <Box sx={{ mt: 1.25 }}>
                      <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, color: t.muted, mb: 0.25 }}>Items</Typography>
                      {r.items.map((it, i) => (
                        <Box key={i} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1.5, py: 0.35 }}>
                          <Typography noWrap sx={{ fontSize: '0.74rem', color: t.ink2, minWidth: 0 }}>{it.name}</Typography>
                          <Num sx={{ fontSize: '0.74rem', color: t.ink2 }}>{fmt(it.amount)}</Num>
                        </Box>
                      ))}
                    </Box>
                  )}
                  <Typography sx={{ fontSize: '0.7rem', color: r.confidence >= 0.75 ? t.muted : t.warn, mt: 1.25 }}>
                    {r.confidence >= 0.75 ? 'Read clearly. Check it before you save.' : 'Parts were hard to read. Check the amount and date.'}
                  </Typography>
                </Box>
              )}
            </Box>
          </Box>
        )}

        {err && <Typography sx={{ fontSize: '0.8rem', color: t.neg }}>{err}</Typography>}
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, flexWrap: 'wrap', pt: 0.5 }}>
          {file && <ButtonBase onClick={again} disabled={scan.isPending} sx={btnSx(false, scan.isPending)}>Scan another</ButtonBase>}
          <ButtonBase onClick={use} disabled={!r?.readable} sx={btnSx(true, !r?.readable)}>{onUse ? 'Use these details' : 'Add as transaction'}</ButtonBase>
        </Box>
      </Box>
    </Dialog>
  );
}
