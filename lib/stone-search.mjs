// Search metadata only. The reviewed Nutstore stone families use these exact
// ten-digit code ranges; this never creates listings or decides availability.
export function stoneSearchKeywords(product = {}) {
  const codes = [product.sku, product.websiteSku, product.code, product.barcode];
  const stoneFamily = codes.some(code => /^8613[01]\d{5}$/.test(String(code || '').trim()));
  const text = [product.name, product.title, product.description, product.originalDescription]
    .filter(Boolean).join(' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  const semiPrecious = /\b(?:semi\s*precious|s\s+precious)\b/.test(text);
  const synthetic = /\bsynthetic\b/.test(text)
    && (stoneFamily || /\b(?:stones?|beads?)\b/.test(text));
  if (!stoneFamily && !semiPrecious && !synthetic) return '';
  return [
    'stone gemstone',
    semiPrecious ? 'semi precious semiprecious s precious' : '',
    stoneFamily && /\bturq\b/.test(text) ? 'turquoise' : '',
  ].filter(Boolean).join(' ');
}

// Old eligible catalogue snapshots do not yet contain these extra keywords.
// Only these searches need the narrow family/token supplement on the server.
export function needsStoneSearchCandidates(query) {
  return /\b(?:stones?|gemstones?|semiprecious|precious)\b/i.test(String(query || ''));
}
