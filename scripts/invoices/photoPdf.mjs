/**
 * A photo of an invoice (JPG / PNG) as a one-page PDF, for invoices that only exist as a picture. The photo is
 * straightened (EXIF), flattened onto white, scaled to at most 1800 px on its long side and re-encoded as a baseline
 * JPEG, then placed on a page of the same proportions (A4 width) — no other library needed: the PDF embeds the JPEG
 * as-is (DCTDecode). Kept well under the bucket's 2 MB limit.
 */
import sharp from 'sharp';

export async function photoToPdf(input) {
  const { data: jpg, info } = await sharp(input).rotate().flatten({ background: '#ffffff' }).toColourspace('srgb')
    .resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 82, progressive: false, chromaSubsampling: '4:2:0' })
    .toBuffer({ resolveWithObject: true });
  return jpegPdf(jpg, info.width, info.height);
}

export function jpegPdf(jpg, w, h) {
  const pw = 595;
  const ph = Math.max(1, Math.round((pw * h) / w));
  const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
  const parts = [];
  const offsets = [];
  let length = 0;
  const push = (x) => { const b = typeof x === 'string' ? Buffer.from(x, 'latin1') : x; parts.push(b); length += b.length; };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const obj = (n, body) => { offsets[n] = length; push(`${n} 0 obj\n`); for (const b of [].concat(body)) push(b); push('\nendobj\n'); };
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, [`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, '\nendstream']);
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  const xref = length;
  push(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map((n) => `${String(offsets[n]).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Uint8Array(Buffer.concat(parts));
}
