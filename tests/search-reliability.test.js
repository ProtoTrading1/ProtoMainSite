import test from 'node:test';
import assert from 'node:assert/strict';
import { fuzzyFilter } from '../src/lib/fuzzySearch.js';
import { matchesInstoreSearch } from '../lib/instore-discovery.mjs';
import { instorePage } from '../lib/instore-page.mjs';
import { searchTypoMatch } from '../lib/search-language.mjs';
import { readFile } from 'node:fs/promises';
import { prepareInstoreSearch, searchTermSets } from '../lib/instore-discovery.mjs';
import { parseSearchQuery } from '../lib/search-language.mjs';
import { isIdentifierQuery, letterSkuKey, numericSkuPrefix, literalSkuCandidate, numericSkuPattern, numericSkuMatchRank } from '../src/lib/identifierNormalize.js';
import { searchCandidatePattern, literalSearchTitle } from '../lib/search-normalization.mjs';

const products = [
  { sku: '26-051101', name: 'TREELINE OFFICE PUNCH 30 PAGE', title: 'TREELINE OFFICE PUNCH 30 PAGE' },
  { sku: '8626100168', name: 'MAGIC MAGNETIC', title: 'MAGIC MAGNETIC' },
  { sku: '6009635831489', name: 'UNIFILE FILP FILE 10 PAGE', title: 'UNIFILE FILP FILE 10 PAGE' },
  { sku: '6009635831366', name: 'UNIFILE FILP FILE 30 PAGE', title: 'UNIFILE FILP FILE 30 PAGE' },
  { sku: '026W', name: 'WOOL ARCTIC CHUNKY 100G', title: 'WOOL ARCTIC CHUNKY 100G' },
];

test('a missing vowel can find an actual product word on both surfaces', () => {
  assert.equal(searchTypoMatch('pnch', 'punch'), true);
  assert.equal(searchTypoMatch('punch', 'pnch'), true);
  assert.equal(fuzzyFilter(products, 'pnch')[0]?.sku, '26-051101');
  assert.equal(matchesInstoreSearch(products[0], 'pnch'), true);
});

test('short words, unrelated words and identifiers do not become fuzzy codes', () => {
  assert.equal(searchTypoMatch('pnt', 'paint'), false);
  assert.equal(searchTypoMatch('8610', '86100'), false);
  assert.equal(searchTypoMatch('leather', 'feather'), false);
  assert.equal(fuzzyFilter(products, '026W')[0]?.sku, '026W');
  assert.equal(fuzzyFilter(products, '026X').length, 0);
  assert.equal(matchesInstoreSearch(products[4], '026X'), false);
});

test('exact codes, leading zeroes and page constraints remain distinct', () => {
  assert.equal(fuzzyFilter(products, '8626100168')[0]?.sku, '8626100168');
  assert.equal(matchesInstoreSearch(products[1], '8626100169'), false);
  assert.equal(matchesInstoreSearch(products[2], '30 page flip file'), false);
  assert.equal(matchesInstoreSearch(products[3], '30 page flip file'), true);
  assert.equal(instorePage(products, {query: 'pnch'}).total, 1);
});

test('recent In-store exact-code controls resolve to their own listings', () => {
  const instore = [
    { sku: '8610402049', title: 'METAL CHARM +-10PCS BOWS' },
    { sku: '8626100168', title: 'MAGIC MAGNETIC' },
    { sku: '8626100169', title: 'OTHER MAGNETIC' },
  ];
  assert.deepEqual(instorePage(instore, { query: '8610402049' }).products.map(p => p.sku), ['8610402049']);
  assert.deepEqual(instorePage(instore, { query: '8626100168' }).products.map(p => p.sku), ['8626100168']);
  assert.equal(instorePage(instore, { query: '8626100167' }).total, 0);
});

test('In-store candidate retrieval retries when literal candidates fail the final matcher', async () => {
  const source = await readFile(new URL('../api/_instore-catalogue.js', import.meta.url), 'utf8');
  const start = source.indexOf('export async function readCatalogueSearchCandidates');
  const end = source.indexOf('export async function readCatalogueProducts', start);
  assert.ok(start >= 0 && end > start);
  const rows = [
    { sku: 'A1', search_tokens: ' pnch ', payload: { sku: 'A1', title: 'OTHER ITEM' } },
    { sku: 'B1', search_tokens: ' office punch ', payload: { sku: 'B1', title: 'OFFICE PUNCH' } },
  ];
  let reads = 0;
  const client = {
    from() {
      const filters = [];
      return {
        select() { return this; },
        eq() { return this; },
        like(_column, pattern) { filters.push(pattern); return this; },
        run() {
          reads++;
          return rows.filter(row => filters.every(pattern =>
            row.search_tokens.includes(pattern.replaceAll('%', ''))));
        },
      };
    },
  };
  const catalogueSearchPatternSets = query => searchTermSets(query)
    .map(terms => terms.map(searchCandidatePattern));
  const readCompleteRows = async makeRequest => makeRequest().run();
  const dependencies = {
    letterSkuKey, isIdentifierQuery, numericSkuPrefix, literalSkuCandidate, literalSearchTitle, prepareInstoreSearch,
    searchTermSets, parseSearchQuery, catalogueSearchPatternSets, readCompleteRows,
    needsStoneSearchCandidates: () => false, REVIEWED_OPTION_SKUS: [],
  };
  // Exercise the actual API candidate function against a read-only query stub.
  const readCandidates = new Function(...Object.keys(dependencies),
    source.slice(start, end).replace('export async function', 'return async function'))(...Object.values(dependencies));
  const result = await readCandidates(client, { query: 'pnch' });
  assert.ok(reads > 1);
  assert.equal(prepareInstoreSearch('pnch', result).matches(result.find(p => p.sku === 'B1')), true);
  assert.ok(result.some(p => p.sku === 'B1'));
});

