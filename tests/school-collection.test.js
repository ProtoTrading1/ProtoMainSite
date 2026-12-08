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
  const fixture = item('TEST-CUSTOM', 'Synthetic calculator', { schoolCollection: { ready: true, category: 'accessories' } });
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

test('Files separates functional filing products from exercise books and preserves current mapped identities', () => {
  const titles = ['Synthetic filing pockets A4 20PC', 'Synthetic display file 30 pockets', 'Synthetic display book 20PG', 'Synthetic flip file A4 40 pages', 'Synthetic pocket file A4 50 pages', 'Synthetic lever arch file', 'Synthetic leverarch file', 'Synthetic expanding file A4', 'Synthetic suspension files 5PC', 'Synthetic ring binder A4 2 rings', 'Synthetic button folder A4', 'Synthetic Unifile pockets of 100'];
  for (const [index, name] of titles.entries()) {
    for (const category of [undefined, 'accessories', 'other', 'books']) {
      const original = item(`SYNTHETIC-FILING-${index}`, name, { unitsOfIssue: 'PACK 100', price: 17.5, schoolCollection: { ready: true, booksEligible: false, ...(category ? { category } : {}) } });
      assert.equal(schoolCategoryForProduct(original), 'files', `${category}: ${name}`);
      assert.deepEqual(filterSchoolCollection([original], { category: 'files', now }), [original]);
      assert.deepEqual(filterSchoolCollection([original], { category: 'books', now }), []);
      assert.equal(original.unitsOfIssue, 'PACK 100'); assert.equal(original.price, 17.5); assert.equal(original.stockQty, 8);
    }
  }
  const held = item('SYNTHETIC-HELD', 'Synthetic display book 30PG', { schoolCollection: { ready: true, excluded: true } });
  assert.equal(schoolCategoryForProduct(held), null);
  assert.equal(schoolCategoryForProduct(item('SYNTHETIC-BOOK', 'Synthetic college exercise book', { schoolCollection: { ready: true, booksEligible: false, category: 'books' } })), null);
});

test('Files does not absorb excluded dividers, fasteners, cosmetic files or ambiguous exercise books', () => {
  for (const name of ['Synthetic file dividers', 'Synthetic file deviders A-Z', 'Synthetic folder fasteners 6PC', 'Synthetic file fastener 80mm', 'Synthetic foot file', 'Synthetic nail file', 'Synthetic cuticle trimmer', 'Synthetic exercise book with folder', 'Synthetic college display book', 'Synthetic dividers for folders', 'Synthetic fasteners for folders', 'Synthetic Christmas folder']) {
    assert.notEqual(schoolCategoryForProduct(item('SYNTHETIC-NON-FILE', name)), 'files', name);
    assert.equal(schoolCategoryForProduct(item('SYNTHETIC-NON-FILE', name, { schoolCollection: { ready: true, category: 'files', booksEligible: false } })), null, `explicit Files: ${name}`);
  }
  const unknown = item('SYNTHETIC-UNKNOWN-FILE', 'Synthetic display file 30PG', { stockQty: null, stockSource: 'unavailable', stockCheckedAt: null });
  assert.deepEqual(filterSchoolCollection([unknown], { category: 'files', now }), []);
  assert.deepEqual(filterSchoolCollection([unknown], { category: 'files', availability: 'needs-checking', now }), [unknown]);
});

test('recorded loose-sleeve spellings appear once in Files and never in Accessories', () => {
  const rows = ['Synthetic LOOSES SLEAVES - 10 PAGES', 'Synthetic LOOSES SLEAVES - 100 PAGES', 'Synthetic loose-leaf sleeves', 'Synthetic file pockets'].map((name, index) => item(`SYNTHETIC-SLEEVE-${index}`, name, { unitsOfIssue: index === 0 ? 'PKT,10' : 'PACK 100', schoolCollection: { ready: true, category: 'accessories' } }));
  const before = structuredClone(rows);
  assert.deepEqual(filterSchoolCollection(rows, { category: 'files', now }), rows);
  assert.deepEqual(filterSchoolCollection(rows, { category: 'accessories', now }), []);
  assert.equal(new Set(filterSchoolCollection(rows, { now }).map(row => row.sku)).size, rows.length);
  assert.deepEqual(rows, before);
  for (const name of ['Synthetic sleeve dress', 'Synthetic plastic sleeves', 'Synthetic loose sleeves exercise book', 'Synthetic Christmas loose sleeves']) {
    assert.notEqual(schoolCategoryForProduct(item('SYNTHETIC-NON-FILING', name)), 'files', name);
  }
  assert.equal(schoolCategoryForProduct({ ...rows[0], schoolCollection: { ready: true, excluded: true, category: 'accessories' } }), null);
});
