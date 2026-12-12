// Reviewed against the public listings and exact Positill items.
export function verifiedProductSearchTerms(product) {
  const sku = String(product?.websiteSku || product?.sku || '').trim().toUpperCase();
  const description = [product?.name, product?.title, product?.description, product?.originalDescription]
    .filter(Boolean).join(' ').toLowerCase();

  if (sku === '001G' && /\b(?:craft|kraft) paper\b/.test(description) && /\bbrown\b/.test(description)) {
    return 'brown kraft roll';
  }

  if (['MQ005-10', 'MQ005-100'].includes(sku) && /\bmotarro\b/.test(description)
      && /\b(?:sleaves|sleeves)\b/.test(description)) {
    return 'a4 plastic sleeves';
  }

  const brand = sku === 'NAVIGATOR' ? 'navigator' : sku === 'ROTA-500' ? 'rotatrim' : '';
  if (brand && description.includes(brand) && /\ba4\b/.test(description)
      && /\b(?:photo)?copy paper\b/.test(description)) {
    return 'a4 printer paper ream';
  }

  return '';
}
