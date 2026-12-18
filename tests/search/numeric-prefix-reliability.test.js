import assert from 'node:assert/strict';
import test from 'node:test';
import { fuzzyFilter } from '../../src/lib/fuzzySearch.js';
import { isIdentifierQuery, numericSkuPrefix } from '../../src/lib/identifierNormalize.js';
import { instorePage } from '../../lib/instore-page.mjs';

const item = (sku, name = 'Eligible catalogue item', fields = {}) => ({ sku, name, ...fields });
const codes = (rows) => rows.map(({ sku }) => sku);

test('numeric prefix search keeps exact codes and all longer matches across pages', () => {
  const rows = [item('86128'), ...Array.from({ length: 70 }, (_, i) => item(`86128${String(i).padStart(5, '0')}`)), item('8612900001')];
  const main = fuzzyFilter(rows, '86128', { progressive: true });
  assert.equal(main.length, 71);
  assert.equal(main[0].sku, '86128');
  const pages = [1, 2, 3].map(page => instorePage(rows, { query: '86128', page }));
  assert.deepEqual(pages.map(page => page.total), [71, 71, 71]);
  assert.deepEqual(new Set(codes(pages.flatMap(page => page.products))), new Set(codes(main)));
  assert.deepEqual(codes(fuzzyFilter(rows, '8612800001', { progressive: true })), ['8612800001']);
});

test('bare numeric prefixes rank exact codes and page through every eligible In-store match', () => {
  const matches = Array.from({ length: 66 }, (_, index) =>
    item('0861' + String(index).padStart(4, '0'), 'Item ' + String(index).padStart(3, '0'), {
      sourceDiscoveryGroup: index % 2 ? 'Crafts' : 'Stationery',
    }));
  const exact = item('0861', 'Short exact code', { sourceDiscoveryGroup: 'Stationery' });
  const rows = [
    ...matches, item('X08610000'), item('86100000'),
    item('UNRELATED', '0861 printed on the title', { barcode: '08610001' }), exact,
  ];
  for (const query of ['086', '0861']) {
    const main = codes(fuzzyFilter(rows, query));
    const pages = [1, 2, 3].map(page => instorePage(rows, { query, page }));
    assert.deepEqual(new Set(main), new Set(codes([...matches, exact])));
    assert.deepEqual(new Set(codes(pages.flatMap(page => page.products))), new Set(main));
    assert.deepEqual(pages.map(page => page.total), [67, 67, 67]);
    assert.equal(pages[2].products.length, 19);
    if (query === '0861') {
      assert.equal(main[0], exact.sku);
      assert.equal(pages[0].products[0].sku, exact.sku);
    }
  }
  for (const query of ['08610', '086100', '0861000', '08610001', '086100012']) {
    const expected = matches.filter(row => row.sku.startsWith(query));
    if (query === '08610001') expected.push(rows.find(row => row.sku === 'UNRELATED')); // exact barcode
    const results = instorePage(rows, { query, pageSize: 100 });
    assert.deepEqual(codes(results.products).sort(), codes(expected).sort(), query);
    assert.deepEqual(codes(fuzzyFilter(rows, query, { progressive: true })).sort(), codes(expected).sort(), query);
  }
  const neighbours = [item('8123459'), item('812345'), item('812345A')];
  assert.deepEqual(codes(fuzzyFilter(neighbours, '812345', { progressive: true })), ['812345', '8123459', '812345A']);
  assert.deepEqual(new Set(codes(instorePage(neighbours, { query: '812345' }).products)), new Set(['812345', '8123459', '812345A']));
  assert.equal(instorePage(neighbours, { query: '812345' }).products[0].sku, '812345');
  const filtered = instorePage(rows, { query: '0861', category: 'Crafts', page: 2 });
  assert.equal(filtered.total, 33);
  assert.ok(filtered.products.every(row => row.sourceDiscoveryGroup === 'Crafts'));
  for (const query of ['86', '8616200011', '50 g', '1g', '001 g', '120 gsm', 'pack of 120', '120 mm', 'SKU: 0861']) {
    assert.equal(numericSkuPrefix(query), '', query);
  }
  assert.deepEqual(codes(fuzzyFilter(rows, 'SKU: 0861')), ['0861']);
});
