import { singularizeSearchWord } from '../../lib/search-language.mjs';

// Only an actual product relationship can admit a suggestion. Finish, brand,
// dimensions and popularity alone never establish that relationship.
const weak = new Set(('with and the for from per each set pack box piece pcs assorted colour design item product stock ' +
  'available size new mixed large small medium mini quality print pattern plain style standard pair type range ' +
  'red blue brown purple black white pink yellow green orange clear grey gray gold silver bronze copper rose ' +
  'pastel neon light dark bright natural multicolour plastic wooden wood metal stainless steel glass paper ' +
  'cotton leather acrylic ceramic rubber round square shape heart motarro marlin dala proto').split(' '));
const normalize = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[^a-z0-9]+/g,' ').trim();
const tokens = s => new Set(normalize(s).split(' ').filter(w => /^[a-z]{3,}$/.test(w))
  .map(singularizeSearchWord).filter(w => !weak.has(w)));
// Generic forms span unrelated uses (a gift bag and a leather bag, or
// a phone case and a pencil case). Require a common qualifier or taxonomy.
const forms = new Set(['bag','case','holder','roll','card','ring','sheet','strip','cover','tube','tray','stand']);
const qualifiers = new Set(['leather','paper','cotton','plastic','metal','steel','wood','wooden','glass','ceramic','acrylic','rubber']);
const categories = row => {
  const path = row.categoryPath?.length ? row.categoryPath :
    [row.categoryLabel || row.category || row.department, ...(Array.isArray(row.subcategoryLabels) ? row.subcategoryLabels : [])];
  const parts = Array.isArray(path) ? path.map(normalize).filter(Boolean) : [];
  const leaf = parts.length > 1 && !/^(general|miscellaneous|other|uncategorised|accessories|all products)$/.test(parts.at(-1))
    ? parts.join('/') : '';
  return { leaf, department: normalize(row.sourceDiscoveryGroup) || parts[0] || '' };
};
const cache = new WeakMap();
function features(row) {
  if (cache.has(row)) return cache.get(row);
  const title = normalize(row.name || row.title);
  const materials = new Set(title.split(' ').filter(w => qualifiers.has(w)));
  const value = { ...categories(row), title, words:tokens(title), materials, description:tokens(String(row.description || '').slice(0,300)) };
  cache.set(row,value);
  return value;
}
function overlap(words, other) {
  let count = 0;
  for (const word of words) if (other.has(word)) count++;
  return count;
}
function similarity(a,b) {
  const leaf = a.leaf && a.leaf === b.leaf;
  const shared = overlap(a.words,b.words);
  const department = a.department && a.department === b.department;
  const conflict = a.department && b.department && !department;
  if (shared === 1 && [...a.words].some(w => forms.has(w) && b.words.has(w))
    && !overlap(a.materials,b.materials) && (!leaf || a.materials.size || b.materials.size)) return 0;
  // A precise subcategory is useful even for products with distinct names.
  // A department by itself is too broad. Descriptions only reinforce evidence.
  if (!leaf && (!shared || (conflict && shared < 2))) return 0;
  const support = overlap(a.words,b.description) + overlap(b.words,a.description);
  return (leaf ? 5 : 0) + (department ? 1 : 0) + 3 * shared + Math.min(2,support);
}

export function relatedProducts(anchors, candidates, score, together, identify) {
  const seeds = anchors.slice(0,4).map(features);
  const ranked = [];
  for (const row of candidates) {
    const f = features(row);
    if (!f.title || seeds.some(s => s.title === f.title)) continue;
    const count = together?.get(identify(row)) || 0;
    let relevance = 0;
    for (const seed of seeds) relevance = Math.max(relevance, similarity(seed,f));
    if (!relevance && count < 2) continue;
    ranked.push({ row, title:f.title, rank:relevance + Math.min(count,3)*3 + Math.min(score(row),8)/2 });
  }
  return ranked.sort((a,b) => b.rank-a.rank || identify(a.row).localeCompare(identify(b.row)));
}
