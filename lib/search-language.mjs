import { instoreOptionSearchText } from './instore-option-search.mjs';
import { verifiedProductSearchTerms } from './verified-product-search-terms.mjs';
import { stoneSearchKeywords } from './stone-search.mjs';
import { normalizeSearchCompounds, isMeasurementText, SEARCH_MEASUREMENT_UNIT, SEARCH_LENGTH_UNIT } from './search-normalization.mjs';
import { isIdentifierQuery } from '../src/lib/identifierNormalize.js';
export { normalizeSearchCompounds } from './search-normalization.mjs';

// Customer language shared by the main catalogue and Instore Products.
// These are equivalence families, not recommendations: every variant remains
// subject to the catalogue's existing visibility, stock, price and image gates.
const SEARCH_FAMILIES = [
  ['soft toy', ['soft toys', 'softtoy', 'softtoys', 'soft toyz', 'soft animal', 'soft animals', 'softies', 'plush', 'plush toy', 'plush toys', 'plushie', 'plushies', 'plush animal', 'plush animals', 'animal plush', 'animal plushie', 'animal plushies', 'stuffie', 'stuffies', 'pluch', 'plsh', 'teddy', 'teddy bear', 'teddy bears', 'teddies', 'tedi', 'stuffed animal', 'stuffed animals', 'stuffed toy', 'stuffed toys', 'cuddly toy', 'cuddly toys', 'cudly toy', 'soft doll', 'soft dolls']],
  ['wallet', ['wallets', 'purse', 'purses']],
  ['handbag', ['hand bag', 'hand bags', 'handbags']],
  ['mobile phone', ['cell phone', 'cell phones', 'cellphone', 'cellphones', 'smartphone', 'smartphones']],
  ['stationery', ['stationary']],
  ['water book', ['waterbook', 'water books', 'waterbooks']],
  ['stopwatch', ['stop watch', 'stop watches', 'stop waches', 'stopwatches']],
  ['moonbag', ['moon bag', 'moon bags', 'moonbags', 'fanny pack', 'fanny packs']],
  ['air clay', ['air dry clay', 'air drying clay', 'air-dry clay']],
  ['jewellery', ['jewelry']],
  ['earring back', ['earring backs', 'butterfly back', 'butterfly backs']],
  ['gift bag', ['gift bags', 'paper bag', 'paper bags', 'carrier bag', 'carrier bags']],
  ['hair clip', ['hair clips', 'hairpin', 'hairpins', 'barrette', 'barrettes']],
  ['hair tie', ['hair ties', 'ponytail holder', 'ponytail holders']],
  ['scrunchie', ['scrunchies']],
  ['notebook', ['notebooks', 'notepad', 'notepads']],
  ['salad server', ['salad servers', 'salad spoon', 'salad spoons']],
  // Specific multi-word families must precede their one-word language roots.
  ['colour pencil', ['colour pencils', 'color pencil', 'color pencils', 'coloured pencil', 'coloured pencils', 'colored pencil', 'colored pencils', 'colouring pencil', 'colouring pencils', 'coloring pencil', 'coloring pencils']],
  ['colouring', ['coloring']],
  ['paint brush', ['paint brushes', 'paintbrush', 'paintbrushes', 'artist brush', 'artist brushes']],
  ['hair brush', ['hair brushes', 'hairbrush', 'hairbrushes']],
  ['bead glue', ['beading glue', 'craft glue', 'crafting glue', 'craft adhesive']],
  ['backpack', ['backpacks', 'back pack', 'back packs', 'school bag', 'school bags', 'school backpack', 'school backpacks', 'book bag', 'book bags']],
  ['serviette', ['serviettes', 'napkin', 'napkins']],
  ['air clay', ['air dry clay', 'air drying clay', 'air-dry clay', 'airclay']],
  ['makeup brush', ['makeup brushes', 'make up brush', 'make up brushes', 'cosmetic brush', 'cosmetic brushes']],
  ['sunscreen', ['sunblock', 'sun screen', 'sun block']],
  ['sticky note', ['sticky notes', 'self adhesive note', 'self adhesive notes', 'self-adhesive notes', 'stick on pad', 'stick on pads']],
  ['bead', ['beads', 'beading']],
  ['t shirt', ['t shirts', 'tshirt', 'tshirts', 'tee shirt', 'tee shirts']],
];
// True wording equivalents keep their colour/size constraints during expansion.
// Broader aliases such as teddy->soft toy and paper bag->gift bag retain the
// existing narrower-query guard instead of losing an object/material promise.
const QUALIFIED_EQUIVALENT_FAMILIES = new Set([
  'mobile phone', 'stationery', 'jewellery', 'earring back', 'hair clip', 'hair tie',
  'scrunchie', 'notebook', 'colour pencil', 'colouring', 'paint brush', 'hair brush',
  'bead glue', 'backpack', 'serviette', 'air clay', 'makeup brush', 'sunscreen',
  'sticky note', 'bead', 't shirt', 'salad server',
]);

