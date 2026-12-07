import test from 'node:test';
import assert from 'node:assert/strict';
import { fuzzyFilter } from '../src/lib/fuzzySearch.js';
import { prepareInstoreSearch } from '../lib/instore-discovery.mjs';
import { parseSearchQuery, searchTypoMatch } from '../lib/search-language.mjs';
import { isIdentifierQuery } from '../src/lib/identifierNormalize.js';
import { matchSearchCategories } from '../src/lib/searchCategories.js';
import { categorySearchProducts } from './fixtures/catalogue-wide-search-products.mjs';

const findBoth = (rows, query) => [fuzzyFilter(rows, query), rows.filter(prepareInstoreSearch(query).matches)];
const item = (sku, name, extra = {}) => ({ sku, name, title: name, description: name, price: 50, stockQty: 20, ...extra });
const cases = [
  [item('8610100223N', 'METAL E/RING CLIP ON ±10PCS'), ['ear rings', 'clip on for earrings']],
  [item('21703', 'CHEESE SHAVER S/STEEL W/PLASTIC HANDLE'), ['stainless steel cheese shaver', 's/steel cheese shaver']],
  [item('02080091', 'BLUETOOTH EARPHONES'), ['blue tooth ear phones', 'bluetooth earphones']],
  [item('863004-BLU', 'Makeup Brush Set – Blue'), ['make up brushes blue', 'cosmetic brush blue']],
  [item('MX012', 'MOTARRO PENCIL CASE - GREY - 23×12.5cm'), ['pencilcase grey', 'pencil case 23cm x 12.5cm']],
  [item('ME035-1', 'Motarro Air Clay – Red, 60g'), ['air dry clay red 60g', 'airclay red 0.06kg']],
  [item('8201-BLU', 'SERVIETTES | BLUE | 2PLY | 16.5cm | 100PCS'), ['blue napkins', 'napkins 16.5cm blue']],
  [item('27282', 'JAR W/LID 1L GLASS'), ['jar 1000ml', 'jar 1 litre', 'jar 100cl']],
  [item('8616500402', 'GIFT BAG FEATHER PRINT W/GLIT'), ['giftbags feather', 'feather gift bag', 'bags feather']],
  [item('SS-0010', 'Sun Screen Setting Powder – With Applicator, Spf 40, 9g'), ['sunblock', 'sunscreen 9g']],
  [item('MU002-4', 'MOTARRO STICKY NOTES - 100 SHEETS'), ['self adhesive notes', 'sticky notes']],
  [item('SHIRT-TEST', 'COTTON T-SHIRT BLUE', { category: 'Textiles' }), ['tshirts blue', 'tee shirts blue']],
];

test('one shared interpretation finds equivalent words across product categories without editing products', () => {
  const rows = cases.map(([p]) => p);
  const before = structuredClone(rows);
  for (const [product, queries] of cases) {
    for (const query of queries) {
      for (const result of findBoth(rows, query)) assert.ok(result.includes(product), `${query}: ${product.sku}`);
    }
  }
  assert.deepEqual(rows, before, 'identity, price, stock, description and category stay unchanged');
});

test('all twenty current catalogue categories retain exact descriptive title discovery', () => {
  assert.equal(new Set(categorySearchProducts.map(p => p.category)).size, 20);
  for (const product of categorySearchProducts) {
    for (const result of findBoth([product], product.name)) assert.deepEqual(result, [product], `${product.category}: ${product.name}`);
  }
});

test('dimensions agree across separators, explicit units and equivalent units without guessing missing units', () => {
  const canvas = item('CANVAS-TEST', 'STRETCHED CANVAS 20×30cm');
  for (const result of findBoth([canvas], '20x30cm')) assert.deepEqual(result, [canvas]);
  for (const query of ['canvas 20cm x 30cm', 'canvas 20x30cm', 'canvas 20*30cm', 'canvas 200mm × 300mm', 'canvas 0.2m x 0.3m']) {
    for (const result of findBoth([canvas], query)) assert.deepEqual(result, [canvas], query);
  }
  for (const query of ['canvas 20mm x 30mm', 'canvas 20cm x 40cm']) {
    for (const result of findBoth([canvas], query)) assert.deepEqual(result, [], query);
  }
  assert.deepEqual(parseSearchQuery('canvas 20x30').measurements, [], 'unlabelled dimensions never acquire an assumed unit');
  const box = item('BOX-TEST', 'BOX 20×30×40cm');
  for (const result of findBoth([box], 'box 20cm x 30cm x 40cm')) assert.deepEqual(result, [box]);
});

