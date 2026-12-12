import { groupProductsByBarcode, expandBarcodeSiblings } from '../../src/lib/productGroups.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { fuzzyFilter } from '../../src/lib/fuzzySearch.js';
import { isIdentifierQuery, numericSkuPrefix } from '../../src/lib/identifierNormalize.js';
import { instorePage } from '../../lib/instore-page.mjs';

const item = (sku, name = 'Eligible catalogue item', fields = {}) => ({ sku, name, ...fields });
const codes = (rows) => rows.map(({ sku }) => sku);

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
  assert.deepEqual(codes(fuzzyFilter(neighbours, '812345', { progressive: true })), ['812345', '812345A']);
  assert.deepEqual(codes(instorePage(neighbours, { query: '812345' }).products), ['812345', '812345A']);
  const filtered = instorePage(rows, { query: '0861', category: 'Crafts', page: 2 });
  assert.equal(filtered.total, 33);
  assert.ok(filtered.products.every(row => row.sourceDiscoveryGroup === 'Crafts'));
  for (const query of ['86', '8616200011', '50 g', '1g', '001 g', '120 gsm', 'pack of 120', '120 mm', 'SKU: 0861']) {
    assert.equal(numericSkuPrefix(query), '', query);
  }
  assert.deepEqual(codes(fuzzyFilter(rows, 'SKU: 0861')), ['0861']);
});

test('reported paper and kraft misses recover verified exact products without changing qualifiers', () => {
  const rows = [
    item('NAVIGATOR', 'NAVIGATOR UNIVERSAL | A4 | PHOTOCOPY PAPER | 80 g/m² | 500 SHEETS'),
    item('ROTA-500', 'A4 Rotatrim Premium – 80g Copy Paper, White', { barcode: 'ROTATRIM' }),
    item('001G', 'CRAFT PAPER | BROWN'),
    item('CRAFT-RED', 'CRAFT PAPER | RED'),
    item('A3P', 'A3 White Copier Paper'),
    item('NOTEP', 'A4 Notebook'),
    item('RAF-1', 'Raffia table runner'),
    item('MQ005-10', 'MOTARRO LOOSES SLEAVES | 10 PAGES (MQ005-10)'),
    item('MQ005-100', 'MOTARRO LOOSES SLEAVES | 100 PAGES (MQ005-100)'),
    item('NJS1', 'WOODEN SALAD SPOON SET | 20cm | 2PCS'),
    item('NJS1A', 'WOODEN SALAD SPOON SET | 30cm | 2PCS'),
    item('BOWL1', 'WOODEN SALAD BOWL'),
    item('DOOR1', 'WOODEN DOOR FRAME'),
    item('8620200108', 'PHOTO FRAME WOOD A4'),
  ];
  for (const query of ['a4 printer paper', 'ream paper', 'a4 pritner paper', 'a4 printer papre']) {
    assert.deepEqual(codes(fuzzyFilter(rows, query)).sort(), ['NAVIGATOR', 'ROTA-500']);
  }
  for (const query of ['001G', 'SKU: 001G', 'brown kraft roll']) {
    assert.deepEqual(codes(fuzzyFilter(rows, query)), ['001G']);
  }
  assert.deepEqual(codes(fuzzyFilter(rows, 'ROTATRIM')), ['ROTA-500']);
  assert.deepEqual(codes(fuzzyFilter(rows, 'NAVIGATOR')), ['NAVIGATOR']);
  assert.deepEqual(codes(fuzzyFilter(rows, 'rafia')), ['RAF-1']);
  for (const query of ['a3 pritner paper', 'a3 printer paper', 'a4 blue printer paper', 'a4 printer paper 50 sheets', 'green kraft roll', '001H']) {
    assert.deepEqual(fuzzyFilter(rows, query), [], query);
  }
  assert.deepEqual(codes(fuzzyFilter(rows, 'plastic sleeves')).sort(), ['MQ005-10', 'MQ005-100']);
  assert.deepEqual(codes(fuzzyFilter(rows, 'a4 plastic sleeves')).sort(), ['MQ005-10', 'MQ005-100']);
  assert.deepEqual(codes(fuzzyFilter(rows, 'a3 plastic sleeves')), []);
  assert.deepEqual(codes(fuzzyFilter(rows, 'salad servers')).sort(), ['NJS1', 'NJS1A']);
  assert.deepEqual(codes(fuzzyFilter(rows, 'salad servers 30cm')), ['NJS1A']);
  for (const query of ['wooden photo frames', 'wooden frames']) {
    assert.ok(codes(instorePage(rows, { query }).products).includes('8620200108'));
  }
  assert.deepEqual(codes(instorePage(rows, { query: 'wooden photo frames A3' }).products), []);
  for (const query of ['wooden photo frmaes', 'A4 wooden photo frmae', 'A4 wooden frames', 'wooden photo frames A4', 'wooden photo frame A4']) {
    assert.deepEqual(codes(fuzzyFilter(rows, query)), ['8620200108'], query);
    assert.deepEqual(codes(instorePage(rows, { query }).products), ['8620200108'], query);
  }
  for (const query of ['wooden photo frmaes A3', 'woolen photo frames', 'wooden photo frames A3', 'red wooden photo frames A4']) {
    assert.deepEqual(fuzzyFilter(rows, query), [], query);
    assert.deepEqual(instorePage(rows, { query }).products, [], query);
  }
  assert.equal(isIdentifierQuery('1g'), false);
  assert.equal(isIdentifierQuery('001 g'), false);
  assert.equal(isIdentifierQuery('001G'), true);
});

test('shared codes, default group images and ordinary hyphenated language stay independent', () => {
  const rows = ['HDP-AVE', 'HDP-BSAN'].map((sku, i) => item(sku, ['Aventurine','Blue sand'][i], {
    id: sku, barcode: 'AK073', image: sku + '.jpg',
  }));
  for (const query of ['hdp-bsan', 'SKU: HDP-BSAN', 'HDP_BSAN']) {
    const matches = fuzzyFilter(rows, query);
    assert.deepEqual(codes(matches), ['HDP-BSAN']);
    const [card] = groupProductsByBarcode(expandBarcodeSiblings(rows, matches, query), query);
    assert.equal(card.primaryVariantId, 'HDP-BSAN');
    assert.equal(card.image, 'HDP-BSAN.jpg');
    assert.equal(card.variants.length, 2);
  }
  assert.equal(groupProductsByBarcode(rows)[0].sku, 'HDP-AVE');
  assert.equal(fuzzyFilter(rows, 'AK073').length, 2);
  assert.deepEqual(fuzzyFilter(rows, 'HDP-BSAX'), []);
  assert.deepEqual(instorePage(rows, { query: 'HDP-BSAX' }).products, []);
  assert.deepEqual(codes(fuzzyFilter([item('CL01', 'Air clay')], 'air-dry clay')), ['CL01']);
});

test('an exact mixed SKU selects its own admin variant while family and ordinary browsing use the primary', () => {
  const rows = ['T12-BLK', 'T12-RED'].map(sku => item(sku, sku, {
    id: sku, barcode: 'ABC100', groupId: 'colours', groupPrimarySku: 'T12-BLK',
  }));
  assert.equal(groupProductsByBarcode(rows, 'T12-RED')[0].primaryVariantId, 'T12-RED');
  assert.equal(groupProductsByBarcode(rows, 'ABC100')[0].primaryVariantId, 'T12-BLK');
  assert.equal(groupProductsByBarcode(rows)[0].primaryVariantId, 'T12-BLK');
});
