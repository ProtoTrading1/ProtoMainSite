import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLAY_COLOURS, withClayGroup } from '../lib/clay-colour-group.mjs';
import { groupProductsByBarcode, expandBarcodeSiblings } from '../src/lib/productGroups.js';

const map = withClayGroup(null);
const rows = CLAY_COLOURS.map(([sku, colour], i) => ({
  id: sku, sku, barcode: sku, code: sku, name: `MOTARRO AIR CLAY | ${colour} | 60g`,
  image: `${sku}.jpg`, images: [`${sku}.jpg`], price: 9.5,
  stockQty: i === 5 ? 0 : i + 1, unitsOfIssue: 'EACH', ...map.get(sku),
}));

test('13 exact clay codes use one Pink main card while preserving each option', () => {
  const other = ['ME073-1', 'ME400-2', 'MOC', 'MP147'].map(sku => ({id:sku,sku,barcode:sku,name:sku}));
  const cards = groupProductsByBarcode([...rows, ...other]);
  assert.equal(cards.length, 5);
  assert.equal(cards[0].variantCount, 13);
  assert.equal(cards[0].sku, 'ME035-7');
  assert.equal(cards[0].image, 'ME035-7.jpg');
  assert.equal(cards[0].name, 'MOTARRO AIR CLAY | 60g');
  assert.deepEqual(cards[0].variants, rows);
  assert.equal(cards[0].variants.find(v=>v.sku==='ME035-12').stockQty, 0);
  assert.equal(map.has('ME035-99'), false);
});

test('first, middle and last exact codes retain their full independent family', () => {
  for (const index of [0,6,12]) {
    const expanded = expandBarcodeSiblings(rows,[rows[index]],rows[index].sku);
    assert.equal(expanded.length,13);
    assert.equal(groupProductsByBarcode(expanded)[0].variants.find(v=>v.sku===rows[index].sku), rows[index]);
  }
});

test('existing Admin groups win and unrelated maps are preserved', () => {
  const existing = new Map([['ME035-12',{groupId:'owner-reviewed'}]]);
  assert.equal(withClayGroup(existing),existing);
  const other = new Map([['OTHER',{groupId:'other'}]]);
  assert.deepEqual(withClayGroup(other).get('OTHER'),other.get('OTHER'));
  assert.equal(other.size,1);
});

test('both catalogue paths and their cache tags include the scoped clay family', () => {
  const source=readFileSync(new URL('../api/products.js',import.meta.url),'utf8');
  assert.equal(source.match(/withClayGroup\(withTasselGroup/g)?.length,2);
  assert.equal(source.match(/tassel-clay-variants-v6/g)?.length,3);
});
