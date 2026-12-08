import test from 'node:test';
import assert from 'node:assert/strict';
import { attachSchoolCollectionPolicy, parseSchoolCollectionPolicy, schoolCollectionPolicyForRow } from '../api/_school-collection-policy.js';
const config = JSON.stringify({ version: 1, active: true, excludedSkus: ['TEST-HELD'], excludedSourceCodes: ['TEST-HELD-POOL'], rules: { 'TEST-OVERRIDE': { sourceCode: 'TEST-SOURCE', category: 'accessories' } } });

test('optional exact book allowlist supplies only eligibility and preserves other product types', () => {
  const raw = JSON.stringify({ ...JSON.parse(config), bookRules: { ' TEST-BOOK ': ' TEST-POOL ' } });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-BOOK', barcode: 'TEST-POOL' }, raw), { ready: true, booksEligible: true });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-BOOK', barcode: 'OTHER' }, raw), { ready: true, booksEligible: false });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-OTHER', barcode: 'TEST-POOL' }, raw), { ready: true, booksEligible: false });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-OVERRIDE', barcode: 'TEST-SOURCE' }, raw), { ready: true, category: 'accessories', booksEligible: false });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-BOOK', barcode: 'TEST-POOL' }, config), { ready: true });
  const empty = JSON.stringify({ ...JSON.parse(config), bookRules: {} });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-BOOK', barcode: 'TEST-POOL' }, empty), { ready: true, booksEligible: false });
  for (const bookRules of [null, [], { 'TEST-BOOK': '' }, { 'TEST-BOOK': 1 }, { 'TEST-BOOK': 'POOL', ' TEST-BOOK ': 'OTHER' }]) {
    assert.equal(parseSchoolCollectionPolicy(JSON.stringify({ ...JSON.parse(config), bookRules })), null);
  }
});

test('missing, malformed or inactive collection policy fails closed without affecting ordinary row data', () => {
  for (const raw of [undefined, '', '{', '{}', JSON.stringify({ version: 1, active: false })]) {
    assert.equal(parseSchoolCollectionPolicy(raw), null);
    assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-ITEM', barcode: 'TEST-SOURCE' }, raw), { ready: false, excluded: true });
  }
});

test('private rules return only row eligibility and validate exact source identity', () => {
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-OVERRIDE', barcode: 'TEST-SOURCE' }, config), { ready: true, category: 'accessories' });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-OVERRIDE', barcode: 'TEST-OTHER' }, config), { ready: true, excluded: true });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-HELD', barcode: 'TEST-SOURCE' }, config), { ready: true, excluded: true });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-ALIAS', barcode: 'TEST-HELD-POOL' }, config), { ready: true, excluded: true });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-GENERIC', barcode: 'TEST-GENERIC-POOL' }, config), { ready: true });
});

test('invalid categories and malformed private rules cannot silently enable the collection', () => {
  for (const rules of [[], { 'TEST-OVERRIDE': { category: 'unknown', sourceCode: 'TEST-SOURCE' } }, { 'TEST-OVERRIDE': { category: 'books' } }]) {
    assert.equal(parseSchoolCollectionPolicy(JSON.stringify({ version: 1, active: true, excludedSkus: [], excludedSourceCodes: [], rules })), null);
  }
});

test('private identifiers normalize consistently and ambiguous normalized rules fail closed', () => {
  const padded = JSON.stringify({ version: 1, active: true, excludedSkus: [' TEST-HELD '], excludedSourceCodes: [' TEST-POOL '], rules: { ' TEST-CUSTOM ': { sourceCode: ' TEST-SOURCE ', category: 'books' } } });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-HELD' }, padded), { ready: true, excluded: true });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-ALIAS', barcode: 'TEST-POOL' }, padded), { ready: true, excluded: true });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-CUSTOM', barcode: 'TEST-SOURCE' }, padded), { ready: true, category: 'books' });
  assert.equal(parseSchoolCollectionPolicy(JSON.stringify({ version: 1, active: true, excludedSkus: [], excludedSourceCodes: [], rules: { 'TEST-A': { sourceCode: 'TEST-SOURCE', category: 'books' }, ' TEST-A ': { sourceCode: 'TEST-OTHER', category: 'glue' } } })), null);
});

test('eligibility is applied after metadata caching and never mutates product/stock identity', () => {
  const row = { sku: 'TEST-OVERRIDE', barcode: 'TEST-SOURCE', name: 'Synthetic item', stockQty: 12, price: 3, unitsOfIssue: 'EACH' };
  const first = attachSchoolCollectionPolicy([row], config)[0];
  const second = attachSchoolCollectionPolicy([first], '')[0];
  assert.deepEqual(first.schoolCollection, { ready: true, category: 'accessories' });
  assert.deepEqual(second.schoolCollection, { ready: false, excluded: true });
  assert.equal(row.schoolCollection, undefined);
  for (const key of ['sku', 'barcode', 'name', 'stockQty', 'price', 'unitsOfIssue']) assert.equal(second[key], row[key]);
});

test('private Files placement is accepted with exact source matching and existing exclusions', () => {
  const raw = JSON.stringify({ ...JSON.parse(config), rules: { 'TEST-FILES': { sourceCode: 'TEST-FILING-SOURCE', category: 'files' } } });
  assert.ok(parseSchoolCollectionPolicy(raw));
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-FILES', barcode: 'TEST-FILING-SOURCE' }, raw), { ready: true, category: 'files' });
  assert.deepEqual(schoolCollectionPolicyForRow({ sku: 'TEST-FILES', barcode: 'WRONG' }, raw), { ready: true, excluded: true });
});
