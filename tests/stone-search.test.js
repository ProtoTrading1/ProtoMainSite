import test from 'node:test';
import assert from 'node:assert/strict';
import { fuzzyFilter } from '../src/lib/fuzzySearch.js';
import { matchesInstoreSearch } from '../lib/instore-discovery.mjs';
import { instorePage } from '../lib/instore-page.mjs';
import { buildExtendedRangeProducts } from '../api/extended-range.js';
import { stoneSearchKeywords } from '../lib/stone-search.mjs';
import { stoneProducts } from './fixtures/stone-search-products.mjs';

const searchBoth = (query, products = stoneProducts) => [
  fuzzyFilter(products, query).map(p => p.sku).sort(),
  products.filter(p => matchesInstoreSearch(p, query)).map(p => p.sku).sort(),
];

test('main and Instore find material-only and abbreviated stone descriptions without editing products', () => {
  const before = structuredClone(stoneProducts);
  for (const query of ['stone', 'stones', 'gemstones']) {
    for (const matches of searchBoth(query)) assert.deepEqual(matches, stoneProducts.map(p => p.sku).sort(), query);
  }
  const amethyst = ['8613000179', '8613001105'];
  for (const matches of searchBoth('amethyst stones')) assert.deepEqual(matches, amethyst);
  for (const query of ['semi precious stones', 'semi-precious stones', 'semiprecious stones', 's/precious stones']) {
    for (const matches of searchBoth(query)) assert.deepEqual(matches, ['8613000166', ...amethyst].sort(), query);
  }
  for (const matches of searchBoth('turquoise stones')) assert.deepEqual(matches, ['8613000166']);
  for (const matches of searchBoth('amethyst stones 10mm')) assert.deepEqual(matches, ['8613001105']);
  for (const matches of searchBoth('amethyst stones 6mm')) assert.deepEqual(matches, []);
  assert.deepEqual(stoneProducts, before, 'descriptions, images, identity, stock and price stay unchanged');
});

test('stone keywords do not turn unrelated products or absent codes into orderable results', () => {
  const unrelated = [
    { sku: 'PEN1', name: 'SYNTHETIC BRUSH 8mm' },
    { sku: '86130000190', name: 'WHITE NOTEBOOK' },
    { sku: '86130ABCDE', name: 'BLUE PAINT' },
    { sku: 'BOWL1', name: 'WHITE MARBLE EFFECT BOWL' },
  ];
  for (const product of unrelated) assert.equal(stoneSearchKeywords(product), '', product.sku);
  for (const matches of searchBoth('stones', [...stoneProducts, ...unrelated])) assert.deepEqual(matches, stoneProducts.map(p => p.sku).sort());
  for (const matches of searchBoth('8613000019')) assert.deepEqual(matches, [], 'reported missing source code is never substituted');
  for (const matches of searchBoth('8613100165')) assert.deepEqual(matches, ['8613100165']);
});

test('stone search keeps feed visibility, verified-photo and stock eligibility gates', () => {
  const rows = ['visible', 'zero', 'low', 'private', 'hidden', 'unverified'].map((state, i) => ({
    sku: `861300${String(9000 + i)}`, title: 'S/PRECIOUS AMETHYST 8mm', original_description: 'S/PRECIOUS AMETHYST 8mm',
    image_url: 'https://example.invalid/stone.jpg', image_review_status: state === 'unverified' ? 'pending' : 'verified',
    price: 50, available_stock: state === 'zero' ? 0 : state === 'low' ? 10 : 30,
    visibility_status: state === 'private' ? 'hidden' : 'search_only', is_active: true,
    listing_control_status: state === 'hidden' ? 'hidden' : undefined,
  }));
  const products = buildExtendedRangeProducts(rows, 'stones');
  assert.deepEqual(products.map(p => p.sku), [rows[0].sku, rows[2].sku]);
});

test('stone result totals and paging preserve every matching code exactly once', () => {
  const products = Array.from({ length: 65 }, (_, i) => ({ ...stoneProducts[0], sku: `861300${String(5000 + i)}` }));
  const pages = [1, 2, 3].map(page => instorePage(products, { query: 'stones', page }));
  assert.deepEqual(pages.map(p => p.total), [65, 65, 65]);
  assert.deepEqual(pages.map(p => p.products.length), [24, 24, 17]);
  assert.equal(new Set(pages.flatMap(p => p.products.map(product => product.sku))).size, 65);
});