test('capacity and weight constraints stay separate from length and protect labelled identifiers', () => {
  const rows = [item('JAR1', 'GLASS JAR 1L'), item('JAR2', 'GLASS JAR 500ML'), item('JAR3', 'GLASS JAR 1000MM')];
  for (const query of ['jar 1000ml', 'jar 1 litre', 'jar 100cl']) {
    for (const result of findBoth(rows, query)) assert.deepEqual(result.map(p => p.sku), ['JAR1']);
  }
  for (const result of findBoth(rows, '1000ml')) assert.deepEqual(result.map(p => p.sku), ['JAR1']);
  assert.equal(isIdentifierQuery('1 litre'), false);
  assert.equal(isIdentifierQuery('sku: 20CM'), true);
  const code = item('20CM', 'Some other object');
  for (const result of findBoth([code], 'sku: 20CM')) assert.deepEqual(result, [code]);
  for (const result of findBoth(rows, 'JAR10')) assert.deepEqual(result, [], 'no numeric prefix guessing');
  const colourCode = item('8611100005G', 'Verified exact-code item');
  for (const result of findBoth([colourCode], '8611100005g')) assert.deepEqual(result, [colourCode], 'colour suffix G remains part of its exact code');
  assert.equal(isIdentifierQuery('8611100005g'), true);
});

test('wording improvements preserve materials, colours and object types rather than merely inflating results', () => {
  const rows = [
    item('LABEL', 'SELF ADHESIVE LABELS', { categoryPath: ['Stationery', 'Sticky Notes'] }),
    item('BOOK', 'NOTEBOOK', { categoryPath: ['Stationery', 'Sticky Notes'] }),
    item('PAINT', 'PAINT BRUSH BLUE', { categoryPath: ['Makeup Brushes'] }),
    item('FORMAL', 'FORMAL SHIRT BLUE', { categoryPath: ['T Shirts'] }),
    item('POLYMER', 'POLYMER CLAY RED 60G'),
    item('FEATHER', 'FEATHER GIFT BAG'),
    item('BLUE', 'MAKEUP BRUSH BLUE'), item('ORANGE', 'MAKEUP BRUSH ORANGE'),
    item('HEADCASE', 'HEADPHONE CASE'),
  ];
  for (const query of ['sticky notes', 'tshirts', 'air dry clay', 'leather bag', 'phone case']) {
    for (const result of findBoth(rows, query)) assert.deepEqual(result, [], query);
  }
  for (const result of findBoth(rows, 'cosmetic brushes blue')) assert.deepEqual(result.map(p => p.sku), ['BLUE']);
});

test('long missing-leading-letter typos recover without changing similar words or codes', () => {
  assert.equal(searchTypoMatch('cented', 'scented'), true);
  assert.equal(searchTypoMatch('luetooth', 'bluetooth'), true);
  assert.equal(searchTypoMatch('leather', 'feather'), false);
  assert.equal(searchTypoMatch('watch', 'swatch'), false);
  assert.equal(searchTypoMatch('C102a', 'C102b'), false);
  for (const result of findBoth([item('CANDLE', 'SCENTED CANDLE')], 'cented candle')) assert.equal(result.length, 1);
  for (const result of findBoth([item('UNSCENTED', 'UNSCENTED CANDLE')], 'scented candle')) assert.deepEqual(result, []);
});

test('specific literal titles survive broad family exclusions while short ambiguous searches stay guarded', () => {
  const pen = item('PEN-TEST', 'PEN PLUSH LION', { category: 'Stationery' });
  for (const result of findBoth([pen], pen.name)) assert.deepEqual(result, [pen]);
  for (const result of findBoth([pen], 'plush pen')) assert.deepEqual(result, []);
});

test('category suggestions use the same compound forms but retain concrete qualifiers', () => {
  const categories = [{ id: 'earrings', label: 'Earrings', path: ['jewellery', 'earrings'] }, { id: 'gifts', label: 'Gift Bags', path: ['packaging', 'gifts'] }];
  assert.equal(matchSearchCategories(categories, 'ear rings')[0]?.id, 'earrings');
  assert.equal(matchSearchCategories(categories, 'giftbags')[0]?.id, 'gifts');
  assert.deepEqual(matchSearchCategories(categories, 'ear rings blue'), []);
});
