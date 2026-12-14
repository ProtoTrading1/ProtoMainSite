import { expect, test } from '@playwright/test';
import { catalogueProducts, installAccessibilityServices, signInCatalogue } from './helpers/accessibility-services.js';

// Product identity/description from the read-only live Instore lookup. Stock and
// account services below are isolated fixtures; no real basket is touched.
const stones = { id: '8613000635', sku: '8613000635', code: '8613000635', name: 'S/PRECIOUS STONES 2mm', title: 'S/PRECIOUS STONES 2mm', price: 55, stockQty: 56, stockOnHand: 56, minQty: 1, isExtendedRange: true, image: '/bag_black.png', availability: { state: 'in_stock', canOrder: true, label: 'In stock' } };

for (const scope of ['main search', 'Instore search']) {
  test(`${scope} shows notes before adding, carries them into the basket and preserves them after reload`, async ({ page, context }) => {
    const safety = await installAccessibilityServices(context, { cartItems: [{ product: catalogueProducts[0], qty: 2 }] });
    await context.route('**/api/extended-range*', route => route.fulfill({ json: { products: [stones], catalogue: [stones], total: 1, page: 1, pageSize: 24, tiles: [] } }));
    await context.route('**/api/stock*', route => route.fulfill({ json: { sku: new URL(route.request().url()).searchParams.get('sku'), qty: 56, unitsOfIssue: 'EACH', unitsOfIssueRaw: 'EACH', unitsOfIssueSource: 'positill_live', unitsOfIssueVerified: true, availability: { state: 'in_stock', canOrder: true, label: 'In stock' } } }));
    await signInCatalogue(page);
    await page.goto(scope === 'main search' ? '/#/?q=stones' : '/#/instore-products?q=stones');
    const card = page.locator(scope === 'main search' ? '.catalog-instore-grid .instore-result-card' : '.instore-grid .product-card').first();
    const note = 'Please choose dark blue stones, if available';
    const input = card.getByRole('textbox', { name: /Preferred colour\/design/ });
    await expect(input).toBeVisible();
    await expect(input).toHaveAttribute('required', '');
    await expect(card.getByText('Note required to add this item', {exact:true})).toBeVisible();
    await expect(input).toHaveAccessibleDescription(/Any colour/);
    await input.fill('   ');
    if (scope !== 'main search') await expect(card.getByRole('button', { name: 'Add to Cart', exact: true })).toBeDisabled();
    await input.fill('Dark blue');
    await card.getByRole('button', { name: `View ${stones.name}`, exact: true }).click();
    const modal = page.locator('.pz-modal');
    await expect(modal.getByRole('textbox', { name: /Preferred colour\/design/ })).toHaveValue('Dark blue');
    await modal.locator('textarea').fill('   ');
    const jump = modal.getByRole('button', {name: 'Enter a note to add this item'});
    await jump.click();
    await expect(modal.locator('textarea')).toBeFocused();
    await expect(modal.locator('textarea')).toBeInViewport();
    await expect(modal.getByText('Note required to add this item', {exact:true})).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Add 1 to order', exact: true })).toBeDisabled();
    await modal.getByRole('textbox', { name: /Preferred colour\/design/ }).fill(note);
    await expect(jump).toHaveCount(0);
    await expect(modal.getByText('Note entered',{exact:true})).toHaveAttribute('aria-live', 'polite');
    await expect(modal.locator('textarea')).toHaveAccessibleName('Preferred colour/design or notes');
    await expect(modal.getByRole('button', { name: 'Add 1 to order', exact: true })).toBeEnabled();
    await modal.getByRole('button', { name: 'Add 1 to order', exact: true }).click();
    await expect(modal.getByRole('button', { name: 'Added 1 ✓', exact: true })).toBeVisible();
    await modal.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(input).toHaveValue('');
    await page.locator('[data-cart-trigger]').filter({ visible: true }).first().click();
    let basket = page.locator('.order-drawer').filter({ visible: true }).first();
    await expect(basket).toContainText(note);
    await expect(basket.getByRole('spinbutton', { name: `Quantity for ${stones.code} (${note})`, exact: true })).toHaveValue('1');
    await expect(basket.getByRole('spinbutton', { name: `Quantity for ${catalogueProducts[0].code}`, exact: true })).toHaveValue('2');
    await expect(basket.getByText('Saved to account', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator('[data-cart-trigger]').filter({ visible: true }).first()).toBeVisible();
    await page.locator('[data-cart-trigger]').filter({ visible: true }).first().click();
    basket = page.locator('.order-drawer').filter({ visible: true }).first();
    await expect(basket).toContainText(note);
    await expect(basket.getByRole('spinbutton', { name: `Quantity for ${catalogueProducts[0].code}`, exact: true })).toHaveValue('2');
    expect(safety.blockedRequests.filter(path => /send-order|product-request/.test(path))).toEqual([]);
  });
}

test('Main In-store result checks the exact live SKU and never promises the indexed 720 units', async ({ page, context }) => {
  const sku = '8618100345';
  const bracelet = { ...stones, id: sku, sku, code: sku, name: 'BRACELET W/CHARMS', title: 'BRACELET W/CHARMS', stockQty: 720, stockOnHand: 720 };
  await installAccessibilityServices(context);
  await context.route('**/api/extended-range*', route => route.fulfill({ json: { products: [bracelet], catalogue: [bracelet], total: 1, page: 1, pageSize: 24, tiles: [] } }));
  let observation = { sku: '8618100304', qty: 720 };
  await context.route('**/api/stock*', async route => {
    if (new URL(route.request().url()).searchParams.get('sku') !== sku) return route.fallback();
    await route.fulfill({ json: { ...observation, unitsOfIssue: 'EACH', unitsOfIssueSource: 'positill_live', unitsOfIssueVerified: true } });
  });
  await signInCatalogue(page);
  await page.goto('/#/?q=' + sku);
  const card = page.locator('.catalog-instore-grid .instore-result-card');
  await card.scrollIntoViewIfNeeded();
  const status = card.getByRole('status');
  await expect(status).toContainText('Could not verify');
  await expect(card).not.toContainText('720');
  observation = { sku, qty: null };
  await card.getByRole('button', { name: 'Retry' }).click();
  await expect(status).toContainText('Could not verify');
  observation = { sku, qty: 6, availability: { state: 'in_stock', canOrder: true } };
  await card.getByRole('button', { name: 'Retry' }).click();
  await expect(status).toHaveText('In stock: 6');
  await expect(card).not.toContainText('720');
  await card.getByRole('button', { name: 'View BRACELET W/CHARMS' }).click();
  const modal = page.locator('.pz-modal');
  await expect(modal).toContainText('In stock: 6');
  await expect(modal.getByText('Notes (optional)')).toBeVisible();
  await expect(modal.locator('textarea')).not.toHaveAttribute('required', '');
  await expect(modal.getByRole('button', { name: 'Add 1 to order' })).toBeEnabled();
  await modal.getByRole('button', { name: 'Add 1 to order' }).click();
  await expect(modal.getByRole('button', { name: /Added 1/ })).toBeVisible();
  observation = { sku, qty: 0, availability: { state: 'out_of_stock', canOrder: false, label: 'Out of stock' } };
  await modal.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(status).toContainText('Out of stock');
  await expect(card).not.toContainText('720');
});
