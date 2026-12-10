import { Box } from '@mui/material';
import { tipInk } from './glassTip';
import { GLYPH } from './tipIconKinds';

/**
 * Small formal icons for the rows of the line-chart hover cards (owner, 2026-12-10: "instead of colour use a small
 * formal icon of the asset, fund, PSX, dividends… on all line charts"). One neutral glyph per kind of asset or
 * figure, in the glass card's own ink on a faint chip, so the card reads like a statement rather than a legend.
 * PSX shares and the KSE-100 use the exchange's mark. Unknown kinds return null (the caller falls back to its colour dot).
 */

export function TipIcon({ kind, mode, size = 18 }) {
  const k = tipInk(mode);
  const box = { width: size, height: size, borderRadius: '6px', flexShrink: 0, display: 'grid', placeItems: 'center' };
  if (kind === 'stocks' || kind === 'index') {
    return <Box component="img" src="/psx.png" alt="" sx={{ ...box, objectFit: 'contain', bgcolor: '#fff', p: '2px', boxSizing: 'border-box' }} />;
  }
  const Glyph = GLYPH[kind];
  if (!Glyph) return null;
  return <Box component="span" sx={{ ...box, bgcolor: k.chip, color: k.ink2 }}><Glyph sx={{ fontSize: size * 0.66 }} /></Box>;
}
