// Collection membership is private runtime configuration, separate from the code package.
// The response carries only a row's browsing eligibility, never the private rule map.
const CATEGORIES = new Set(['books', 'files', 'writing', 'measuring', 'erasers', 'glue', 'accessories', 'art', 'other']);
const unavailable = Object.freeze({ ready: false, excluded: true });
let cachedRaw;
let cachedPolicy;

export function parseSchoolCollectionPolicy(raw) {
  try {
    const source = JSON.parse(raw);
    if (source?.version !== 1 || source.active !== true || !source.rules || Array.isArray(source.rules) || typeof source.rules !== 'object') return null;
    if (!Array.isArray(source.excludedSkus) || !Array.isArray(source.excludedSourceCodes)) return null;
    if (![...source.excludedSkus, ...source.excludedSourceCodes].every(value => typeof value === 'string' && value.trim())) return null;
    let bookRules = null;
    if (source.bookRules !== undefined) {
      if (!source.bookRules || Array.isArray(source.bookRules) || typeof source.bookRules !== 'object') return null;
      bookRules = new Map();
      for (const [sku, code] of Object.entries(source.bookRules)) {
        if (!sku.trim() || typeof code !== 'string' || !code.trim() || bookRules.has(sku.trim())) return null;
        bookRules.set(sku.trim(), code.trim());
      }
    }
    const rules = new Map();
    for (const [sku, rule] of Object.entries(source.rules)) {
      if (!sku.trim() || !rule || typeof rule.sourceCode !== 'string' || !rule.sourceCode.trim() || !CATEGORIES.has(rule.category)) return null;
      const key = sku.trim();
      if (rules.has(key)) return null;
      rules.set(key, { sourceCode: rule.sourceCode.trim(), category: rule.category });
    }
    return { rules, bookRules, excludedSkus: new Set(source.excludedSkus.map(value => value.trim())), excludedSourceCodes: new Set(source.excludedSourceCodes.map(value => value.trim())) };
  } catch {
    return null;
  }
}

export function schoolCollectionPolicyForRow(row, raw = process.env.BACK_TO_SCHOOL_POLICY_JSON) {
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedPolicy = parseSchoolCollectionPolicy(raw);
  }
  if (!cachedPolicy) return unavailable;
  const sku = String(row?.sku || '').trim();
  const sourceCode = String(row?.barcode || '').trim();
  if (!sku || cachedPolicy.excludedSkus.has(sku) || cachedPolicy.excludedSourceCodes.has(sourceCode)) return { ready: true, excluded: true };
  const rule = cachedPolicy.rules.get(sku);
  const bookEligibility = cachedPolicy.bookRules ? { booksEligible: cachedPolicy.bookRules.get(sku) === sourceCode } : {};
  if (!rule) return { ready: true, ...bookEligibility };
  if (rule.sourceCode !== sourceCode) return { ready: true, excluded: true };
  return { ready: true, category: rule.category, ...bookEligibility };
}

export function attachSchoolCollectionPolicy(products, raw = process.env.BACK_TO_SCHOOL_POLICY_JSON) {
  return products.map(product => ({
    ...product,
    schoolCollection: schoolCollectionPolicyForRow(product, raw),
    ...(Array.isArray(product.variants) ? { variants: attachSchoolCollectionPolicy(product.variants, raw) } : {}),
  }));
}
