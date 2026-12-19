// Official logo art (owner-supplied): the shared list, the files on disk, and the AMC tiles shipped to web and phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OFFICIAL_STOCK_LOGOS, officialStockLogo, stockLogoPath, isBitmapStockLogo } from '../../src/lib/stockLogos.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUB = join(ROOT, 'public');

test('stock logo paths: official art first, TradingView SVG otherwise', () => {
  assert.equal(stockLogoPath('ubl'), '/stock-logos/UBL.webp?v=3');
  assert.equal(stockLogoPath('HBLXD'), '/stock-logos/HBL.webp?v=3');
  assert.equal(stockLogoPath('MCB'), '/stock-logos/MCB.svg?v=3');
  assert.equal(stockLogoPath('OGDC'), '/stock-logos/OGDC.webp?v=3');
  assert.equal(stockLogoPath('MARI'), '/stock-logos/MARI.webp?v=3');
  assert.equal(stockLogoPath('PPL'), '/stock-logos/PPL.svg');
  assert.equal(stockLogoPath(''), null);
  assert.equal(officialStockLogo('PPL'), null);
  assert.equal(isBitmapStockLogo('MEBL'), true);
  assert.equal(isBitmapStockLogo('MCB'), false);
  // web reads the same list before stockMeta.json (which still names the old SVGs)
  assert.ok(readFileSync(join(ROOT, 'src', 'lib', 'stockMeta.js'), 'utf8').includes('return officialStockLogo(sym) || metaMap'));
});

test('every official stock logo exists, and no stale TradingView copy is left beside a WebP', () => {
  for (const [sym, ext] of Object.entries(OFFICIAL_STOCK_LOGOS)) {
    assert.ok(existsSync(join(PUB, 'stock-logos', `${sym}.${ext}`)), `${sym}.${ext} missing`);
    if (ext === 'webp') assert.ok(!existsSync(join(PUB, 'stock-logos', `${sym}.svg`)), `stale ${sym}.svg`);
  }
});

test('AMC logos: web and phone ship the same files', () => {
  for (const code of ['atlas', 'mcb', 'meezan', 'nbp', 'ubl']) {
    const web = readFileSync(join(PUB, 'amc-logos', `${code}.webp`));
    const phone = readFileSync(join(ROOT, 'mobile', 'assets', 'amc', `${code}.webp`));
    assert.ok(web.equals(phone), `${code}.webp differs between web and phone`);
  }
});
