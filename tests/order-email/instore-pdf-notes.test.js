import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPdfBuffer, MAX_ATTACHMENT_BYTES } from '../../api/send-order.js';
import { buildOrderPdfBuffer, orderItems } from '../../api/_order-pdf.js';
import { pdfStandardFontText } from '../fixtures/pdf-standard-font-text.mjs';

const customer = { name: 'Synthetic Test Buyer', business: 'Test Business', email: 'test@example.invalid' };
const firstNote = 'Dark brown if available; please separate the beads into two labelled bags.';
const longNote = 'Keep the shade matched across these packs; ' + 'pack separately '.repeat(10) + 'and retain label ENDNOTE';
const orderNote = 'Order-wide instruction: courier collects on Friday. ' + 'Keep packages labelled. '.repeat(30) + 'FINAL ORDER INSTRUCTION';
const item = (n, preference) => ({
  qty: n,
  ...(preference ? { preference } : {}),
  product: {
    id: `SKU-${n}`, sku: `SKU-${n}`, code: `BAR-${n}`, name: `Test product ${n}`,
    price: 10, unitsOfIssue: 'EACH', isExtendedRange: true,
  },
});

function primary(items, notes = '', promo = null) {
  const subtotal = items.reduce((sum, line) => sum + line.qty * line.product.price, 0);
  return buildPdfBuffer({
    items, customer, totals: { subtotal, total: subtotal }, customerNotes: notes, promo,
    deliveryMethod: 'In store pick up', orderNumber: 'SYNTHETIC_ORDER', orderDate: '2026-12-31T08:00:00Z',
  });
}

function storedRows(items) {
  return items.map(({ product, qty, preference }) => ({
    productId: product.id, code: product.code, name: product.name, qty, preference,
  }));
}

test('actual photo order sheet keeps complete item notes attached to the right line across pages', async () => {
  // Same barcode, two separate customer requests, then multiple continuation rows.
  const items = [item(1, firstNote), { ...item(1, longNote), qty: 3 }, ...Array.from({ length: 18 }, (_, i) => item(i + 2, i % 2 === 0 ? `Pick shade LABEL${i}` : ''))];
  assert.ok(longNote.length <= 240);
  const pdf = await primary(items, orderNote, { code: 'TEST', discountPct: 5, discountAmount: 10 });
  const text = pdfStandardFontText(pdf);
  assert.match(text, /Page 2 of/);
  assert.ok(text.includes('CUSTOMER ORDER NOTES ' + orderNote));
  assert.ok(text.includes('Customer item note: ' + firstNote));
  assert.ok(text.includes('Customer item note: ' + longNote));
  assert.match(text, /Test product 1 .*?Customer item note: Dark brown.*?Test product 1 .*?Customer item note: Keep the shade matched/);
  for (let i = 0; i < 18; i += 2) assert.ok(text.includes(`Customer item note: Pick shade LABEL${i} `));
  assert.equal((text.match(/Customer item note:/g) || []).length, 11);
  assert.match(text, /Estimated total/);
  assert.match(text, /STAFF NOTES/);
  assert.ok(pdf.length < MAX_ATTACHMENT_BYTES);
});

test('stored/downloadable fulfillment sheet renders the saved line preference separately from product and order notes', async () => {
  const raw = storedRows([item(1, firstNote), item(2, longNote), item(3)]);
  const order = { id: 'synthetic', order_number: 'SYNTHETIC', created_at: '2026-12-31T08:00:00Z', customer_notes: orderNote, items: raw, final_items: raw };
  const pdf = await buildOrderPdfBuffer({ order, customer, items: orderItems(order) });
  const text = pdfStandardFontText(pdf);
  assert.match(text, /Customer notes: Order-wide instruction:/);
  assert.ok(text.includes('FINAL ORDER INSTRUCTION'));
  assert.ok(text.includes('Customer item note: ' + firstNote));
  assert.ok(text.includes('Customer item note: ' + longNote));
  assert.match(text, /Test product 1 .*?Customer item note: Dark brown.*?Test product 2 .*?Customer item note: Keep the shade matched.*?Test product 3 /);
  assert.equal((text.match(/Customer item note:/g) || []).length, 2);
  assert.match(text, /3 line items · 6 units/);
});

test('no-note order retains normal product rows, totals and staff notes without empty labels', async () => {
  const items = [item(1), item(2)];
  const text = pdfStandardFontText(await primary(items));
  assert.match(text, /Test product 1/);
  assert.match(text, /Test product 2/);
  assert.doesNotMatch(text, /Customer item note:|CUSTOMER ORDER NOTES/);
  assert.match(text, /Estimated total/);
  assert.match(text, /STAFF NOTES/);
  assert.match(text, /Page 1 of 1/);
});

test('maximum line-note and order-note lengths fit across a realistic large order', async () => {
  const items = Array.from({ length: 250 }, (_, i) => item(i + 1, `NOTE${String(i).padStart(3, '0')} ` + 'W'.repeat(232)));
  const note = 'W'.repeat(1996) + ' EN';
  const pdf = await primary(items, note);
  const text = pdfStandardFontText(pdf);
  assert.match(text, /CUSTOMER ORDER NOTES/);
  assert.equal((text.match(/Customer item note:/g) || []).length, 250);
  for (let i = 0; i < 250; i++) assert.ok(text.includes(`NOTE${String(i).padStart(3, '0')}`));
  assert.match(text, /Test product 250/);
  assert.match(text, /STAFF NOTES/);
  assert.ok(pdf.length < MAX_ATTACHMENT_BYTES);
});