// Directional expansions are deliberately below literal title matches. Glasses
// remains a suggestion: drinkware and sunglasses are different product intents.
const RELATED_TERMS = new Map([
  ['xmas', ['christmas']], ['chritms', ['christmas']], ['journal', ['notebook', 'diary']],
  ['koki', ['marker']], ['serviette', ['napkin']],
  ['squeezy', ['squishy']], ['squishy', ['squeezy']],
  ['wooden frame', ['photo frame wood']], ['wooden frames', ['photo frame wood']],
  ['wooden photo frame', ['photo frame wood']], ['wooden photo frames', ['photo frame wood']],
]);

export function searchRecoveryTerms(value) {
  const query = normalize(value);
  if (query === 'glasses') return ['sunglasses'];
  return RELATED_TERMS.get(query) || [];
}

// Bounded Damerau distance on language only. Preserve the existing short-word
// and first-letter relevance guards (blush/brush, leather/feather).
export function searchTypoMatch(left, right) {
  if (!/^[a-z]+$/.test(left) || !/^[a-z]+$/.test(right)) return false;
  if (left === right) return true;
  // Recover a single omitted vowel in a four-letter word such as "pnch".
  // Keep this narrow: the shorter word must contain only consonants.
  const [shortWord, longWord] = left.length < right.length ? [left, right] : [right, left];
  if (shortWord.length === 4 && longWord.length === 5 && /^[bcdfghjklmnpqrstvwxyz]{4}$/.test(shortWord)
    && [...longWord].some((letter, index) => /[aeiou]/.test(letter)
      && longWord.slice(0, index) + longWord.slice(index + 1) === shortWord)) return true;
  // A missing leading letter in a long word (cented/scented, luetooth/bluetooth)
  // is safe to recover without permitting leather/feather substitutions.
  const [shorter, longer] = left.length < right.length ? [left, right] : [right, left];
  if (shorter.length >= 6 && longer.length === shorter.length + 1 && longer.slice(1) === shorter) return true;
  if (left.length === right.length && left.length >= 4) {
    for (let i = 0; i < left.length - 1; i += 1) {
      if (left.slice(0, i) + left[i + 1] + left[i] + left.slice(i + 2) === right) return true;
    }
  }
  if (left.length < 5 || right.length < 5 || left[0] !== right[0]) return false;
  if (Math.min(left.length, right.length) === 5 && left.slice(0, 2) !== right.slice(0, 2)) return false;
  const allowed = left.length >= 7 && right.length >= 8 && left.slice(0, 3) === right.slice(0, 3) ? 2 : 1;
  if (Math.abs(left.length - right.length) > allowed) return false;
  const rows = [Array.from({ length: right.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= left.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= right.length; j += 1) {
      row[j] = Math.min(row[j - 1] + 1, rows[i - 1][j] + 1,
        rows[i - 1][j - 1] + Number(left[i - 1] !== right[j - 1]));
      if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
        row[j] = Math.min(row[j], rows[i - 2][j - 2] + 1);
      }
    }
    rows.push(row);
  }
  return rows[left.length][right.length] <= allowed;
}

export const SEARCH_QUERY_MAX_LENGTH = 400;

