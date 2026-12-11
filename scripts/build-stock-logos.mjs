/**
 * Official PSX logos (owner-supplied art) → public/stock-logos/, replacing the TradingView SVG for that symbol.
 * The list of symbols and file types lives in src/lib/stockLogos.js (`OFFICIAL_STOCK_LOGOS`); keep the two in step.
 *
 *   node scripts/build-stock-logos.mjs ["<dir with the source logos>"]   (default: the Fintraxa folder above the repo)
 *
 * The UI crops stock logos to a circle (object-fit cover), so each file is a full white square with the logo fitted
 * inside that circle. Vector sources stay vector (the source SVG nested in a 256-unit square); bitmaps → 256 px WebP.
 */
import { join, dirname } from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { prepare, render, fitBox, SIZE } from './lib/logoArt.mjs';
import { OFFICIAL_STOCK_LOGOS } from '../src/lib/stockLogos.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.argv[2] ?? join(ROOT, '..');
const OUT = join(ROOT, 'public', 'stock-logos');

// Trims approved by the owner (2026-12-11).
const LOGOS = [
  { symbol: 'UBL', file: 'United_Bank_Limited_logo.svg.webp', crop: { bottom: 0.75 }, pad: 0.07 },   // tagline removed
  { symbol: 'HBL', file: 'HBL-Device-Logo-full_colour.png', pad: 0.06 },   // chevrons + HBL
  { symbol: 'MEBL', file: 'Meezan Logo.png', circleCut: true, pad: 0.01 },   // the seal fills the circle
  { symbol: 'MCB', file: 'MCB_Bank_Limited_logo_(2026).svg', pad: 0.08 },
];

/** Nest a source SVG, scaled to fit the circle, in a white 256-unit square. */
function vectorTile(svg, pad) {
  const vb = svg.match(/viewBox="([^"]+)"/)?.[1].trim().split(/[\s,]+/).map(Number);
  if (!vb || vb.length !== 4) throw new Error('source SVG has no viewBox');
  const { w, h } = fitBox(vb[2] / vb[3], { pad, shape: 'circle' });
  const inner = svg.replace(/<\?xml[^>]*>/, '').replace(/<title>[\s\S]*?<\/title>/g, '')
    .replace(/<svg\b[^>]*>/, `<svg x="${(SIZE - w) / 2}" y="${(SIZE - h) / 2}" width="${w}" height="${h}" viewBox="${vb.join(' ')}">`)
    .replace(/\s*\n\s*/g, ' ').trim();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="#fff"/>${inner}</svg>\n`;
}

for (const { symbol, file, pad, ...opts } of LOGOS) {
  const ext = OFFICIAL_STOCK_LOGOS[symbol];
  const src = join(SRC, file);
  if (!ext) throw new Error(`${symbol} is not in OFFICIAL_STOCK_LOGOS`);
  if (!existsSync(src)) { console.log(`stock-logos/${symbol}.${ext} kept (no ${file})`); continue; }
  const out = join(OUT, `${symbol}.${ext}`);
  if (ext === 'svg') writeFileSync(out, vectorTile(readFileSync(src, 'utf8'), pad));
  else await render(await prepare(src, opts), out, { pad, shape: 'circle' });
  console.log(`stock-logos/${symbol}.${ext}`);
}
