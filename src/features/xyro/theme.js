/**
 * Xyro's look: the app's own neutral surfaces (useFx tokens), flat, with the ink colour as the accent. No gradients,
 * no glow, no blur (owner, 2026-12-02: clean and theme-matching, nothing that reads as "AI decoration").
 */
export const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif";

export function xyroTheme(mode) {
  const dark = mode === 'dark';
  return dark
    ? {
      accent: '#f5f5f7', accentInk: '#000000', accentSoft: 'rgba(255,255,255,0.08)',
      glass: '#0c0c0d', glassBorder: 'rgba(255,255,255,0.08)', blur: 'none',
      wash: '#0c0c0d',
      chip: '#151517', chipBorder: 'rgba(255,255,255,0.08)', chipHover: '#1e1e21',
      input: '#151517', bubble: '#151517',
      shadow: '0 24px 60px -16px rgba(0,0,0,0.8)',
    }
    : {
      accent: '#0b0c0e', accentInk: '#ffffff', accentSoft: 'rgba(10,12,16,0.06)',
      glass: '#ffffff', glassBorder: 'rgba(10,12,16,0.08)', blur: 'none',
      wash: '#ffffff',
      chip: '#f6f7f8', chipBorder: 'rgba(10,12,16,0.08)', chipHover: '#eceef1',
      input: '#f6f7f8', bubble: '#f6f7f8',
      shadow: '0 24px 60px -16px rgba(10,12,16,0.28)',
    };
}
