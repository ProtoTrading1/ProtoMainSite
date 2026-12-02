import test from 'node:test';
import assert from 'node:assert/strict';
import { TASSEL_COLOURS, withTasselGroup } from '../lib/tassel-colour-group.mjs';
import { groupProductsByBarcode, expandBarcodeSiblings } from '../src/lib/productGroups.js';

const groups = withTasselGroup(null);
const rows = TASSEL_COLOURS.map(([sku, label], index) => ({
  id: sku, sku, barcode: sku, code: sku, name: 'TASSEL | ' + label,
  image: sku + '.png', images: [sku + '.png'], price: 39.5,
  unitsOfIssue: 'PACK 10', stockQty: index, ...groups.get(sku),
}));

test('all eleven verified colour codes collapse without merging sellable identities', () => {
  const unrelated = { id: 'OTHER', sku: 'OTHER', barcode: 'OTHER', name: 'Other' };
  const cards = groupProductsByBarcode([...rows, unrelated]);
  assert.equal(cards.length, 2);
  const card = cards.find(p => p.isVariantGroup);
  assert.equal(card.variantCount, 11);
  assert.equal(card.sku, '8613802523');
  assert.equal(card.image, '8613802523.png');
  assert.equal(card.name, 'TASSEL | 8cm | ±10PCS');
  for (const row of rows) {
    const variant = card.variants.find(v => v.sku === row.sku);
    assert.deepEqual(variant, row);
    assert.equal(variant.barcode, row.sku);
    assert.equal(variant.stockQty, row.stockQty);
  }
  assert.equal(cards[1], unrelated);
});

test('exact first, middle and last member searches retain the family and exact member', () => {
  for (const index of [0, 5, 10]) {
    const match = rows[index];
    const expanded = expandBarcodeSiblings(rows, [match], match.sku);
    assert.equal(expanded.length, 11);
    const card = groupProductsByBarcode(expanded)[0];
    assert.equal(card.variantCount, 11);
    assert.equal(card.variants.find(v => v.sku === match.sku).image, match.image);
  }
});

test('existing Admin assignments and unrelated groups are never overwritten', () => {
  const existing = new Map([['8613802517', { groupId: 'admin-group' }]]);
  assert.equal(withTasselGroup(existing), existing);
  const other = new Map([['OTHER', { groupId: 'other' }]]);
  const result = withTasselGroup(other);
  assert.equal(other.size, 1);
  assert.deepEqual(result.get('OTHER'), other.get('OTHER'));
  assert.equal(result.size, 12);
});
