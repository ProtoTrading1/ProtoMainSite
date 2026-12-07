import { expect, test } from '@playwright/test';
import { catalogueProducts, installAccessibilityServices, signInCatalogue } from './helpers/accessibility-services.js';
import { instorePage } from '../lib/instore-page.mjs';
import { stoneProducts } from '../tests/fixtures/stone-search-products.mjs';

test('an outside control that stops click propagation still works and dismisses the shopping reminder', async ({ page, context }) => {
  await installAccessibilityServices(context, { cartItems: [{ product: catalogueProducts[0], qty: 2 }] });
  await signInCatalogue(page);
  const reminder = page.locator('.customer-journey-prompt--basket');
  await expect(reminder).toBeVisible();
  // Isolated event probe for the same bubbling stop used by popup/cart panels.
  // Its native action must finish before the real App removes the reminder.
  await page.evaluate(() => {
    const control = document.createElement('button');
    control.textContent = 'Fixture control stopping propagation';
    control.style.cssText = 'position:fixed;top:200px;left:20px;z-index:999999';
    control.addEventListener('click', event => {
      document.body.dataset.stoppedControlWorked = 'yes';
      event.stopPropagation();
    });
    document.body.append(control);
  });
  await page.getByRole('button', { name: 'Fixture control stopping propagation' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-stopped-control-worked', 'yes');
  await expect(reminder).toHaveCount(0);
});

test('main search opens all stone matches and a material-only item keeps its code and notes in the saved basket', async ({ page, context }) => {
  const safety = await installAccessibilityServices(context, { cartItems: [{ product: catalogueProducts[0], qty: 2 }] });
  const products = [...stoneProducts, ...Array.from({ length: 25 }, (_, i) => ({
    ...stoneProducts[0], id: `861300${5000 + i}`, sku: `861300${5000 + i}`, code: `861300${5000 + i}`,
  }))].sort((a, b) => a.sku.localeCompare(b.sku));
  await context.route('**/api/stock*', route => route.fulfill({ json: {
    sku: new URL(route.request().url()).searchParams.get('sku'), qty: 30,
    unitsOfIssue: 'EACH', unitsOfIssueRaw: 'EACH', unitsOfIssueSource: 'positill_live', unitsOfIssueVerified: true,
    availability: { state: 'in_stock', canOrder: true, label: 'In stock' },
  } }));
  await context.route('**/api/extended-range*', route => {
    const params = new URL(route.request().url()).searchParams;
    const query = params.get('q') || '';
    const view = instorePage(products, { query, page: Number(params.get('page') || 1) });
    return route.fulfill({ json: { products: view.products, catalogue: products, total: view.total, page: Number(params.get('page') || 1), pageSize: 24, tiles: [] } });
  });
  await signInCatalogue(page);
  await page.goto('/#/?q=stones');
  const panel = page.getByRole('region', { name: 'More matching products across Proto' });
  await expect(panel).toContainText('31 additional Instore matches');
  await expect(panel).toContainText('0 in the main catalogue');
  await expect(panel.locator('.instore-result-card')).toHaveCount(12);
  await panel.getByRole('button', { name: 'See all 31 Instore matches' }).click();
  await expect(page).toHaveURL(/instore-products.*q=stones/);
  await expect(page.locator('.instore-grid .product-card')).toHaveCount(24);
  // Refine to a product whose description never says "stone".
  await page.goto('/#/instore-products?q=howlite%20stones');
  const product = stoneProducts.find(p => p.sku === '8613100165');
  const card = page.locator('.instore-grid .product-card').filter({ hasText: product.name });
  await expect(card).toBeVisible();
  await card.getByRole('textbox', { name: /Preferred colour\/design/ }).fill('White starfish, if available');
  await card.getByRole('button', { name: `View ${product.name}`, exact: true }).click();
  const modal = page.locator('.pz-modal');
  await expect(modal).toContainText(product.sku);
  await expect(modal.getByRole('button', { name: 'Add 1 to order', exact: true })).toBeEnabled();
  await modal.getByRole('button', { name: 'Add 1 to order', exact: true }).click();
  await expect(modal.getByRole('button', { name: 'Added 1 ✓', exact: true })).toBeVisible();
  await modal.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('[data-cart-trigger]').filter({ visible: true }).first().click();
  let basket = page.locator('.order-drawer').filter({ visible: true }).first();
  await expect(basket).toContainText('White starfish, if available');
  await expect(basket.getByText('Saved to account', { exact: true })).toBeVisible();
  await page.reload();
  await page.locator('[data-cart-trigger]').filter({ visible: true }).first().click();
  basket = page.locator('.order-drawer').filter({ visible: true }).first();
  await expect(basket).toContainText(product.name);
  await expect(basket).toContainText('White starfish, if available');
  await expect(basket.getByRole('spinbutton', { name: `Quantity for ${catalogueProducts[0].code}`, exact: true })).toHaveValue('2');
  expect(safety.blockedRequests.filter(path => /send-order|product-request/.test(path))).toEqual([]);
});