test('legacy literal codes and copied titles remain findable', () => {
  const rows = [
    { sku: '001M', title: 'PLASTIC POLY ROLLS | 3M×450mm' },
    { sku: '0022-BLK-25,5', title: 'DISPLAY STAND CHAIN | BLACK' },
    { sku: 'SC 1053', title: 'SUEDE CORD' },
    { sku: '04-7', title: 'XMAS T-LIGHT CANDLE' },
    { sku: '99', title: 'HEADPHONES | AVAILABLE IN ASSORTED COLOURS. EACH ITEM IS SOLD SEPARATELY | THE COLOUR YOU RECEIVE MAY VARY.' },
  ];
  for (const row of rows) {
    assert.equal(fuzzyFilter(rows, row.sku)[0]?.sku, row.sku);
    assert.equal(instorePage(rows, { query: row.sku }).products[0]?.sku, row.sku);
    assert.ok(fuzzyFilter(rows, row.title).includes(row));
    assert.ok(instorePage(rows, { query: row.title }).products.includes(row));
  }
});

test('numeric candidate pattern agrees with normalized SKU prefixes and exact barcodes', () => {
  for (const sku of ['8610402049', '04-7-1', '048 (401)', '8-34', '001M']) {
    for (const prefix of ['0471', '0484', '834', '861', '001']) {
      if (numericSkuMatchRank({sku}, prefix)) assert.ok(new RegExp(numericSkuPattern(prefix)).test(sku));
    }
  }
  assert.ok(new RegExp(numericSkuPattern('834', true)).test('8-34'));
  assert.equal(new RegExp(numericSkuPattern('834', true)).test('8341'), false);
  assert.equal(numericSkuPattern('8%'), '');
});

test('numeric searches retain exact codes and all longer matching SKUs', () => {
  const rows = [
    { sku: '12345', title: 'EXACT' },
    { sku: '123456', title: 'LONGER' },
    { sku: '12-3450', title: 'SEPARATED' },
    { sku: '12346', title: 'OTHER' },
  ];
  assert.deepEqual(fuzzyFilter(rows, '12345', { progressive: true }).map(p => p.sku),
    ['12345', '123456', '12-3450']);
  assert.deepEqual(new Set(instorePage(rows, { query: '12345' }).products.map(p => p.sku)),
    new Set(['12345', '123456', '12-3450']));
});

test('search revalidates a stale empty catalogue without losing a working result on failure', async () => {
  const source = await readFile(new URL('../src/lib/products.js', import.meta.url), 'utf8');
  const start = source.indexOf('export async function withFreshSearchMatches');
  const end = source.indexOf('async function fetchBrowseProducts', start);
  assert.ok(start >= 0 && end > start);
  let refreshes = 0;
  const dependencies = {
    literalSkuCandidate, numericSkuPrefix, isIdentifierQuery, fuzzyFilter,
    withFreshNumericMatches: async (_query, load) => load(),
    refreshProductCache: async () => { refreshes++; return [{ sku: 'NEW', title: 'NEW ITEM' }]; },
    fetchLiteralSkuProducts: async () => [],
    productSkuKey: p => p.sku,
  };
  const search = new Function(...Object.keys(dependencies),
    source.slice(start, end).replace('export async function', 'return async function'))(...Object.values(dependencies));
  const found = [{ sku: 'OLD', title: 'OLD ITEM' }];
  assert.equal(await search('OLD ITEM', async () => found), found);
  assert.equal(refreshes, 0);
  assert.equal((await search('NEW ITEM', async () => found))[0].sku, 'NEW');
  assert.equal(refreshes, 1);
  dependencies.refreshProductCache = async () => { throw Error('offline'); };
  const offlineSearch = new Function(...Object.keys(dependencies),
    source.slice(start, end).replace('export async function', 'return async function'))(...Object.values(dependencies));
  assert.equal(await offlineSearch('NEW ITEM', async () => found), found);
});

test('the In-store preview offers the same full-results action below the grid', async () => {
  const source = await readFile(new URL('../src/components/MainContent.jsx', import.meta.url), 'utf8');
  assert.equal((source.match(/onClick=\{onViewAllInstore\}/g) || []).length, 2);
  assert.match(source, /instoreSearchTotal > instoreSearch\.products\.length && <button/);
  assert.match(source, /!instoreSearch\.loading && !instoreSearch\.error && instoreSearchTotal > instoreSearch\.products\.length/);
});
