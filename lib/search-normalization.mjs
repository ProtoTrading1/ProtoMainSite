// Search text only: never rewrite displayed descriptions, identifiers or units.
// Each rule represents the same spelling/object, not a related recommendation.
const COMPOUNDS = /\b(?:key[\s-]*rings?|key[\s-]*chains?|note[\s-]*books?|table[\s-]*cloths?|ear[\s-]*rings?|e[\s/.-]+rings?|neck[\s-]*laces?|gift[\s-]*bags?|pencil[\s-]*cases?|make[\s-]+up|ear[\s-]*phones?|head[\s-]*phones?|blue[\s-]+tooth|zip[\s-]*locks?|hair[\s-]*bands?|head[\s-]*bands?|(?:t|tee)[\s-]*shirts?|colou?r[\s-]+in|s[\s/.-]+steel)\b/gi;

// Reviewed spelling errors in product nouns only. Keep codes and modifiers intact.
const spellings = new Map([
  ['flwoer', 'flower'], ['flwoers', 'flowers'], ['frmae', 'frame'], ['frmaes', 'frames'],
  ['braclet', 'bracelet'], ['braclets', 'bracelets'], ['neckalce', 'necklace'],
  ['pencisl', 'pencils'], ['notebok', 'notebook'], ['servietes', 'serviettes'],
]);

export function correctedSearchWords(value) {
  return String(value || '').replace(/(^|\s)(flip)\s+fike(s?)(?=\s|$)/gi, '$1$2 file$3')
    .replace(/(^|\s)([a-z]+)(?=\s|$)/gi, (whole, space, word) =>
      spellings.has(word.toLowerCase()) ? space + spellings.get(word.toLowerCase()) : whole);
}

export function normalizeSearchCompounds(value) {
  return correctedSearchWords(value).replace(/\bfilp(?=\s+files?\b)/gi, 'flip').replace(/(?<![\w.,])(\d+)\s*(?:pcs|pieces?)\b/gi, '$1 pcs').replace(COMPOUNDS, phrase => {
    const compact = phrase.toLowerCase().replace(/[\s/.-]/g, '');
    if (/^key(?:ring|chain)/.test(compact)) return 'keyring';
    if (/^(?:earring|ering)/.test(compact)) return 'earring';
    if (/^(?:t|tee)shirt/.test(compact)) return 't shirt';
    if (/^giftbag/.test(compact)) return 'gift bag';
    if (/^pencilcase/.test(compact)) return 'pencil case';
    if (/^hairband/.test(compact)) return 'hair band';
    if (/^headband/.test(compact)) return 'head band';
    if (/^colou?rin$/.test(compact)) return 'colouring';
    if (compact === 'ssteel') return 'stainless steel';
    return compact.replace(/s$/, '');
  });
}

export const SEARCH_MEASUREMENT_UNIT = 'mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?|ml|millilit(?:er|re)s?|cl|centilit(?:er|re)s?|kg|kilograms?|g|grams?|ltr?s?|lit(?:er|re)s?|l|m|met(?:er|re)s?';
export const SEARCH_LENGTH_UNIT = 'mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?|m|met(?:er|re)s?';
const measurementText = new RegExp(`^\\d+(?:[.,]\\d+)?\\s*(?:${SEARCH_MEASUREMENT_UNIT})$`, 'i');
const dimensionText = new RegExp(`^\\d+(?:[.,]\\d+)?(?:\\s*(?:${SEARCH_LENGTH_UNIT}))?(?:\\s*[x×*]\\s*\\d+(?:[.,]\\d+)?(?:\\s*(?:${SEARCH_LENGTH_UNIT}))?){1,2}$`, 'i');
const hasLengthUnit = new RegExp(`(?:${SEARCH_LENGTH_UNIT})\\b`, 'i');
export const isMeasurementText = value => {
  const text = String(value || '').trim();
  // Long unspaced numeric runs with colour suffixes are operational codes
  // (8611100005G), not billions of grams. A space keeps an explicit unit query.
  if (/^\d{7,}[a-z]+$/i.test(text)) return false;
  return measurementText.test(text) || (dimensionText.test(text) && hasLengthUnit.test(text));
};

// Candidate retrieval is deliberately a superset. Old eligible snapshots may
// contain "ear ring", "e ring", "earring", or "s steel" before normalisation.
// These bounded anchors cover each spelling without rebuilding source rows;
// the shared final matcher still enforces every actual product constraint.
const LEGACY_ANCHORS = new Map([
  ['flip', '% f%'], ['keyring', '%key%'], ['notebook', '% note%'], ['tablecloth', '% table%'],
  ['earring', '%ring%'], ['necklace', '% neck%'], ['giftbag', '% gift%'],
  ['pencilcase', '% pencil%'], ['makeup', '% make%'], ['earphone', '% ear%'],
  ['headphone', '% head%'], ['bluetooth', '% blue%'], ['ziplock', '% zip%'],
  ['hairband', '% hair%'], ['headband', '% head%'], ['shirt', '%shirt%'],
  ['colouring', '% colo%'], ['stainless', '%steel%'], ['steel', '%steel%'],
  ['christmas', '%christma%'],
  ['gift', '%gift%'], ['bag', '%bag%'], ['pencil', '%pencil%'], ['case', '%case%'],
  ['hair', '%hair%'], ['band', '%band%'],
]);
export function searchCandidatePattern(term, index, terms) {
  // Older indexes can contain either "100pcs" or "100 pieces".
  const count = terms?.[index - 1];
  if (term === 'pcs' && /^\d+$/.test(count)) return '% ' + count + '%p%';
  return LEGACY_ANCHORS.get(term) || '% ' + term + '%';
}

// Count-like model codes still rank first. Only use an exact title count as fallback.
export function matchesCompactPieceCount(query, product) {
  const count = /^([1-9]\d{0,5})(?:pcs|pieces?)$/i.exec(String(query).trim())?.[1];
  if (!count) return false;
  return [product?.name, product?.title].some(title =>
    Array.from(String(title || '').matchAll(/(?<![\w.,])(\d+)\s*(?:pcs|pieces?)\b/gi))
      .some(match => match[1] === count));
}

// Literal title equality must retain punctuation, sizes, colours and pack counts.
export function literalSearchTitle(value) {
  return String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}
