import test from 'node:test';
import assert from 'node:assert/strict';
import { fuzzyFilter } from '../src/lib/fuzzySearch.js';
import { matchesInstoreSearch } from '../lib/instore-discovery.mjs';
import { reviewedSearchKeywords } from '../lib/reviewed-search-keywords.mjs';
import { collapseSearchMisses, classifySearchMiss } from '../lib/search-miss-triage.mjs';
import { searchMissProducts as products } from './fixtures/search-miss-products.mjs';

test('wooden/wood frame language works without changing identity, size or material', () => {
  const frame = products.instore[0];
  for (const query of ['wooden photo frame', 'wooden photo frames', 'wooden frames', 'wood photo frame', '8620200108']) {
    assert.ok(matchesInstoreSearch(frame, query), query);
    assert.deepEqual(fuzzyFilter([frame], query), [frame], query);
  }
  for (const query of ['metal photo frame', 'wooden photo frame A3', '8620200109']) {
    assert.equal(matchesInstoreSearch(frame, query), false, query);
    assert.deepEqual(fuzzyFilter([frame], query), [], query);
  }
});

test('photo-reviewed clear/plastic sleeves are exact products, not guessed material or pack aliases', () => {
  for (const query of ['plastic sleeves', 'clear sleeves', 'clear plastic sleeves']) {
    assert.deepEqual(fuzzyFilter(products.main, query).map(p => p.sku), ['MQ005-10', 'MQ005-100']);
    assert.deepEqual(products.main.filter(p => matchesInstoreSearch(p, query)).map(p => p.sku), ['MQ005-10', 'MQ005-100']);
  }
  for (const sku of ['MQ005-10', 'MQ005-100']) assert.deepEqual(fuzzyFilter(products.main, sku).map(p => p.sku), [sku]);
  assert.deepEqual(fuzzyFilter(products.main, 'clear sleeves 10 pages').map(p => p.sku), ['MQ005-10']);
  assert.deepEqual(fuzzyFilter(products.main, 'clear sleeves 100 pages').map(p => p.sku), ['MQ005-100']);
  assert.deepEqual(fuzzyFilter(products.main, 'red sleeves'), []);
  assert.equal(reviewedSearchKeywords({ ...products.main[0], sku: 'OTHER', id: 'OTHER' }), '');
  assert.equal(reviewedSearchKeywords({ sku: 'MQ005-10', name: 'RED COTTON SLEEVES 10 PAGES' }), '');
  assert.equal(reviewedSearchKeywords({ sku: 'MQ005-10', name: 'MOTARRO LOOSES SLEAVES 100 PAGES' }), '');
});

test('Zulu necklace is already discoverable and retains exact SKU, barcode and colour constraints', () => {
  for (const query of ['Zulu necklace', 'ZBC1', 'NEC-ZBC1-MC']) {
    assert.deepEqual(fuzzyFilter(products.main, query).map(p => p.sku), ['NEC-ZBC1-MC']);
  }
  assert.deepEqual(fuzzyFilter(products.main, 'Zulu necklace black'), []);
  assert.deepEqual(fuzzyFilter(products.main, 'ZBC2'), []);
});

test('miss classification requires a controlled replay, not analytics counts or inferred synonyms', () => {
  assert.equal(classifySearchMiss({}), 'unverified_replay');
  const base = { replayComplete: true, queryVisible: false };
  const checks = [
    [{ lookupFailed: true }, 'request_or_retry_failure'],
    [{ queryVisible: true }, 'not_reproduced'],
    [{ exactVisible: false, unfilteredExactVisible: true }, 'collection_or_filter'],
    [{ sourceExists: false }, 'missing_source_product'],
    [{ sourceExists: true, eligible: false }, 'visibility_or_availability_hold'],
    [{ sourceExists: true, eligible: true, indexContainsExact: false }, 'stale_index_or_sync'],
    [{ sourceExists: true, eligible: true, indexMatchesSource: false }, 'stale_index_or_sync'],
    [{ exactVisible: true, sameCollectionAndFilters: true }, 'wording_or_normalization'],
    [{ exactVisible: true }, 'unverified_cause'],
  ];
  for (const [extra, expected] of checks) assert.equal(classifySearchMiss({ ...base, ...extra }), expected);
});

test('repeat misses collapse only within the same collection, filters and version after the cutoff', () => {
  const event = { search_term: 'Clear  Sleeves', created_at: '2026-12-08T08:00:00Z', results_found: 0, collection: 'main', filters: { category: '' }, application_version: 'candidate' };
  const rows = collapseSearchMisses([event, { ...event, search_term: 'clear sleeves', added_to_cart: true },
    { ...event, collection: 'instore' }, { ...event, filters: { category: 'Jewellery' } },
    { ...event, application_version: 'old' }, { ...event, created_at: '2026-12-07T08:00:00Z' },
    { ...event, results_found: 2 }], { since: '2026-12-08T00:00:00Z' });
  assert.equal(rows.length, 4);
  assert.equal(rows[0].attempts, 2);
  assert.equal(rows[0].needsTrackingReview, true);
  assert.throws(() => collapseSearchMisses([event]), /cutoff/);
});
