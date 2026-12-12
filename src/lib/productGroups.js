import { letterSkuKey, ownsLetterSku } from './identifierNormalize.js';
import { parseSearchQuery, productMatchesSearchIntent } from '../../lib/search-language.mjs';

/**
 * Grouping key for a product row. An explicit admin variant group (migration
 * 052, attached as `groupId` when catalogGrouping is on) wins over the legacy
 * shared-barcode grouping. Prefixes (`g:` / `b:`) keep the two keyspaces from
 * colliding. When no groupId is present the result is barcode-based exactly as
 * before, so disabled behaviour is unchanged.
 */
export function variantGroupKey(product) {
  const adminGroup = String(product?.groupId || '').trim();
  if (adminGroup) return `g:${adminGroup}`;
  const barcode = String(product?.barcode || product?.code || '').trim();
  return barcode ? `b:${barcode}` : null;
}

// An exact code search for this group should show the requested style on the
// card, but must not turn that representation into an order selection.
export function spotlightChristmasPenCode(products, query) {
  const code = String(query || '').trim().toUpperCase();
  if (!/^86220001(?:5[4-9]|6[0-3])$/.test(code)) return products;
  return products.map((product) => {
    if (product?.groupId !== 'christmas-pens-8622000156' || !Array.isArray(product.variants)) return product;
    const matches = product.variants.filter((v) => [v.sku, v.websiteSku, v.barcode, v.code, v.id]
      .some((value) => String(value || '').trim().toUpperCase() === code));
    if (matches.length !== 1) return product;
    const match = matches[0];
    const image = match.image || match.localImage || match.images?.[0] || product.image;
    return {
      ...product,
      name: match.name || match.title,
      title: match.title || match.name,
      description: match.description || match.originalDescription || '',
      originalDescription: match.originalDescription || match.description || '',
      packDescription: match.packDescription || '',
      sku: match.sku || match.websiteSku || code,
      websiteSku: match.websiteSku || match.sku || code,
      code: match.code || match.barcode || code,
      barcode: match.barcode || match.code || code,
      parentSku: match.barcode || match.code || code,
      image,
      images: [image, ...(product.images || [])].filter((value, index, values) => value && values.indexOf(value) === index),
      price: match.price,
      unitsOfIssue: match.unitsOfIssue,
      minQty: match.minQty,
    };
  });
}

function deriveGroupTitle(variants) {
  const names = variants.map((v) => String(v.name || v.title || '').trim()).filter(Boolean);
  if (!names.length) return null;
  if (names.length === 1) return names[0];

  let prefix = names[0];
  for (const name of names.slice(1)) {
    let i = 0;
    while (i < prefix.length && i < name.length && prefix[i] === name[i]) i += 1;
    prefix = prefix.slice(0, i);
    if (!prefix.trim()) break;
  }

  const trimmed = prefix.replace(/[\s\-–|,]+$/, '').trim();
  if (trimmed.length >= 8) return trimmed;
  return names[0];
}

function isMalformedSku(product) {
  return /^\[?\s*object\s+object\s*\]?$/i.test(String(product?.sku ?? '').trim());
}

function validSkuIdentity(product) {
  if (isMalformedSku(product)) return '';
  return String(product?.sku || product?.id || '')
    .trim()
    .toUpperCase();
}

function barcodeIdentity(product) {
  return String(product?.barcode || product?.code || '')
    .trim()
    .toUpperCase();
}

// Admin grouping can contain a legacy duplicate whose SKU was imported as
// "[OBJECT OBJECT]" while retaining the same barcode as the real variant.
// Keep each valid source row by SKU, even when a colour range intentionally
// shares one barcode; keep a unique malformed row only when there is no
// matching valid member to replace it with.
function cleanAdminVariants(variants) {
  const out = [];
  const validSkuPositions = new Map();
  const validBarcodePositions = new Map();
  const malformedBarcodePositions = new Map();

  for (const variant of variants) {
    const skuKey = validSkuIdentity(variant);
    const barcodeKey = barcodeIdentity(variant);

    if (skuKey) {
      if (validSkuPositions.has(skuKey)) continue;

      if (barcodeKey && malformedBarcodePositions.has(barcodeKey)) {
        const position = malformedBarcodePositions.get(barcodeKey);
        out[position] = variant;
        malformedBarcodePositions.delete(barcodeKey);
        validSkuPositions.set(skuKey, position);
        if (!validBarcodePositions.has(barcodeKey)) validBarcodePositions.set(barcodeKey, position);
        continue;
      }

      validSkuPositions.set(skuKey, out.length);
      if (barcodeKey && !validBarcodePositions.has(barcodeKey)) validBarcodePositions.set(barcodeKey, out.length);
      out.push(variant);
      continue;
    }

    const fallbackKey = barcodeKey || String(variant?.id || '').trim().toUpperCase();
    if (!fallbackKey) {
      out.push(variant);
      continue;
    }
    if (validBarcodePositions.has(fallbackKey) || malformedBarcodePositions.has(fallbackKey)) continue;

    malformedBarcodePositions.set(fallbackKey, out.length);
    out.push(variant);
  }
  return out;
}

