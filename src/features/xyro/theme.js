/**
 * Xyro's look: Apple-style frosted glass on the app's own palette (owner, 2026-12-02). The panel is translucent with a
 * strong backdrop blur, a thin light edge and a soft inner highlight; bubbles and the input are lighter glass; ink is
 * the accent. No colour gradients or glows.
 */
export const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif";

export function xyroTheme(mode) {
  const dark = mode === 'dark';
  return dark
    ? {
      accent: '#f5f5f7', accentInk: '#000000', accentSoft: 'rgba(255,255,255,0.10)',
      glass: 'rgba(22,22,26,0.58)', glassBorder: 'rgba(255,255,255,0.14)', blur: 'blur(30px) saturate(180%)',
      wash: 'transparent',
      chip: 'rgba(255,255,255,0.07)', chipBorder: 'rgba(255,255,255,0.12)', chipHover: 'rgba(255,255,255,0.12)',
      input: 'rgba(255,255,255,0.08)', bubble: 'rgba(255,255,255,0.07)',
      shadow: '0 30px 80px -20px rgba(0,0,0,0.75), inset 0 1px 0 rgba(255,255,255,0.10)',
    }
    : {
      accent: '#0b0c0e', accentInk: '#ffffff', accentSoft: 'rgba(10,12,16,0.06)',
      glass: 'rgba(255,255,255,0.62)', glassBorder: 'rgba(255,255,255,0.75)', blur: 'blur(30px) saturate(180%)',
      wash: 'transparent',
      chip: 'rgba(255,255,255,0.55)', chipBorder: 'rgba(10,12,16,0.08)', chipHover: 'rgba(255,255,255,0.85)',
      input: 'rgba(255,255,255,0.7)', bubble: 'rgba(255,255,255,0.6)',
      shadow: '0 30px 80px -24px rgba(10,12,16,0.30), 0 0 0 1px rgba(10,12,16,0.06), inset 0 1px 0 rgba(255,255,255,0.9)',
    };
}