const COLOURS = new Map([
  ['black', 'black'], ['white', 'white'], ['red', 'red'], ['blue', 'blue'],
  ['green', 'green'], ['yellow', 'yellow'], ['pink', 'pink'], ['purple', 'purple'],
  ['orange', 'orange'], ['brown', 'brown'], ['grey', 'grey'], ['gray', 'grey'],
  ['silver', 'silver'], ['gold', 'gold'], ['beige', 'beige'], ['cream', 'cream'],
  ['navy', 'navy'], ['teal', 'teal'], ['turquoise', 'turquoise'],
  ['multicolour', 'multicolour'], ['multicolor', 'multicolour'], ['clear', 'clear'],
]);

const SIZES = new Map([
  ['xxs', 'xxs'], ['extra extra small', 'xxs'],
  ['xs', 'xs'], ['extra small', 'xs'],
  ['small', 'small'], ['medium', 'medium'], ['large', 'large'],
  ['xl', 'xl'], ['extra large', 'xl'],
  ['xxl', 'xxl'], ['2xl', 'xxl'], ['extra extra large', 'xxl'],
  ['xxxl', 'xxxl'], ['3xl', 'xxxl'],
  ['one size', 'one size'], ['one size fits all', 'one size'],
]);

function normalize(value) {
  return normalizeSearchCompounds(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Conservative English inflections; never rewrite numeric/model identifiers. */
export function singularizeSearchWord(word) {
  if (!/^[a-z]+$/.test(word) || word === 'christmas') return word;
  if (word.length > 4 && /(?:ches|shes|sses|xes|zes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function identifierLike(value) {
  const raw = String(value || '').trim();
  if (isMeasurementText(raw)) return false;
  if (/\s/.test(raw)) return false;
  const compact = raw.replace(/[_-]+/g, '');
  return /^(?=.*\d)[a-z0-9]+$/i.test(compact);
}

function identifierCandidate(value) {
  const raw = String(value || '').trim().replace(/^(?:sku|item\s*code|product\s*code|code|barcode)\s*[:#-]?\s*/i, '');
  if (/^\d[\d\s]+$/.test(raw)) return raw.replace(/\s+/g, '');
  return raw;
}

function removePhrase(value, phrase) {
  return replacePhrase(value, phrase, ' ');
}

function productRawText(product) {
  return [
    stoneSearchKeywords(product),
    verifiedProductSearchTerms(product),
    product?.name, product?.title, product?.description, product?.originalDescription,
    product?.colour, product?.color, product?.size, product?.style, product?.brand, instoreOptionSearchText(product),
    product?.category, product?.categoryLabel, ...(product?.categoryPath || []),
  ].filter(Boolean).join(' ');
}

function technicalAtoms(value) {
  const text = String(value || '').toLowerCase().replace(/\b(\d+)\s*pieces?\b/g, '$1pcs');
  const patterns = [
    /\b\d+\s*pcs\b/g,
    /\b[a-z]+\d+[.,]\d+[a-z]*\b/g,
    /\b\d+(?:[.,]\d+)?\s*(?:watts?|w|volts?|v|amps?|a|mah|hz|gb|tb)\b/g,
    /\b(?:usb|type|class|grade)\s*[-–]?\s*[a-z]\b/g,
    /\b\d+\s+(?:usb\s+)?ports?\b/g,
    /\b\d+\s*\/\s*\d+\b/g,
  ];
  return [...new Set(patterns.flatMap(pattern => [...text.matchAll(pattern)].map(([atom]) => atom
    .replace(/,/g, '.').replace(/watts?/g, 'w').replace(/volts?/g, 'v').replace(/amps?/g, 'a')
    .replace(/ports\b/g, 'port').replace(/[\s–-]+/g, ''))))];
}

function normalizedProductText(product) {
  return normalize(productRawText(product));
}

const MEASUREMENT_PATTERN = new RegExp(`\\b(\\d+(?:[.,]\\d+)?)\\s*(${SEARCH_MEASUREMENT_UNIT})\\b`, 'gi');
const DIMENSION_PATTERN = new RegExp(`\\b(\\d+(?:[.,]\\d+)?)(?:\\s*(${SEARCH_LENGTH_UNIT}))?\\s*[x×*]\\s*(\\d+(?:[.,]\\d+)?)(?:\\s*(${SEARCH_LENGTH_UNIT}))?(?:\\s*[x×*]\\s*(\\d+(?:[.,]\\d+)?)(?:\\s*(${SEARCH_LENGTH_UNIT}))?)?\\b`, 'gi');

function canonicalMeasurement(amount, unit) {
  const numeric = Number(String(amount).replace(',', '.'));
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  const normalizedUnit = String(unit || '').toLowerCase();
  if (/^(?:ml|millilit)/.test(normalizedUnit)) return `${Math.round(numeric * 1000) / 1000}ml`;
  if (/^(?:cl|centilit)/.test(normalizedUnit)) return `${Math.round(numeric * 10 * 1000) / 1000}ml`;
  if (/^(?:l|lt|ltr|liter|litre)/.test(normalizedUnit)) return `${Math.round(numeric * 1000 * 1000) / 1000}ml`;
  if (/^(?:kg|kilogram)/.test(normalizedUnit)) return `${Math.round(numeric * 1000 * 1000) / 1000}g`;
  if (/^(?:g|gram)/.test(normalizedUnit)) return `${Math.round(numeric * 1000) / 1000}g`;
  const centimetres = normalizedUnit === 'mm' || normalizedUnit.startsWith('millimet')
    ? numeric / 10
    : normalizedUnit === 'm' || normalizedUnit.startsWith('met')
      ? numeric * 100
      : numeric;
  const rounded = Math.round(centimetres * 1000) / 1000;
  return `${rounded}cm`;
}

function extractMeasurements(value) {
  const measurements = [];
  const dimensions = String(value || '').replace(DIMENSION_PATTERN, (match, first, firstUnit, second, secondUnit, third, thirdUnit) => {
    const inheritedUnit = thirdUnit || secondUnit || firstUnit;
    if (!inheritedUnit) return match; // Never guess a unit for a bare 20×30.
    for (const [amount, unit] of [[first, firstUnit], [second, secondUnit], [third, thirdUnit]]) {
      if (amount !== undefined) measurements.push(canonicalMeasurement(amount, unit || inheritedUnit));
    }
    return ' ';
  });
  const remaining = dimensions.replace(MEASUREMENT_PATTERN, (_match, amount, unit) => {
    const measurement = canonicalMeasurement(amount, unit);
    if (measurement) measurements.push(measurement);
    return ' ';
  });
  return { remaining, measurements: [...new Set(measurements)] };
}

function productPrice(product) {
  for (const value of [
    product?.priceInclVat, product?.price_incl_vat, product?.sellingPrice, product?.price,
    product?.unitPrice, product?.unit_price,
  ]) {
    if (value === undefined || value === null || value === '') continue;
    const number = Number(value);
    if (Number.isFinite(number) && number >= 0) return number;
  }
  return null;
}

function productHasStock(product) {
  for (const value of [
    product?.stockOnHand, product?.stockQty, product?.available_stock, product?.stock_qty,
  ]) {
    if (value === undefined || value === null || value === '') continue;
    const number = Number(value);
    return Number.isFinite(number) && number > 0;
  }
  if (product?.inStock === true) return true;
  return ['in_stock', 'low_stock'].includes(String(product?.availability?.state || '').toLowerCase());
}

/**
 * Split deterministic shopping constraints from the words used for lexical
 * retrieval. Exact identifiers bypass interpretation so a SKU containing a
 * colour name or size suffix can never be rewritten.
 */
export function parseSearchQuery(value) {
  const raw = String(value || '').trim();
  if (!raw) return { text: '', priceMax: null, inStock: false, colours: [], sizes: [], measurements: [] };
  const identifier = identifierCandidate(raw);
  if (isIdentifierQuery(raw) || identifierLike(identifier)) {
    return { text: normalize(identifier.replace(/[_/.-]+/g, '')), priceMax: null, inStock: false, colours: [], sizes: [], measurements: [] };
  }

  const measured = extractMeasurements(raw);
  // Read monetary intent before lexical normalization removes decimal points.
  // A technical rating such as "Max 28.5w" is product text, not a budget.
  let text = measured.remaining;
  const measurements = measured.measurements;

  let priceMax = null;
  text = text.replace(/\b(?:under|below|less than|up to|maximum|max)\s*(?:r|zar)?\s*(\d+(?:[.,]\d{1,2})?)(?![a-z0-9]|[.,]\d)(?!\s*(?:w|watts?|v|volts?|a|amps?|mah|hz|khz|mhz|ghz|gb|tb|ml|litres?|liters?|kg|grams?|%)(?:\b|$))/gi, (_match, amount) => {
    priceMax = Number(String(amount).replace(',', '.'));
    return ' ';
  });
  text = text.replace(/\b(?:r|zar)\s*(\d+(?:[.,]\d{1,2})?)\s*(?:and\s+)?(?:below|or\s+less|or\s+under)\b/gi, (_match, amount) => {
    priceMax = Number(String(amount).replace(',', '.'));
    return ' ';
  });
  const rawTechnicalQuery = text;
  text = normalize(text);
  if (priceMax !== null) text = text.replace(/\b(?:rand|incl(?:uding)?\s+vat|vat\s+inclusive)\b/g, ' ');

  let inStock = false;
  text = text.replace(/\b(?:in stock(?: only)?|available(?: now)?|currently available|ready stock|on hand)\b/g, () => {
    inStock = true;
    return ' ';
  });
  // "Cheap" is only safe to discard when the shopper supplied an actual
  // price ceiling. Without a number it remains honest lexical input until a
  // price-sort intent exists end to end.
  if (priceMax !== null) text = text.replace(/\bcheap(?:est)?\b/g, ' ');

  const colours = [];
  for (const [phrase, canonical] of [...COLOURS].sort((a, b) => b[0].length - a[0].length)) {
    const padded = ` ${text} `;
    if (!new RegExp(`(?:^|\\s)${escaped(phrase)}(?=\\s|$)`).test(padded)) continue;
    colours.push(canonical);
    text = removePhrase(text, phrase);
  }

  const sizes = [];
  for (const [phrase, canonical] of [...SIZES].sort((a, b) => b[0].length - a[0].length)) {
    const padded = ` ${text} `;
    if (!new RegExp(`(?:^|\\s)${escaped(phrase)}(?=\\s|$)`).test(padded)) continue;
    sizes.push(canonical);
    text = removePhrase(text, phrase);
  }

  // Buying-language modifiers describe the order, not the product. They must
  // not become mandatory catalogue tokens. Quantity enforcement remains in
  // the normal basket/checkout rules; search only broadens retrieval.
  text = text.replace(/\b(?:bulk|wholesale)\b/g, ' ')
    .replace(/\b(?:moq|minimum order(?: quantity)?)\s*\d+\b/g, ' ')
    .replace(/\b(?:box|pack|packet)\s+of\s+\d+\b/g, ' ')
    .replace(/\bdozen\b/g, ' ');
  if (colours.length > 1) text = text.replace(/\b(?:or|and)\b/g, ' ');
  const withoutConnectors = text.replace(/\b(?:for|the|of|and)\b/gi, ' ');
  if (normalize(withoutConnectors)) text = withoutConnectors;

  // A colour- or size-only query is still useful lexical retrieval. Keeping
  // the word also lets the stored candidate index narrow the catalogue before
  // the structured constraint is applied to the returned product records.
  if (!normalize(text) && priceMax === null && !inStock && !measurements.length && !colours.length && !sizes.length) {
    text = normalize(raw);
  }

  return {
    text: normalize(text),
    rawTechnicalQuery,
    priceMax: Number.isFinite(priceMax) ? priceMax : null,
    inStock,
    colours: [...new Set(colours)],
    sizes: [...new Set(sizes)],
    measurements: [...new Set(measurements)],
  };
}

export function productMatchesSearchIntent(product, intent) {
  if (!intent) return true;
  // Decimal versions, connector letters and electrical ratings must stay
  // adjacent. A stray "Pack 1" cannot turn QC3.0 into a QC3.1 match.
  const requiredTechnicalAtoms = technicalAtoms(intent.rawTechnicalQuery);
  // Plain wording has no structured product constraints. Avoid normalizing
  // every product's full text/measurements during both candidate passes.
  if (!requiredTechnicalAtoms.length && intent.priceMax === null && !intent.inStock
    && !intent.measurements?.length && !intent.colours?.length && !intent.sizes?.length) return true;
  if (requiredTechnicalAtoms.length) {
    const atoms = new Set([product?.name, product?.title, product?.description, product?.originalDescription,
      product?.size, product?.style].flatMap(value => technicalAtoms(value)));
    if (requiredTechnicalAtoms.some(atom => !atoms.has(atom))) return false;
  }
  if (intent.priceMax !== null) {
    const price = productPrice(product);
    // A price promise must fail closed when no trustworthy price is present.
    if (price === null || price > intent.priceMax) return false;
  }
  if (intent.inStock && !productHasStock(product)) return false;

  const text = normalizedProductText(product);
  const productMeasurements = new Set(extractMeasurements(productRawText(product)).measurements);
  if (intent.measurements?.some((measurement) => !productMeasurements.has(measurement))) return false;
  if (intent.colours?.length && !intent.colours.some((colour) => {
    if (colour === 'grey') return /\bgr(?:e|a)y\b/.test(text);
    if (colour === 'multicolour') return /\bmulti\s*colou?r\b/.test(text);
    return new RegExp(`(?:^|\\s)${escaped(colour)}(?=\\s|$)`).test(` ${text} `);
  })) return false;
  if (intent.sizes?.length && !intent.sizes.some((size) => {
    const aliases = [...SIZES].filter(([, canonical]) => canonical === size).map(([phrase]) => phrase);
    return aliases.some((phrase) => new RegExp(`(?:^|\\s)${escaped(phrase)}(?=\\s|$)`).test(` ${text} `));
  })) return false;
  return true;
}

export function searchQueryHasStructuredIntent(value) {
  const intent = typeof value === 'string' ? parseSearchQuery(value) : value;
  return Boolean(intent && (
    intent.priceMax !== null || intent.inStock || technicalAtoms(intent.rawTechnicalQuery).length || intent.colours?.length
    || intent.sizes?.length || intent.measurements?.length
  ));
}

function escaped(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replacePhrase(value, from, to) {
  return value.replace(new RegExp(`(?:^|\\s)${escaped(from)}(?=\\s|$)`, 'g'), (match) => {
    const leadingSpace = match.startsWith(' ') ? ' ' : '';
    return `${leadingSpace}${to}`;
  }).replace(/\s+/g, ' ').trim();
}

function oneEditWord(left, right) {
  if (left === right) return true;
  // Only used inside known multi-word families. Permit an adjacent swap in
  // a four/five-letter word (sotf toys), without enabling short substitutions
  // such as blush -> brush or rewriting numeric/alphanumeric identifiers.
  if (left.length === right.length && left.length >= 4
    && /^[a-z]+$/.test(left) && /^[a-z]+$/.test(right)) {
    const first = [...left].findIndex((letter, index) => letter !== right[index]);
    if (first >= 0 && first + 1 < left.length
      && left[first] === right[first + 1] && left[first + 1] === right[first]
      && left.slice(first + 2) === right.slice(first + 2)) return true;
  }
  if (left.length < 6 || right.length < 6 || Math.abs(left.length - right.length) > 1) return false;
  if (!/^[a-z]+$/.test(left) || !/^[a-z]+$/.test(right)) return false;
  if (left.length === right.length) {
    const differences = [];
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] !== right[index]) differences.push(index);
      if (differences.length > 2) return false;
    }
    if (differences.length === 1) return true;
    return differences.length === 2
      && differences[1] === differences[0] + 1
      && left[differences[0]] === right[differences[1]]
      && left[differences[1]] === right[differences[0]];
  }
  const [shorter, longer] = left.length < right.length ? [left, right] : [right, left];
  let shortIndex = 0;
  let longIndex = 0;
  let skipped = false;
  while (shortIndex < shorter.length && longIndex < longer.length) {
    if (shorter[shortIndex] === longer[longIndex]) {
      shortIndex += 1;
      longIndex += 1;
    } else if (!skipped) {
      skipped = true;
      longIndex += 1;
    } else return false;
  }
  return true;
}

function familyPhraseMatch(query, phrases) {
  const exact = phrases.find((phrase) => new RegExp(`(?:^|\\s)${escaped(phrase)}(?:\\s|$)`).test(` ${query} `));
  if (exact) return exact;

  const queryWords = query.split(/\s+/).filter(Boolean);
  for (const phrase of phrases) {
    const phraseWords = phrase.split(/\s+/).filter(Boolean);
    if (phraseWords.length < 2 || phraseWords.length > queryWords.length) continue;
    for (let start = 0; start <= queryWords.length - phraseWords.length; start += 1) {
      const candidate = queryWords.slice(start, start + phraseWords.length);
      if (candidate.every((word, index) => oneEditWord(word, phraseWords[index]))) {
        return candidate.join(' ');
      }
    }
  }
  return null;
}

export function searchQueryVariants(value, limit = 12) {
  const intent = parseSearchQuery(value);
  const query = intent.text;
  if (!query) return [];
  const variants = [query];
  // Directional expansion keeps the customer's size, colour and other qualifiers.
  // Require the literal material. Allow a typo in the object without
  // interpreting a different material (e.g. woolen) as wooden.
  if (/\bwooden\b/.test(query)) {
    const frame = familyPhraseMatch(query, ['wooden photo frames', 'wooden photo frame', 'wooden frames', 'wooden frame']);
    if (frame?.startsWith('wooden ')) variants.push(replacePhrase(query, frame, 'photo frame wood'));
  }
  for (const [canonical, aliases] of SEARCH_FAMILIES) {
    const canonicalPhrase = normalize(canonical);
    const family = [canonicalPhrase, ...aliases.map(normalize)];
    const matchingOrder = [...family].sort((a, b) => b.length - a.length);
    const matched = familyPhraseMatch(query, matchingOrder);
    if (!matched) continue;
    // Keep the exact `pen` qualifier after an alias instead of expanding the
    // alias into every family phrase. Otherwise `plush pen` produces
    // `soft toy pen` and a prefix matcher can mistake `pen` for `penguin`.
    const unmatchedWords = normalize(removePhrase(query, matched)).split(/\s+/).filter(Boolean);
    if (matched !== canonicalPhrase && unmatchedWords.includes('pen')) break;
    // Once a shopper adds a concrete colour, size or measurement, a specific
    // family word such as "teddy" is an object request, not permission to
    // return every blue soft toy. Canonical category wording remains broad.
    const hasConcreteConstraint = intent.colours.length || intent.sizes.length || intent.measurements.length;
    if (hasConcreteConstraint && !QUALIFIED_EQUIVALENT_FAMILIES.has(canonical)
      && matched !== canonicalPhrase && matched !== `${canonicalPhrase}s`) break;
    // Always put the canonical phrase first. The variant cap must never drop
    // the actual catalogue wording merely because several aliases are longer.
    for (const phrase of family) variants.push(replacePhrase(query, matched, phrase));
    // One customer phrase should expand within its own product family. Avoid
    // a combinatorial cross-product if a query happens to mention two ranges.
    break;
  }
  for (const [term, replacements] of RELATED_TERMS) {
    if (query === term || singularizeSearchWord(query) === term) variants.push(...replacements);
  }
  return [...new Set(variants)].slice(0, Math.max(1, limit));
}

export function searchQueryUsesFamily(value, canonical) {
  const query = parseSearchQuery(value).text;
  const family = SEARCH_FAMILIES.find(([name]) => name === canonical);
  if (!family) return false;
  return Boolean(familyPhraseMatch(query, [family[0], ...family[1]].map(normalize)));
}

export function firstRelatedSearchTerm(value) {
  const variants = searchQueryVariants(value);
  return variants.find((variant) => variant !== normalize(value)) || null;
}

