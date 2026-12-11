/**
 * Broker logos from the owner's source art (2026-12-11): 256 px WebP squares into BOTH public/broker-logos (web) and
 * mobile/assets/brokers (phone). Full-bleed squares, the mark fitted inside the circle crop, so the same file reads
 * in a circle (lists), a squircle and a small corner badge (receipts).
 *   AKD    — the blue AKD mark on white (the source's pale blue backdrop removed).
 *   KTrade — the white K mark on KTrade green.
 * The source backdrop is keyed out (`knockout`), not just trimmed, so no pale box is left around the mark.
 * Usage: node scripts/build-broker-logos.mjs [sourceDir]   (default: the Fintraxa folder above the repo)
 */
import sharp from 'sharp';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIZE, fitBox, prepare } from './lib/logoArt.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.argv[2] ?? join(ROOT, '..');
const OUT = [join(ROOT, 'public', 'broker-logos'), join(ROOT, 'mobile', 'assets', 'brokers')];

/**
 * Make the source backdrop transparent: alpha grows with each pixel's distance from `bg` (full at `soft`), and
 * the colour is un-blended from the backdrop, so anti-aliased edges keep their shape on any face colour.
 */
async function knockout(buf, bg, soft = 90) {
  const [br, bgG, bb] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
  const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0, j = 0; i < data.length; i += 3, j += 4) {
    const d = Math.max(Math.abs(data[i] - br), Math.abs(data[i + 1] - bgG), Math.abs(data[i + 2] - bb));
    const a = Math.min(1, d / soft);
    const un = (c, b) => (a > 0 ? Math.max(0, Math.min(255, Math.round(b + (c - b) / a))) : 0);
    out[j] = un(data[i], br); out[j + 1] = un(data[i + 1], bgG); out[j + 2] = un(data[i + 2], bb); out[j + 3] = Math.round(a * 255);
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

const LOGOS = [
  { code: 'akd', file: 'AKD logo.png', bg: '#f0f3fa', face: '#ffffff', pad: 0.12 },
  { code: 'ktrade', file: 'K trade logo.png', bg: '#23b052', face: '#23b052', pad: 0.2 },
];

for (const { code, file, bg, face, pad } of LOGOS) {
  const trimmed = await knockout(await prepare(join(SRC, file), { bg }), bg);
  // The mark alone on the brand face: the source backdrop becomes the face colour exactly (no faint halo).
  const m = await sharp(trimmed).metadata();
  const { w, h } = fitBox(m.width / m.height, { pad, shape: 'circle' });
  const mark = await sharp(trimmed).resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
  const img = await sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: face } })
    .composite([{ input: mark, gravity: 'centre' }]).png().toBuffer();
  for (const dir of OUT) await sharp(img).webp({ quality: 92, smartSubsample: true }).toFile(join(dir, `${code}.webp`));
  console.log(`broker-logos/${code}.webp`);
}
