import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import { CheckCircleOutlineRounded, CloseRounded, DeleteOutlineRounded, EditOutlined, FileDownloadOutlined } from '@mui/icons-material';
import { useFx, FONT_NUM } from './fx';

/**
 * One receipt for every record (income / expense, savings profit, PSX trade, dividend, fund transaction), laid out
 * like a bank's transaction slip (owner, 2026-11-28: "see how bank receipts work, add the Fintraxa logo, remove
 * the extra spaces"; same layout as the phone's):
 *   brand bar — the Fintraxa mark and name, "RECEIPT"
 *   what it was — its logo (stock, bank, fund manager or category), name, the amount, a status chip with a tick
 *   a perforation with side notches
 *   the details (owner, 2026-12-05: no reference / "computer-generated" footer); a "Note" row gets its own full-width
 *   block at the end, like the remarks box of a formal receipt.
 *
 * It sits on `cut` (the colour behind it: the dialog's surface) and is drawn in the current theme; Download saves
 * exactly this, on that same colour (lib/receipt.js).
 *
 * label     the status ("Expense", "Buy", "Redemption")
 * tone      'pos' | 'neg' | 'neutral'  colours the amount ('neg' = an expense, dark red; owner 2026-12-05)
 * amount    already formatted, with its sign
 * subject   { logo, title, sub }  the category, stock, bank account or fund, its logo at ~40 px
 * rows      [[label, value]]  the details; empty values are skipped
 */
/** An expense's amount: one dark red in both themes (readable on the light and the dark surface). */
export const EXPENSE_RED = '#d32f2f';
const isNote = (k) => /^notes?$/i.test(String(k));

