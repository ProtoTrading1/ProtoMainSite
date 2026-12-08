import test from 'node:test';
import assert from 'node:assert/strict';
import { schoolPriceUnitSuffix, schoolSellingUnitLabel } from '../src/lib/schoolSellingUnit.js';

test('school cards show native selling units without interpreting product contents or minimum defaults', () => {
  const product = { name: 'Synthetic A4 100 sheets pack of 20', unitsOfIssue: 'EACH', minQty: 1, price: 45, stockQty: 7 };
  const before = structuredClone(product);
  assert.equal(schoolSellingUnitLabel(product), 'Sold as: Each');
  assert.equal(schoolSellingUnitLabel({ ...product, unitsOfIssue: 'PACK,5' }), 'Sold as: Pack of 5');
  assert.equal(schoolSellingUnitLabel({ ...product, unitsOfIssue: '20PC' }), 'Sold as: 20pc');
  assert.equal(schoolSellingUnitLabel({ ...product, unitsOfIssue: 'PACK' }), 'Sold as: Packet');
  assert.equal(schoolPriceUnitSuffix(product), 'per item');
  assert.equal(schoolPriceUnitSuffix({ unitsOfIssue: 'PACK,5' }), 'per pack');
  assert.deepEqual(product, before);
});

test('missing units, unverified source units and unselected options never acquire a quantity from the title', () => {
  assert.equal(schoolSellingUnitLabel({ name: 'Synthetic pack of 50', minQty: 1 }), 'Sold as: Unit not specified');
  assert.equal(schoolPriceUnitSuffix({ name: 'Synthetic pack of 50', minQty: 1 }), '');
  assert.equal(schoolPriceUnitSuffix({ isExtendedRange: true, unitsOfIssue: 'PACK 50' }), 'selling unit unverified');
  assert.equal(schoolSellingUnitLabel({ isExtendedRange: true, unitsOfIssue: 'PACK 50' }), 'Sold as: Unit needs checking');
  assert.equal(schoolSellingUnitLabel({ isVariantGroup: true, variants: [{ unitsOfIssue: 'PACK 20' }] }), 'Choose an option to see how it is sold.');
  assert.equal(schoolPriceUnitSuffix({ isVariantGroup: true, unitsOfIssue: 'EACH', variants: [{ unitsOfIssue: 'PACK 20' }, { unitsOfIssue: 'EACH' }] }), '');
  assert.equal(schoolSellingUnitLabel({ isExtendedRange: true, unitsOfIssue: 'BOX 12', unitsOfIssueVerified: true, unitsOfIssueSource: 'positill_live' }), 'Sold as: Box of 12');
});

test('stock state cannot change the recorded selling unit or introduce a count', () => {
  for (const stock of [{ stockQty: -1 }, { stockQty: 0 }, { stockSource: 'positill_live', stockCheckedAt: '2000-01-01T00:00:00Z' }, { stockUnitConfigured: false }]) {
    assert.equal(schoolSellingUnitLabel({ unitsOfIssue: 'EACH', ...stock }), 'Sold as: Each');
  }
  assert.equal(schoolSellingUnitLabel({ unitsOfIssue: 'SPECIAL <&> UNIT' }), 'Sold as: Special <&> unit');
});

test('meaningful recorded minimums remain visible without a default or pack conversion', () => {
  assert.equal(schoolSellingUnitLabel({ unitsOfIssue: 'PACK 5', minQty: 3 }), 'Sold as: Pack of 5 · Minimum quantity: 3');
  for (const minQty of [undefined, 1, 0, -1, 2.5, '3', Infinity]) {
    assert.equal(schoolSellingUnitLabel({ unitsOfIssue: 'EACH', minQty }), 'Sold as: Each');
  }
  assert.equal(schoolSellingUnitLabel({ isVariantGroup: true, minQty: 10, variants: [{ unitsOfIssue: 'PACK 5', minQty: 3 }] }), 'Choose an option to see how it is sold.');
});
