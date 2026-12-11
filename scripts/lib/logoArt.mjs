/**
 * Logo art helpers for the build scripts (sharp): cut a source logo down to what reads at icon size and lay it on a
 * white square, either as a rounded tile (AMC logos) or fitted inside the circle the UI crops stock logos to.
 */
import sharp from 'sharp';

export const SIZE = 256;   // 2–3× density for the 24–72 px the screens draw

/**
 * Source → trimmed PNG buffer.
 * - crop: fractions {top, bottom, left, right} kept before trimming (drop a tagline, keep a mark).
 * - bg: the source's backdrop colour, flattened and trimmed away.
 * - circleCut: the logo is a round seal on a square backdrop → keep only the disc, on white.
 */
export async function prepare(file, { crop, bg = '#ffffff', circleCut = false } = {}) {
  let buf = await sharp(file, { density: 300 }).flatten({ background: bg }).png().toBuffer();
  if (crop) {
    const m = await sharp(buf).metadata();
    const left = Math.round(m.width * (crop.left ?? 0));
    const top = Math.round(m.height * (crop.top ?? 0));
    buf = await sharp(buf).extract({
      left, top, width: Math.round(m.width * (crop.right ?? 1)) - left, height: Math.round(m.height * (crop.bottom ?? 1)) - top,
    }).toBuffer();
  }
  buf = await sharp(buf).trim({ background: bg, threshold: 24 }).toBuffer();
  if (circleCut) {
    const m = await sharp(buf).metadata();
    const r = Math.min(m.width, m.height) / 2 - 1;
    const disc = Buffer.from(`<svg width="${m.width}" height="${m.height}"><circle cx="${m.width / 2}" cy="${m.height / 2}" r="${r}" fill="#fff"/></svg>`);
    buf = await sharp(buf).ensureAlpha().composite([{ input: disc, blend: 'dest-in' }]).png().toBuffer();
    buf = await sharp(buf).flatten({ background: '#ffffff' }).png().toBuffer();
  }
  return buf;
}

/**
 * Box (w × h) for a logo of aspect `a` on a SIZE square.
 * - tile: fits inside the square less `pad` on each side.
 * - circle: its corners touch a circle of radius (0.5 − pad) × SIZE, so a round crop never cuts it.
 */
export function fitBox(a, { pad, shape }) {
  if (shape === 'circle') {
    const h = (2 * SIZE * (0.5 - pad)) / Math.sqrt(1 + a * a);
    return { w: Math.round(h * a), h: Math.round(h) };
  }
  const inner = SIZE * (1 - 2 * pad);
  return a >= 1 ? { w: Math.round(inner), h: Math.round(inner / a) } : { w: Math.round(inner * a), h: Math.round(inner) };
}

/** Trimmed logo → WebP on white: `tile` = rounded square (transparent corners), `circle` = full white square. */
export async function render(buf, out, { pad = 0.12, shape = 'tile' } = {}) {
  const m = await sharp(buf).metadata();
  const { w, h } = fitBox(m.width / m.height, { pad, shape });
  const logo = await sharp(buf).resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
  let img = await sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: '#ffffff' } })
    .composite([{ input: logo, gravity: 'centre' }]).png().toBuffer();
  if (shape === 'tile') {
    const r = Math.round(SIZE * 0.22);
    const mask = Buffer.from(`<svg width="${SIZE}" height="${SIZE}"><rect width="${SIZE}" height="${SIZE}" rx="${r}" ry="${r}" fill="#fff"/></svg>`);
    img = await sharp(img).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  }
  await sharp(img).webp({ quality: 92, alphaQuality: 100, smartSubsample: true }).toFile(out);
}
