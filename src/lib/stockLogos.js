/**
 * PSX logos replaced by the company's own artwork (owner, 2026-12-11; MARI + OGDC 2026-12-20; built by scripts/build-stock-logos.mjs) and
 * their file type. Every other symbol uses TradingView's SVG in public/stock-logos. Shared by web and phone (`@core`).
 */
export const OFFICIAL_STOCK_LOGOS = { HBL: 'webp', MARI: 'webp', MCB: 'svg', MEBL: 'webp', OGDC: 'webp', UBL: 'webp' };

/**
 * Bumped whenever official art changes: it goes in the address (?v=…) because the phone's image cache keeps a file by
 * its address forever — MCB.svg kept its name in the first change and the phone went on showing the old logo.
 */
export const OFFICIAL_LOGO_VERSION = 3;

const clean = (symbol) => String(symbol ?? '').toUpperCase().replace(/XD$/, '');

/** Path of a stock's own logo when it has official art, else null. */
export function officialStockLogo(symbol) {
  const sym = clean(symbol);
  const ext = OFFICIAL_STOCK_LOGOS[sym];
  return ext ? `/stock-logos/${sym}.${ext}?v=${OFFICIAL_LOGO_VERSION}` : null;
}

/** Path of a stock's logo file (the official art, else the TradingView SVG). */
export function stockLogoPath(symbol) {
  const sym = clean(symbol);
  return sym ? officialStockLogo(sym) ?? `/stock-logos/${encodeURIComponent(sym)}.svg` : null;
}

/** True when the logo is a bitmap (WebP), not a vector. */
export const isBitmapStockLogo = (symbol) => OFFICIAL_STOCK_LOGOS[clean(symbol)] === 'webp';
