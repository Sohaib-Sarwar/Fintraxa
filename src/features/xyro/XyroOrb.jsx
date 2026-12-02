import { Box } from '@mui/material';

/**
 * Xyro's orb (public/xyro-orb.webp, built by scripts/build-xyro-orb.mjs). Still and flat: no glow or float
 * (owner, 2026-12-02: clean UI). `animated` is kept for callers and does nothing now.
 */
export default function XyroOrb({ size = 28, animated: _animated = false, sx }) {
  return (
    <Box aria-hidden sx={{ width: size, height: size, flexShrink: 0, display: 'grid', placeItems: 'center', ...sx }}>
      <Box component="img" src="/xyro-orb.webp" alt="" width={size} height={size} draggable={false}
        sx={{ width: size, height: size, display: 'block', objectFit: 'contain', userSelect: 'none' }} />
    </Box>
  );
}
