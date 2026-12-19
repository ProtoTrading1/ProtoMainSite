import {ballsAliasMatches,isBallsAlias} from '../../lib/834-customer-gallery.mjs';
import { verifiedProductSearchTerms } from '../../lib/verified-product-search-terms.mjs';
import { stoneSearchKeywords } from '../../lib/stone-search.mjs';
import { isMeasurementText, literalSearchTitle, matchesCompactPieceCount } from '../../lib/search-normalization.mjs';
export const SEARCH_MIN_CONFIDENCE = 50;

import {
  letterSkuKey, ownsLetterSku,
  isAlphabeticSuffixVariant,
  isIdentifierQuery,
  normalizeIdentifier,
  numericSkuMatchRank,
  numericSkuPrefix,
  literalSkuCandidate, matchesLiteralSku,
} from './identifierNormalize.js';
import {
  firstRelatedSearchTerm, parseSearchQuery, productMatchesSearchIntent,
  searchQueryUsesFamily, searchQueryVariants, singularizeSearchWord, normalizeSearchCompounds, searchTypoMatch,
} from '../../lib/search-language.mjs';

const SCORE = {
  EXACT_SKU: 100,
  EXACT_BARCODE: 99,
  SKU_VARIANT: 98,
  SKU_PREFIX: 94,
  BARCODE_PREFIX: 93,
  EXACT_NAME: 95,
  HEAD_NOUN_NAME: 92,
  NAME_PREFIX: 90,
  WHOLE_WORD_NAME: 85,
  MODIFIER_NAME: 80,
  DESCRIPTION: 70,
  KEYWORD: 60,
  TYPO: 50,
};

const searchIndex = new WeakMap();
const suggestionCache = new WeakMap();
const datasetIndex = new WeakMap();