export default function Receipt({ boxRef, label, tone = 'neutral', amount, date, subject, rows = [] }) {
  const t = useFx();
  const cut = t.surface;
  const color = tone === 'pos' ? t.pos : tone === 'neg' ? EXPENSE_RED : t.ink;
  const filled = rows.filter(([, v]) => v !== null && v !== undefined && v !== '');
  const shown = filled.filter(([k]) => !isNote(k));
  const notes = filled.filter(([k]) => isNote(k));
  const hole = (side) => ({ position: 'absolute', top: '50%', [side]: -9, width: 18, height: 18, borderRadius: '50%', bgcolor: cut, transform: 'translateY(-50%)' });
  return (
    // The padding is the margin of the saved image, in the colour behind the receipt.
    <Box ref={boxRef} sx={{ bgcolor: cut, p: '2px' }}>
      <Box sx={{ position: 'relative', overflow: 'hidden', borderRadius: '20px', bgcolor: t.surface2, border: `1px solid ${t.border}`, color: t.ink }}>
        {/* Brand bar */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1.25, borderBottom: `1px solid ${t.border}` }}>
          <Box component="img" src="/brand/mark-256.png" alt="" width={24} height={24} sx={{ display: 'block', objectFit: 'contain' }} />
          <Typography sx={{ flex: 1, fontSize: '0.95rem', fontWeight: 750, letterSpacing: '-0.01em' }}>Fintraxa</Typography>
          <Typography sx={{ fontSize: '0.64rem', fontWeight: 700, letterSpacing: '0.12em', color: t.muted }}>RECEIPT</Typography>
        </Box>

        {/* What it was */}
        <Box sx={{ px: 2, pt: 2, pb: 1.5, textAlign: 'center' }}>
          {subject && (
            <>
              <Box sx={{ display: 'flex', justifyContent: 'center' }}>{subject.logo}</Box>
              <Typography sx={{ fontSize: '0.98rem', fontWeight: 750, mt: 1, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{subject.title}</Typography>
              {subject.sub && <Typography sx={{ fontSize: '0.74rem', color: t.muted, lineHeight: 1.35 }}>{subject.sub}</Typography>}
            </>
          )}
          <Typography data-numeric sx={{ fontFamily: FONT_NUM, fontSize: '2rem', fontWeight: 750, letterSpacing: '-0.04em', lineHeight: 1.2, color, mt: subject ? 0.75 : 0 }}>{amount}</Typography>
          {label && (
            <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, mt: 0.75, px: 1.25, py: 0.4, borderRadius: '10px', bgcolor: t.surface, maxWidth: '100%' }}>
              <CheckCircleOutlineRounded sx={{ fontSize: 15, color: tone === 'pos' ? t.pos : t.muted }} />
              <Typography noWrap sx={{ fontSize: '0.72rem', fontWeight: 650, color: t.ink2 }}>{label}</Typography>
            </Box>
          )}
        </Box>

        {/* Perforation */}
        <Box sx={{ position: 'relative', height: 18 }}>
          <Box sx={hole('left')} />
          <Box sx={hole('right')} />
          <Box sx={{ position: 'absolute', top: '50%', left: 18, right: 18, borderTop: `2px dashed ${t.border}` }} />
        </Box>

        {/* Details */}
        <Box sx={{ px: 2, pt: 0.5, pb: 1.25 }}>
          {date && <Row k="Date" v={date} t={t} first />}
          {shown.map(([k, v], i) => <Row key={k} k={k} v={v} t={t} first={!date && i === 0} />)}
        </Box>
        {notes.map(([k, v]) => (
          <Box key={k} sx={{ mx: 2, mb: 1.75, px: 1.5, py: 1.25, borderRadius: '12px', bgcolor: t.surface, border: `1px solid ${t.border}` }}>
            <Typography sx={{ fontSize: '0.64rem', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: t.muted }}>{k}</Typography>
            <Typography sx={{ fontSize: '0.84rem', lineHeight: 1.5, mt: 0.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{v}</Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/**
 * Above the receipt: Delete and Edit on the left; Download and Close at the top right (owner, 2026-11-28: a download
 * icon at the top right of every receipt). Edit opens the form on its own; the receipt is only for reading and saving.
 */
export function ReceiptToolbar({ onDelete, onDownload, onEdit, onClose, busy, downloading = false }) {
  const t = useFx();
  const btn = { width: 38, height: 38, border: `1px solid ${t.border}`, color: t.ink };
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1.5 }}>
      {onDelete && (
        <Tooltip title="Delete" arrow>
          <span><IconButton aria-label="Delete" onClick={onDelete} disabled={busy} sx={{ ...btn, color: t.neg }}><DeleteOutlineRounded sx={{ fontSize: 19 }} /></IconButton></span>
        </Tooltip>
      )}
      {onEdit && (
        <Tooltip title="Edit" arrow>
          <IconButton aria-label="Edit" onClick={onEdit} sx={btn}><EditOutlined sx={{ fontSize: 18 }} /></IconButton>
        </Tooltip>
      )}
      <Box sx={{ flex: 1 }} />
      <Tooltip title="Download receipt" arrow>
        <span><IconButton aria-label="Download receipt" onClick={onDownload} disabled={downloading} sx={btn}><FileDownloadOutlined sx={{ fontSize: 19 }} /></IconButton></span>
      </Tooltip>
      <IconButton aria-label="Close" onClick={onClose} sx={btn}><CloseRounded sx={{ fontSize: 18 }} /></IconButton>
    </Box>
  );
}

/** Top of the edit view: what is being edited, and close. */
export function EditHeader({ title, sub, logo, onClose }) {
  const t = useFx();
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 2 }}>
      {logo}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: '1rem', fontWeight: 750, letterSpacing: '-0.01em' }}>{title}</Typography>
        {sub && <Typography noWrap sx={{ fontSize: '0.72rem', color: t.muted }}>{sub}</Typography>}
      </Box>
      <IconButton size="small" aria-label="Close" onClick={onClose}><CloseRounded fontSize="small" /></IconButton>
    </Box>
  );
}

function Row({ k, v, t, first }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, py: 0.85, fontSize: '0.8rem', borderTop: first ? 0 : `1px solid ${t.border}` }}>
      <Box component="span" sx={{ color: t.muted, flexShrink: 0 }}>{k}</Box>
      <Box component="span" sx={{ fontFamily: FONT_NUM, fontWeight: 650, textAlign: 'right', minWidth: 0, overflowWrap: 'anywhere' }}>{v}</Box>
    </Box>
  );
}
