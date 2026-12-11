// Tiny PDF writer for integration tests: real text a PDF reader extracts, made-up content only.

/** A PDF from pages of rows; each row is a list of [text, x] cells on its own baseline (Helvetica 8 pt, landscape A4). */
export function pdfOf(input) {
  const pages = Array.isArray(input[0]?.[0]?.[0]) ? input : [input];   // rows, or pages of rows
  const esc = (s) => String(s).replace(/[\()]/g, (c) => `\${c}`);
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids = [];
  for (const rows of pages) {
    const text = rows.flatMap((cells, i) => cells.map(([s, x]) => `BT /F1 8 Tf 1 0 0 1 ${x} ${570 - i * 12} Tm (${esc(s)}) Tj ET`)).join('\n');
    objs.push(`<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objs.length} 0 R >>`);
    kids.push(`${objs.length} 0 R`);
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offsets = objs.map((o, i) => { const at = Buffer.byteLength(out); out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}
