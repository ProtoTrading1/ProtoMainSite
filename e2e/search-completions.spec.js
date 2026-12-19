import { expect, test } from '@playwright/test';
import { installAccessibilityServices, signInCatalogue } from './helpers/accessibility-services.js';

test('suggested words open the matching results from the search box', async ({ page, context }) => {
  await installAccessibilityServices(context);
  await signInCatalogue(page);
  const input = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  if (!await input.isVisible()) {
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  }
  await input.fill('noteb');
  await page.getByRole('button', {name: 'Search for notebook', exact: true}).click();
  await expect(page).toHaveURL(/q=notebook/);
  await expect(page.locator('.product-card').first()).toContainText('NOTEBOOK');
});

test('Instore offers a completion from its own catalogue and keeps the selected search', async ({ page, context }) => {
  await installAccessibilityServices(context);
  const products = [{ id: 'instore-DEMO1', sku: 'DEMO1', code: 'DEMO1', name: 'Ceramic flower beads', price: 14, stockQty: 5, isExtendedRange: true }];
  await context.route('**/api/extended-range*', route => route.fulfill({
    json: { products, catalogue: products, total: 1, page: 1, pageSize: 24, tiles: [] },
  }));
  await signInCatalogue(page);
  await page.goto('/#/instore-products');
  await page.locator('#instore-search').fill('flwoer bea');
  await page.getByRole('button', { name: 'Search for flower beads', exact: true }).click();
  await expect(page.locator('#instore-search')).toHaveValue('flower beads');
  await expect(page.locator('.instore').getByRole('button', { name: 'View Ceramic flower beads' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