function normalize(value) {
  return normalizeSearchCompounds(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compact(value) {
  return normalize(value).replace(/\s+/g, '');
}

export function getRelatedSearchTerm(value) {
  return firstRelatedSearchTerm(value);
}

function words(text) {
  return normalize(normalizeSearchCompounds(text)).split(/\s+/).filter(Boolean).map(singularizeSearchWord);
}

function significantWords(text) {
  const tokens = words(text);
  return tokens.filter((token, index) => token.length >= 2 || /^\d$/.test(token)
    || (token === 't' && tokens[index + 1] === 'shirt')
    || (/^[a-z]$/.test(token) && /^(?:usb|type|class|grade|size)$/.test(tokens[index - 1] || '')));
}

function wholeWordIn(text, token) {
  if (!token) return false;
  return words(text).includes(token);
}

/** Title segment before | or dash; trim at "with/for/…" trailing phrases. */
function primaryNameWords(name) {
  const segment = String(name || '').split(/\||\u2013|\u2014|–/)[0];
  let ws = words(segment);
  const tail = ws.findIndex((w) => ['with', 'for', 'and', 'in', 'of'].includes(w));
  if (tail > 0) ws = ws.slice(0, tail);
  return ws;
}

function phraseHead(name) {
  const ws = primaryNameWords(name);
  return ws.length ? ws[ws.length - 1] : null;
}

/** Leading word in a two-word compound (e.g. "Bag Strap", "Pen Case") — not the product type. */
function isLeadingCompoundModifier(name, token) {
  const ws = primaryNameWords(name);
  return ws.length === 2 && ws[0] === token && ws[1] !== token;
}

function skuValues(product) {
  return [product.websiteSku, product.sku, product.id, product.groupPrimarySku]
    .filter(Boolean)
    .map((v) => String(v));
}

function barcodeValues(product) {
  return [product.barcode, product.code, product.parentSku]
    .filter(Boolean)
    .map((v) => String(v));
}

function productSearchText(product) {
  const pathLabels = (product.categoryPath || []).join(' ');
  return [
    product.code,
    product.websiteSku,
    product.parentSku,
    product.barcode,
    product.name,
    product.description,
    product.colour,
    product.size,
    product.style,
    product.casePack,
    product.marginCue,
    product.supplier,
    product.brand,
    pathLabels,
    ...(product.badges || []),
    ...(product.tags || []).map((t) => (typeof t === 'string' ? t : t.label || '')),
  ]
    .filter(Boolean)
    .join(' ');
}

function isSoftToyProduct(product) {
  const text = normalize([
    product.name,
    product.description,
    product.originalDescription,
    product.category,
    product.categoryLabel,
    (product.categoryPath || []).join(' '),
  ].filter(Boolean).join(' '));
  return /\b(?:soft toys?|plush toys?|stuffed (?:toys?|animals?)|teddy bears?|cuddly toys?)\b/.test(text);
}

function getSearchIndex(product) {
  const cached = searchIndex.get(product);
  if (cached) return cached;

  const name = normalize(product.name);
  const nameCompact = compact(product.name);
  const nameWords = words(product.name);
  const description = normalize(product.description || product.originalDescription || '');
  const descWords = words(product.description || product.originalDescription || '');
  const reviewedTerms = verifiedProductSearchTerms(product);
  const keywordText = normalize([
    stoneSearchKeywords(product),
    reviewedTerms,
    product.colour,
    product.size,
    product.style,
    product.casePack,
    product.marginCue,
    product.supplier,
    product.brand,
    (product.categoryPath || []).join(' '),
    ...(product.badges || []),
    ...(product.tags || []).map((t) => (typeof t === 'string' ? t : t.label || '')),
  ].filter(Boolean).join(' '));
  const specificKeywordText = normalize([
    stoneSearchKeywords(product),
    reviewedTerms,
    product.colour, product.size, product.style, product.casePack,
    product.marginCue, product.supplier, product.brand,
    ...(product.badges || []),
    ...(product.tags || []).map((t) => (typeof t === 'string' ? t : t.label || '')),
  ].filter(Boolean).join(' '));

  const skus = skuValues(product).map((v) => ({
    norm: normalize(v),
    compact: compact(v),
    idNorm: normalizeIdentifier(v),
  }));
  const barcodes = barcodeValues(product).map((v) => ({
    norm: normalize(v),
    compact: compact(v),
    idNorm: normalizeIdentifier(v),
  }));

  const index = {
    name,
    nameCompact,
    nameWords,
    reviewedWords: words(reviewedTerms),
    phraseWords: primaryNameWords(product.name),
    phraseHead: phraseHead(product.name),
    description,
    descWords,
    keywordText,
    specificKeywordText,
    skus,
    barcodes,
    rawText: productSearchText(product),
  };
  searchIndex.set(product, index);
  return index;
}

export function prepareSearchIndex(products) {
  if (!Array.isArray(products) || datasetIndex.has(products)) return;
  const tokenMap = new Map();
  const add = (token, product) => {
    if (!token) return;
    let matches = tokenMap.get(token);
    if (!matches) {
      matches = new Set();
      tokenMap.set(token, matches);
    }
    matches.add(product);
  };

  for (const product of products) {
    const index = getSearchIndex(product);
    const tokens = new Set([
      ...index.nameWords,
      ...index.descWords,
      ...words(index.keywordText),
      index.nameCompact,
      ...index.skus.flatMap((value) => [value.norm, value.compact, value.idNorm]),
      ...index.barcodes.flatMap((value) => [value.norm, value.compact, value.idNorm]),
    ]);
    for (const token of tokens) add(token, product);
  }
  datasetIndex.set(products, { tokenMap, vocabulary: [...tokenMap.keys()], candidateMap: new Map() });
}

function intersectSets(left, right) {
  if (!left) return new Set(right);
  const result = new Set();
  const [small, large] = left.size <= right.size ? [left, right] : [right, left];
  for (const value of small) {
    if (large.has(value)) result.add(value);
  }
  return result;
}

function candidateProducts(products, query) {
  prepareSearchIndex(products);
  const prepared = datasetIndex.get(products);
  if (!prepared) return products;
  if (isIdentifierQuery(query) || isBareModelQuery(query)) return products;

  const tokens = significantWords(query);
  if (tokens.length === 0) return products;

  let candidates = null;
  for (const token of tokens) {
    let tokenMatches = prepared.candidateMap.get(token);
    if (!tokenMatches) {
      // Retain lower-ranked word prefixes even when another product supplies
      // the exact token. Candidate retrieval must not depend on catalogue mix.
      tokenMatches = new Set(prepared.tokenMap.get(token) || []);
      for (const word of prepared.vocabulary) {
        const prefixMatch = word.startsWith(token) || token.startsWith(word);
        const typoMatch = token.length >= 4
          && word.length >= 4
          && /^[a-z]+$/.test(token)
          && /^[a-z]+$/.test(word)
          && Math.abs(token.length - word.length) <= 2
          && searchTypoMatch(token, word);
        if (!prefixMatch && !typoMatch) continue;
        for (const product of prepared.tokenMap.get(word)) tokenMatches.add(product);
      }
      prepared.candidateMap.set(token, tokenMatches);
      if (prepared.candidateMap.size > 120) prepared.candidateMap.delete(prepared.candidateMap.keys().next().value);
    }
    candidates = intersectSets(candidates, tokenMatches);
    if (candidates.size === 0) break;
  }
  return candidates ? [...candidates] : products;
}

function isAvailable(product) {
  const raw = product?.stockOnHand ?? product?.stockQty ?? product?.available_stock ?? product?.stock_qty;
  if (raw !== undefined && raw !== null && raw !== '') {
    const qty = Number(raw);
    if (Number.isFinite(qty) && qty > 0) return true;
    return product?.toOrder === true
      || product?.to_order === true
      || product?.orderableWhenOutOfStock === true
      || product?.orderable_when_out_of_stock === true
      || product?.availability?.canOrder === true;
  }
  return product?.inStock !== false;
}

function scoreExactSku(index, token, tokenCompact) {
  for (const sku of index.skus) {
    if (sku.norm === token || sku.compact === tokenCompact) return SCORE.EXACT_SKU;
  }
  return 0;
}

function scoreExactBarcode(index, token, tokenCompact) {
  for (const bc of index.barcodes) {
    if (bc.norm === token || bc.compact === tokenCompact) return SCORE.EXACT_BARCODE;
  }
  return 0;
}

function scoreIdentifierPrefix(index, token, tokenCompact) {
  if (tokenCompact.length < 3) return 0;
  for (const sku of index.skus) {
    if (sku.compact.startsWith(tokenCompact)) return SCORE.SKU_PREFIX;
  }
  for (const barcode of index.barcodes) {
    if (barcode.compact.startsWith(tokenCompact)) return SCORE.BARCODE_PREFIX;
  }
  return 0;
}

function scoreNameMatch(index, token, tokenCompact) {
  if (index.name === token || index.nameCompact === tokenCompact) return SCORE.EXACT_NAME;

  const isWholeWord = wholeWordIn(index.name, token);
  if (index.phraseHead === token && isWholeWord) return SCORE.HEAD_NOUN_NAME;
  if (isLeadingCompoundModifier(index.name, token)) return SCORE.MODIFIER_NAME;

  if (index.name.startsWith(token) || index.nameCompact.startsWith(tokenCompact)) {
    // Multi-word names starting with the token are modifier compounds, not true prefixes.
    if (index.phraseWords.length > 1 && index.phraseWords[0] === token) {
      return isWholeWord ? SCORE.WHOLE_WORD_NAME : SCORE.MODIFIER_NAME;
    }
    return SCORE.NAME_PREFIX;
  }

  if (isWholeWord) return SCORE.WHOLE_WORD_NAME;
  if ((token.length >= 4 || token === 'dia') && index.nameWords.some((word) => word.startsWith(token))) return SCORE.NAME_PREFIX;
  return 0;
}

function scoreDescriptionMatch(index, token) {
  if (wholeWordIn(index.description, token)) return SCORE.DESCRIPTION;
  return 0;
}

function scoreKeywordMatch(index, token, allowCategory) {
  if (wholeWordIn(allowCategory ? index.keywordText : index.specificKeywordText, token)) return SCORE.KEYWORD;
  return 0;
}

function scoreTypoOnName(index, token) {
  if (token.length < 4) return 0;
  for (const word of index.nameWords) {
    if (searchTypoMatch(token, word)) return SCORE.TYPO;
  }
  // Only reviewed product language, never category labels, codes or pack data.
  for (const word of index.reviewedWords) {
    if (searchTypoMatch(token, word)) return SCORE.TYPO;
  }
  return 0;
}

function scoreToken(index, token, allowCategory = true) {
  const t = singularizeSearchWord(normalize(token));
  const tCompact = compact(token);
  if (!t) return 0;

  return (
    scoreExactSku(index, t, tCompact)
    || scoreExactBarcode(index, t, tCompact)
    || (!/^20\d{2}$/.test(t) && scoreIdentifierPrefix(index, t, tCompact))
    || scoreNameMatch(index, t, tCompact)
    || scoreDescriptionMatch(index, t)
    || scoreKeywordMatch(index, t, allowCategory)
    || scoreTypoOnName(index, t)
  );
}

function isBareModelQuery(query) {
  return !isMeasurementText(query) && /^(?=.*[a-z])(?=.*\d)[a-z0-9]+$/i.test(String(query || '').trim());
}

function scoreIdentifierQuery(product, query, allowModelFallback = false) {
  const queryId = normalizeIdentifier(query);
  if (!queryId) return 0;
  if(ballsAliasMatches(product,query))return SCORE.EXACT_SKU;

  const literal = String(query).trim().toLowerCase();
  if (skuValues(product).some(value => value.trim().toLowerCase() === literal)) return SCORE.EXACT_SKU + 2;
  if (barcodeValues(product).some(value => value.trim().toLowerCase() === literal)) return SCORE.EXACT_BARCODE + 2;

  const index = getSearchIndex(product);
  let score = 0;

  for (const sku of index.skus) {
    if (sku.idNorm === queryId) return SCORE.EXACT_SKU;
  }

  for (const bc of index.barcodes) {
    if (bc.idNorm === queryId) score = Math.max(score, SCORE.EXACT_BARCODE);
  }
  if (score > 0) return score;

  if (/^\d+$/.test(queryId)) {
    for (const sku of index.skus) {
      if (isAlphabeticSuffixVariant(sku.idNorm, queryId)) {
        score = Math.max(score, SCORE.SKU_VARIANT);
      }
    }
    for (const bc of index.barcodes) {
      if (isAlphabeticSuffixVariant(bc.idNorm, queryId)) {
        score = Math.max(score, SCORE.SKU_VARIANT);
      }
    }
  }

  // Only a bare model token may fall back to the title. Labels, numeric
  // identifiers and punctuation variants retain identifier-only behavior.
  if (allowModelFallback && isBareModelQuery(query)
    && (matchesCompactPieceCount(query, product)
      || words(`${product.name || ''} ${product.title || ''}`).includes(String(query).trim().toLowerCase()))) {
    return SCORE.WHOLE_WORD_NAME;
  }
  return score;
}

function scoreProduct(product, query, allowCategory = true, allowModelFallback = false) {
  const q = normalize(query);
  if (!q) return 0;

  if (isIdentifierQuery(query) || isBareModelQuery(query)) {
    return scoreIdentifierQuery(product, query, allowModelFallback);
  }

  const significant = significantWords(q);
  if (significant.length === 0) return 0;

  const index = getSearchIndex(product);
  let total = 0;

  for (const token of significant) {
    const tokenScore = scoreToken(index, token, allowCategory);
    if (tokenScore < SEARCH_MIN_CONFIDENCE) return 0;
    total += tokenScore;
  }

  const phrase = significant.join(' ');
  if (phrase.length >= 4 && (index.name.includes(phrase) || index.description.includes(phrase))) {
    total += 10;
  }

  return total;
}

export function fuzzyFilter(products, query, options = {}) {
  const title = isIdentifierQuery(query) || numericSkuPrefix(query) || literalSkuCandidate(query)
    ? '' : literalSearchTitle(query);
  const exactTitles = title ? products.filter(p => [p.name, p.title].some(
    value => literalSearchTitle(value) === title,
  )) : [];
  const matches = fuzzyFilterRanked(products, query, options);
  if (!exactTitles.length) return matches;
  const exact = new Set(exactTitles);
  const matched = new Set(matches);
  // Keep the relevance/availability ordering among already-ranked titles.
  return [...matches.filter(p => exact.has(p)), ...exactTitles.filter(p => !matched.has(p)),
    ...matches.filter(p => !exact.has(p))];
}

function fuzzyFilterRanked(products, query, { progressive = false } = {}) {
  const literal = literalSkuCandidate(query);
  if (literal) {
    const exact = products.filter(product => matchesLiteralSku(product, literal));
    if (exact.length) return exact;
  }
  const key = letterSkuKey(query);
  if (key) {
    const exact = products.filter(product => ownsLetterSku(product, key));
    if (exact.length) return exact;
  }
  // Exact reviewed aliases are identifiers, even when slash syntax resembles a measurement.
  if(isBallsAlias(query))return products.filter(product=>ballsAliasMatches(product,query));
  const prefix = numericSkuPrefix(query);
  const yearQuery = /^20\d{2}$/.test(prefix);
  const prefixMatches = prefix ? products
    .map((product) => ({ product, rank: numericSkuMatchRank(product, prefix) }))
    .filter(({ rank }) => rank > 0)
    .sort((left, right) => right.rank - left.rank)
    .map(({ product }) => product) : [];
  // Longer input can itself be a complete code. Only storefront discovery
  // may fall back to longer neighbours, and only when no exact item exists.
  if (prefix && !yearQuery && (prefix.length <= 4 || progressive)) {
    if (prefix.length > 5 && prefixMatches.some(p => numericSkuMatchRank(p, prefix) >= 2)) {
      return prefixMatches.filter(p => numericSkuMatchRank(p, prefix) >= 2 ||
        [p.sku, p.websiteSku, p.barcode, p.code].some(v => isAlphabeticSuffixVariant(normalizeIdentifier(v), prefix)));
    }
    return prefixMatches;
  }
  const intent = parseSearchQuery(query);
  const variants = searchQueryVariants(query);
  const eligible = products.filter((product) => productMatchesSearchIntent(product, intent));
  if (variants.length === 0) return eligible;
  const minimumScore = variants.length > 1 ? SCORE.KEYWORD : SEARCH_MIN_CONFIDENCE;
  const isSoftToyFamily = searchQueryUsesFamily(query, 'soft toy');
  // A category named "Bags & wallets" must not make a backpack a wallet.
  const objectQuery = ['wallet', 'handbag', 'backpack', 'notebook', 'salad server', 'hair clip', 'hair tie', 'paint brush', 'hair brush', 'gift bag', 'makeup brush', 'sticky note', 't shirt']
    .some((family) => searchQueryUsesFamily(query, family)) || /\bbags?\b/.test(intent.text);

  const candidateSet = new Set();
  for (const variant of variants) {
    for (const product of candidateProducts(products, isIdentifierQuery(query) ? query : variant)) {
      if (productMatchesSearchIntent(product, intent)) candidateSet.add(product);
    }
  }

  const yearIdentifier = /^20\d{2}$/.test(String(query).trim()) ? normalizeIdentifier(query) : null;
  const charmQuery = /\bcharms?\b/i.test(query);
  const earringsQuery = /^(earrings?|earings?)$/i.test(query.trim());
  const scored = [...candidateSet]
    .filter(p => !charmQuery || !/\bcharming\b/i.test(p.name || p.title)
      || /\bcharms?\b/i.test(p.name || p.title))
    .filter((product) => !isSoftToyFamily || isSoftToyProduct(product)
      || (normalize(query).split(' ').length >= 3 && normalize(product.name || product.title) === normalize(query)))
    .map((product) => ({
      product,
      directType: earringsQuery && /\bearrings?\b/i.test(product.name || product.title)
        && !/\b(tags?|displays?|boxes?|box|stands?|hooks?|cards?|backs?|findings?)\b/i.test(product.name || product.title),
      exactYearCode: yearIdentifier !== null && [...skuValues(product), ...barcodeValues(product)]
        .some(value => normalizeIdentifier(value) === yearIdentifier),
      exactTitle: !isIdentifierQuery(query) && !isBareModelQuery(query) && normalize(product.name) === normalize(query),
      score: Math.max(...variants.map((variant, index) => {
        const score = scoreProduct(product, isIdentifierQuery(query) ? query : variant, !objectQuery, isBareModelQuery(query));
        return score > 0 ? score + (index === 0 ? 15 : 0) : 0;
      })),
    }))
    .filter((item) => item.score >= minimumScore)
    .sort((a, b) => {
      const exactYearCodeDelta = Number(b.exactYearCode) - Number(a.exactYearCode);
      if (exactYearCodeDelta !== 0) return exactYearCodeDelta;
      const exactTitleDelta = Number(b.exactTitle) - Number(a.exactTitle);
      if (exactTitleDelta !== 0) return exactTitleDelta;
      if (a.directType !== b.directType) return Number(b.directType) - Number(a.directType);
      const scoreDelta = b.score - a.score;
      if (scoreDelta !== 0) return scoreDelta;
      return Number(isAvailable(b.product)) - Number(isAvailable(a.product));
    });

  const textMatches = scored.map((item) => item.product);
  return yearQuery ? [...new Set([...prefixMatches, ...textMatches])] : textMatches;
}

export function getSuggestions(products, query, limit = 8) {
  if (!query || !query.trim()) return [];
  let cache = suggestionCache.get(products);
  if (!cache) {
    cache = new Map();
    suggestionCache.set(products, cache);
  }
  // Punctuation carries price intent (R28.50 versus R28 50), so it must not
  // be erased from the cache identity before the query is parsed.
  const key = `${String(query).trim().toLowerCase()}::${limit}`;
  if (cache.has(key)) return cache.get(key);
  const result = fuzzyFilter(products, query, { progressive: true }).slice(0, limit);
  cache.set(key, result);
  if (cache.size > 80) cache.delete(cache.keys().next().value);
  return result;
}
