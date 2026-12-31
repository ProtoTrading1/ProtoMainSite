// Extract PDFKit's standard Helvetica text operators from generated, in-memory
// test documents. No external PDF service or system binary is required by CI.
import { inflateSync } from 'node:zlib';

export function pdfStandardFontText(pdf) {
  const source = pdf.toString('latin1');
  const lines = [];
  for (const start of source.matchAll(/(?:^|\n)stream\r?\n/g)) {
    const offset = start.index + start[0].length;
    const end = source.indexOf('\nendstream', offset);
    if (end === -1) continue;
    let decoded;
    try { decoded = inflateSync(pdf.subarray(offset, end)).toString('latin1'); }
    catch { continue; }
    for (const match of decoded.matchAll(/\[([^\]\n]*)\]\s*TJ\b/g)) {
      lines.push([...match[1].matchAll(/<([a-f0-9]+)>/gi)]
        .map(part => Buffer.from(part[1], 'hex').toString('latin1')).join(''));
    }
  }
  return lines.join(' ').replace(/\s+/g, ' ').trim();
}
