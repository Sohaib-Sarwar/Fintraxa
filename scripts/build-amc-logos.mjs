/**
 * AMC logos → 256 px rounded-square WebPs, written to public/amc-logos/<code>.webp (web) and
 * mobile/assets/amc/<code>.webp (phone, bundled).
 *
 *   node scripts/build-amc-logos.mjs ["<dir with the source logos>"]   (default: the Fintraxa folder above the repo)
 *
 * Each source is cut to what reads at icon size, trimmed of its margin, centred on white with even padding and
 * given rounded corners. A logo whose source file is missing is left as it is.
 */
import { join, dirname } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { prepare, render } from './lib/logoArt.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.argv[2] ?? join(ROOT, '..');
const OUT = [join(ROOT, 'public', 'amc-logos'), join(ROOT, 'mobile', 'assets', 'amc')];

// Owner-supplied art (2026-12-11), trims approved by the owner.
const LOGOS = [
  { code: 'atlas', file: 'atlas.jpg', pad: 0.1 },
  { code: 'meezan', file: 'meezan-pakistan funds.png', bg: '#f0f3fa', circleCut: true, pad: 0.05 },   // Al Meezan seal, grey backdrop removed
  { code: 'nbp', file: 'NBP FUNDS.png', pad: 0.07 },
  { code: 'ubl', file: 'Al ameen funds of UBL.png', crop: { bottom: 0.475 }, pad: 0.14 },   // Al-Ameen pattern only: its text cannot be read at icon size
  { code: 'mcb', file: 'MCB FUNDS.png', crop: { bottom: 0.5 }, pad: 0.14 },   // the wordmark is unreadable at icon size; keep the mark
];

for (const dir of OUT) mkdirSync(dir, { recursive: true });
for (const { code, file, ...opts } of LOGOS) {
  const src = join(SRC, file);
  if (!existsSync(src)) { console.log(`amc-logos/${code}.webp kept (no ${file})`); continue; }
  const buf = await prepare(src, opts);
  for (const dir of OUT) await render(buf, join(dir, `${code}.webp`), { pad: opts.pad, shape: 'tile' });
  console.log(`amc-logos/${code}.webp`);
}
