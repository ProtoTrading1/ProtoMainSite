import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCollection } from '../src/lib/collectionFilter.js';
import { filterSchoolCollection, schoolBookType, schoolCategoryForProduct, schoolStockConfirmed } from '../src/lib/schoolCollection.js';
const now = Date.now();
const item = (sku, name, extra = {}) => ({ sku, id: sku, name, schoolCollection: { ready: true }, categoryPath: ['Stationery', 'School & Office'], stockQty: 8, stockSource: 'positill_live', stockCheckedAt: new Date(now).toISOString(), stockUnitConfigured: true, ...extra });

test('book eligibility gates inferred and explicit books without changing other collections or stationery', () => {
  const held = item('TEST-BOOK', 'A4 college exercise book 72 pages', { isNew: true, schoolCollection: { ready: true, booksEligible: false } });
  const approved = { ...held, schoolCollection: { ready: true, booksEligible: true } };
  const glue = item('TEST-GLUE', 'Glue stick', { schoolCollection: { ready: true, booksEligible: false } });
  assert.equal(schoolCategoryForProduct(held), null);
  assert.equal(schoolCategoryForProduct({ ...held, schoolCollection: { ...held.schoolCollection, category: 'books' } }), null);
  assert.equal(schoolCategoryForProduct(approved), 'books');
  assert.equal(schoolCategoryForProduct(glue), 'glue');
  assert.deepEqual(filterSchoolCollection([held, approved, glue], { now }), [approved, glue]);
  assert.deepEqual(applyCollection([held], 'all'), [held]);
  assert.deepEqual(applyCollection([held], 'just-added'), [held]);
  assert.equal(schoolCategoryForProduct({ isVariantGroup: true, variants: [held] }), null);
});

test('school browse reuses records, respects private runtime eligibility and preserves Just Added', () => {
  const book = item('TEST-BOOK', 'A4 college unruled exercise book 72 pages', { isNew: true, unitsOfIssue: '20PC' });
  const held = item('TEST-HELD', 'A4 counter book', { schoolCollection: { ready: true, excluded: true } });
  const pool = [book, held, item('TEST-BELL', 'RING FOR BEER deskbell')];
  assert.deepEqual(applyCollection(pool, 'back-to-school'), [book]);
  assert.equal(applyCollection(pool, 'back-to-school')[0], book);
  assert.deepEqual(applyCollection(pool, 'just-added'), [book]);
  assert.equal(schoolCategoryForProduct(item('TEST-HOT', 'Silicone bars hot glue sticks')), null);
  assert.equal(schoolCategoryForProduct(item('TEST-UNREADY', 'Exercise book', { schoolCollection: { ready: false } })), null);
  assert.throws(() => applyCollection([item('TEST-UNREADY', 'Exercise book', { schoolCollection: { ready: false } })], 'back-to-school'), /unavailable/i);
});

test('school availability separates fresh stock from zero, stale, unknown, incoming and unconfigured units', () => {
  const live = item('TEST-LIVE', 'Glue stick');
  const rows = [live, item('TEST-ZERO', 'Glue stick', { stockQty: 0 }), item('TEST-UNKNOWN', 'Glue stick', { stockQty: null }), item('TEST-STALE', 'Glue stick', { stockCheckedAt: new Date(now - 31_000).toISOString() }), item('TEST-INCOMING', 'Glue stick', { stockQty: null, availability: { state: 'incoming_preorder', canOrder: true } }), item('TEST-UNIT', 'Glue stick', { stockUnitConfigured: false })];
  assert.deepEqual(filterSchoolCollection(rows, { now }), [live]);
  assert.deepEqual(filterSchoolCollection(rows, { now, availability: 'needs-checking' }), rows.slice(1));
  assert.equal(schoolStockConfirmed(item('TEST-FUTURE', 'Glue stick', { stockCheckedAt: new Date(now + 5000).toISOString() }), now), false);
});

test('book types and grouped products retain wholesale units and shared identity', () => {
  const book = item('TEST-BOOK', 'A4 college unruled exercise book 72 pages', { unitsOfIssue: '20PC' });
  const nature = item('TEST-NATURE', 'A4 nature study book 72 pages');
  const glue = item('TEST-GLUE', 'Glue stick');
  assert.deepEqual(filterSchoolCollection([book, nature, glue], { category: 'books', bookType: 'college', now }), [book]);
  const group = { isVariantGroup: true, variants: [glue, { ...glue, sku: 'TEST-ALIAS' }] };
  assert.deepEqual(filterSchoolCollection([group], { category: 'glue', now }), [group]);
  assert.equal(book.unitsOfIssue, '20PC');
});

test('school browse excludes unrelated office items and preserves an explicit user sort', () => {
  for (const name of ['BANKNOTE TESTER PEN', 'FILE DIVIDER PASTEL', 'CASH SALE CARBON BOOK', 'DESK ORGANIZER PASTEL', 'BATH CRAYONS']) assert.equal(schoolCategoryForProduct(item('TEST-ITEM', name)), null);
  assert.equal(schoolCategoryForProduct(item('TEST-COVER', 'Self-Adhesive Book Wrap Clear Roll')), 'accessories');
  const ordinary = item('TEST-ORDINARY', 'Glue stick');
  const preferred = item('TEST-PREFERRED', 'MOTARRO glue stick');
  assert.deepEqual(filterSchoolCollection([ordinary, preferred], { now }), [ordinary, preferred]);
  assert.deepEqual(filterSchoolCollection([ordinary, preferred], { now, prioritizeMotarro: true }), [preferred, ordinary]);
});

test('server-approved category metadata supplies placement without embedded business identifiers', () => {
  const fixture = item('TEST-CUSTOM', 'Synthetic display file', { schoolCollection: { ready: true, category: 'accessories' } });
  assert.equal(schoolCategoryForProduct(fixture), 'accessories');
  assert.equal(schoolCategoryForProduct({ ...fixture, categoryPath: ['Homeware'], schoolCollection: { ready: true, category: 'other' } }), 'other');
  assert.deepEqual(filterSchoolCollection([fixture], { now }), [fixture]);
  assert.deepEqual(filterSchoolCollection([{ ...fixture, stockSource: 'unavailable', stockQty: null }], { now }), []);
  assert.equal(schoolCategoryForProduct({ ...fixture, schoolCollection: { ready: true, excluded: true } }), null);
});

test('exam-pad and planner types keep descriptions and page counts intact', () => {
  const pad = item('TEST-PAD', 'A4 EXAM PADS 80PG PACK,5');
  const planner = item('TEST-PLANNER', 'Draft planner', { schoolCollection: { ready: true, category: 'books' } });
  assert.equal(schoolBookType(pad), 'exam');
  assert.equal(schoolBookType(planner), 'other');
  assert.deepEqual(filterSchoolCollection([pad, planner], { category: 'books', bookType: 'exam', now }), [pad]);
  assert.equal(pad.name, 'A4 EXAM PADS 80PG PACK,5');
});
