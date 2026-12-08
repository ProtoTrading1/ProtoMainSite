// Search-only evidence reviewed on 2026-12-08. These exact product photos show
// transparent A4 11-hole loose-leaf filing sleeves, in distinct 10/100 packs:
// /storage/v1/object/public/product-images/MQ005-10/1.jpg and MQ005-100/1.jpg
// on the website's yiqsvwajozafvalwcero Supabase project. Never infer that all
// sleeves are clear/plastic, or change displayed copy, packs or availability.
export const REVIEWED_SEARCH_SKUS = ['MQ005-10', 'MQ005-100'];

export function reviewedSearchKeywords(product = {}) {
  const sku = String(product.websiteSku || product.sku || product.id || '').trim().toUpperCase();
  if (!REVIEWED_SEARCH_SKUS.includes(sku)) return '';
  const text = String(product.name || product.title || product.description || product.originalDescription || '')
    .replace(/\(MQ005-(?:10|100)\)/gi, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const count = sku === 'MQ005-10' ? '10' : '100';
  // Reused codes or changed source identity must be reviewed again.
  if (!new RegExp(`^motarro looses? sl(?:ea|ee)ves ${count} pages$`).test(text)) return '';
  return 'clear transparent plastic filing sleeves loose leaf A4 11 hole';
}

export function needsReviewedSearchCandidates(query) {
  return /\b(?:sleeves?|sleaves?|loose[ -]+leaf)\b/i.test(String(query || ''));
}
