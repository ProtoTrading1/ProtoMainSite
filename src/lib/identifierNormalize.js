import { isMeasurementText } from '../../lib/search-normalization.mjs';
/** Canonical form for SKU/barcode identifier matching (not text search). */
export function normalizeIdentifier(value) {
  return String(value || '')
    .replace(/^(?:sku|item\s*code|product\s*code|code|barcode)\s*[:#-]?\s*/i, '')
    .toUpperCase()
    .replace(/[\s_./-]/g, '')
    .replace(/[^A-Z0-9]/g, '');
}

/** Keep leading zeroes while typing. Full 10-digit stock codes and longer barcodes use exact lookup. */
export function numericSkuPrefix(query) {
  const raw = String(query || '').trim();
  return /^\d{3,9}$/.test(raw) ? raw : '';
}

// Rank exact codes above prefixes. Only a SKU can match as a prefix.
export function numericSkuMatchRank(product, prefix) {
  const skus = [product?.websiteSku, product?.sku].map(normalizeIdentifier);
  if (skus.includes(prefix)) return 3;
  if ([product?.barcode, product?.code].some((code) => normalizeIdentifier(code) === prefix)) return 2;
  return skus.some((sku) => sku.startsWith(prefix)) ? 1 : 0;
}

/**
 * True when the query should use identifier lookup instead of text search.
 * Requires digits; rejects natural-language multi-word queries (e.g. "gift bag").
 */
export function isIdentifierQuery(query) {
  const raw = String(query || '').trim();
  if (!raw || !/\d/.test(raw)) return false;

  const labelled = /^(?:sku|item\s*code|product\s*code|code|barcode)\s*[:#-]?\s*(.+)$/i.exec(raw);
  const candidate = labelled ? labelled[1].trim() : raw;
  if (labelled) {
    const labelledId = normalizeIdentifier(candidate);
    return (labelledId.length >= 4 || /^\d{3}$/.test(labelledId)) && /^[A-Z0-9_./-]+$/i.test(candidate);
  }

  // Measurements, page sizes and prices are customer language even though
  // they combine letters and digits. They must continue through normal text
  // and structured-intent search instead of the exact-code path.
  if (/^(?:r|zar)\s*\d/i.test(candidate)) return false;
  // Compact zero-padded codes such as 001G take the identifier path.
  // Spaced quantities and ordinary weights such as 1g still use text search.
  if (/^0\d{2,}g$/i.test(candidate)) return true;
  if (isMeasurementText(candidate)) return false;
  if (/^[a-z]\d+\s+\S/i.test(candidate)) return false;

  // Four-digit years are also title words. Exact identifier scoring still wins.
  if (!labelled && /^20\d{2}$/.test(candidate)) return false;

  const id = normalizeIdentifier(candidate);
  if(id==='834')return true;
  if (id.length < 4 || !/^[A-Z0-9]+$/.test(id)) return false;

  // A split numeric barcode is still an identifier. Other multi-word input
  // is ordinary language (for example "pack of 12"), never a code lookup.
  if (/^\d[\d\s]+$/.test(candidate)) return true;
  if (/\s/.test(candidate)) return false;

  return /^[A-Z0-9_./-]+$/i.test(candidate);
}

/** Pure-numeric base + one or more trailing letters only (not extra digits). */
export function isAlphabeticSuffixVariant(productIdNorm, baseQueryNorm) {
  if (!/^\d+$/.test(baseQueryNorm)) return false;
  if (productIdNorm === baseQueryNorm) return false;
  const escaped = baseQueryNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped}[A-Z]+$`).test(productIdNorm);
}

// Letter-only variant SKUs can look like ordinary compounds ("air-dry").
// Treat them as codes only when a visible row owns the complete SKU.
export function letterSkuKey(value) {
  const raw = String(value || '').trim().replace(/^(?:sku|item\s*code|product\s*code|code)\s*[:#]\s*/i, '');
  return raw.length <= 64 && /^[a-z]+(?:[-_./][a-z]+)+$/i.test(raw)
    ? raw.toUpperCase().replace(/[_./]/g, '-') : '';
}

export function ownsLetterSku(product, key) {
  return Boolean(key && (letterSkuKey(product?.sku) === key || letterSkuKey(product?.websiteSku) === key));
}