/** Collapse variant rows that share a barcode into one card with a variants[] list. */
export function groupProductsByBarcode(products, query = '') {
  const requested = letterSkuKey(query);
  const literalSku = String(query || '').trim().replace(/^sku\s*[:#]\s*/i, '').toUpperCase();
  if (!Array.isArray(products) || !products.length) return [];

  const groups = new Map();
  const order = [];

  for (const product of products) {
    const key = variantGroupKey(product);
    if (!key) {
      order.push({ type: 'single', product });
      continue;
    }
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push({ type: 'group', key });
    }
    groups.get(key).push(product);
  }

  const seenGroups = new Set();
  const out = [];

  for (const entry of order) {
    if (entry.type === 'single') {
      out.push(entry.product);
      continue;
    }
    if (seenGroups.has(entry.key)) continue;
    seenGroups.add(entry.key);

    const variants = groups.get(entry.key) || [];
    if (variants.length <= 1) {
      out.push(variants[0] || { id: entry.key, code: entry.key, barcode: entry.key, name: entry.key });
      continue;
    }

    // A shared barcode identifies the family, never a specific colour. An
    // exact member SKU can override the display default for this search only.
    // The Christmas pen range deliberately requires a separate choice.
    const selected = literalSku && variants[0].groupId !== 'christmas-pens-8622000156'
      && variants.find(v => ownsLetterSku(v, requested) || [v.sku, v.websiteSku]
        .some(value => String(value || '').trim().toUpperCase() === literalSku));
    const rep = selected || variants.find((v) => v.image || v.localImage) || variants[0];
    const isAdminGroup = Boolean(rep.groupId);
    // Card identity (code/barcode) must come from a real member, never the group
    // key — for an admin group the key is `g:<uuid>`. Prefer the requested or designated
    // primary member; fall back to the image-preferring rep.
    const primarySkuKey = String(rep.groupPrimarySku || '').trim().toUpperCase();
    const primaryMember = selected || (isAdminGroup
      ? (variants.find((v) => String(v.sku || v.id || '').trim().toUpperCase() === primarySkuKey) || rep)
      : rep);
    const adminTitle = isAdminGroup ? String(rep.groupTitle || '').trim() : '';
    // Preserve a complete sellable item's description on a grouped card. The
    // variant badge communicates alternatives; a shared-prefix label can cut
    // off useful colour and size details.
    const groupTitle = (selected && (selected.name || selected.title)) || adminTitle || primaryMember.name || primaryMember.title || deriveGroupTitle(variants) || entry.key;
    const displayVariants = isAdminGroup ? cleanAdminVariants(variants) : variants;
    const groupImages = displayVariants.flatMap((v) => v.images || (v.image ? [v.image] : [])).filter(Boolean);
    // Keep barcode-group ids byte-identical to before (`group_<barcode>`); admin
    // groups get a stable, distinct id.
    const idKey = isAdminGroup
      ? `g_${rep.groupId}`
      : String(primaryMember.barcode || primaryMember.code || entry.key.replace(/^b:/, ''));

    out.push({
      // Admin groups use the designated primary member for card metadata as
      // well as its image, so SKU, barcode, modal default, and image cannot
      // disagree. Legacy barcode groups retain the previous representative.
      ...(isAdminGroup ? primaryMember : rep),
      id: `group_${idKey}`,
      code: primaryMember.code || rep.code || '',
      barcode: primaryMember.barcode || rep.barcode || '',
      parentSku: primaryMember.barcode || rep.barcode || primaryMember.code || '',
      name: groupTitle,
      title: groupTitle,
      image: isAdminGroup
        ? (primaryMember.image || primaryMember.localImage || primaryMember.images?.[0] || groupImages[0] || '')
        : (rep.image || rep.localImage || groupImages[0] || ''),
      images: groupImages.length ? [...new Set(groupImages)] : rep.images,
      isVariantGroup: true,
      variantCount: displayVariants.length,
      variants: displayVariants,
      ...(isAdminGroup || selected ? { primaryVariantId: primaryMember.id } : {}),
    });
  }

  return out;
}

/** When search matches one variant, keep siblings that share the same barcode. */
export function expandBarcodeSiblings(pool, matched, query = '') {
  if (!Array.isArray(matched) || !matched.length) return matched || [];

  const keys = new Set(matched.map(variantGroupKey).filter(Boolean));
  if (!keys.size) return matched;

  const ids = new Set(matched.map((p) => p.id));
  for (const product of pool) {
    const key = variantGroupKey(product);
    if (key && keys.has(key)) ids.add(product.id);
  }

  const out = [];
  const seen = new Set();
  for (const product of matched) {
    if (seen.has(product.id) || !ids.has(product.id)) continue;
    out.push(product);
    seen.add(product.id);
  }
  for (const product of pool) {
    if (seen.has(product.id) || !ids.has(product.id)) continue;
    out.push(product);
    seen.add(product.id);
  }
  // Group alternatives must obey the same shopping promises as the match.
  // Otherwise an image-bearing sibling can become the card representative
  // despite exceeding the budget or having the wrong size/colour/stock.
  const intent = parseSearchQuery(query);
  return out.filter((product) => productMatchesSearchIntent(product, intent));
}
