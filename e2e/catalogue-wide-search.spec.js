import { fulfillStockFixture } from './helpers/live-stock-fixture.js';
import { expect, test } from '@playwright/test';
import { catalogueProducts, installAccessibilityServices, signInCatalogue } from './helpers/accessibility-services.js';
import { wordingSearchProducts } from '../tests/fixtures/catalogue-wide-search-products.mjs';
import { instorePage } from '../lib/instore-page.mjs';

const cases = [
  ['ear rings', '8610100223N'], ['stainless steel cheese shaver', '21703'],
  ['blue tooth ear phones', '02080091'], ['pencilcase 23cm x 12.5cm', 'MX012'],
  ['air dry clay red 0.06kg', 'ME035-1'], ['blue napkins', '8201-BLU'],
  ['jar 1000ml', '27282'], ['cosmetic brushes blue', '863004-BLU'],
];

for (const scope of ['Main', 'Instore']) {
  test(`${scope} finds cross-category wording and equivalent sizes, then preserves the exact item through basket refresh`, async ({ page, context }) => {
    test.setTimeout(90_000);
    const mainProducts = scope === 'Main' ? [...wordingSearchProducts, ...catalogueProducts] : catalogueProducts;
    const safety = await installAccessibilityServices(context, { products: mainProducts, cartItems: [{ product: catalogueProducts[0], qty: 2 }] });
    const instoreProducts = scope === 'Instore' ? wordingSearchProducts.map(p => ({ ...p, isExtendedRange: true })) : [];
    await context.route('**/api/extended-range*', route => {
      const params = new URL(route.request().url()).searchParams;
      const result = instorePage(instoreProducts, { query: params.get('q') || '', page: Number(params.get('page') || 1) });
      return route.fulfill({ json: { products: result.products, catalogue: instoreProducts, total: result.total, page: 1, pageSize: 24, tiles: [] } });
    });
    await context.route('**/api/stock*', route => fulfillStockFixture(route, {
      sku: new URL(route.request().url()).searchParams.get('sku') || new URL(route.request().url()).searchParams.get('website_sku'), qty: 30, to_order: false,
      unitsOfIssue: 'EACH', unitsOfIssueRaw: 'EACH', unitsOfIssueSource: 'positill_live', unitsOfIssueVerified: true,
      availability: { state: 'in_stock', canOrder: true, label: 'In stock' },
    }));
    await signInCatalogue(page);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const grid = page.locator(scope === 'Main' ? '.catalog-page' : '.instore');
    for (const [query, sku] of cases) {
      if (scope === 'Main') await page.goto(`/#/?q=${encodeURIComponent(query)}`);
      else {
        if (!page.url().includes('/instore-products')) await page.goto('/#/instore-products');
        await page.locator('#instore-search').fill(query);
        await page.locator('#instore-search').press('Enter');
        await expect.poll(() => new URLSearchParams(page.url().split('?')[1]).get('q')).toBe(query);
      }
      const product = wordingSearchProducts.find(p => p.sku === sku);
      await expect(grid.getByRole('button', { name: `View ${product.name}`, exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    const blue = wordingSearchProducts.find(p => p.sku === '863004-BLU');
    const orange = wordingSearchProducts.find(p => p.sku === '863004-ORG');
    await expect(grid.getByRole('button', { name: `View ${orange.name}`, exact: true })).toHaveCount(0);
    await grid.getByRole('button', { name: `View ${blue.name}`, exact: true }).click();
    const modal = page.locator('.pz-modal');
    await expect(modal).toContainText(blue.sku);
    if (scope === 'Instore') {
      await expect(modal.getByRole('button', { name: 'Add 1 to order', exact: true })).toBeEnabled();
      await modal.getByRole('textbox', { name: /Preferred colour/ }).fill('Blue only');
    }
    await expect(modal.getByRole('button', { name: 'Add 1 to order', exact: true })).toBeEnabled();
    await modal.getByRole('button', { name: 'Add 1 to order', exact: true }).click();
    await expect(modal.getByRole('button', { name: 'Added 1 ✓', exact: true })).toBeVisible();
    await modal.getByRole('button', { name: 'Close', exact: true }).click();
    await page.locator('[data-cart-trigger]').filter({ visible: true }).first().click();
    let basket = page.locator('.order-drawer').filter({ visible: true }).first();
    if (scope === 'Instore') await expect(basket).toContainText('Blue only');
    await expect(basket).toContainText(blue.name);
    await expect(basket.getByText('Saved to account', { exact: true })).toBeVisible();
    await page.reload();
    await page.locator('[data-cart-trigger]').filter({ visible: true }).first().click();
    basket = page.locator('.order-drawer').filter({ visible: true }).first();
    if (scope === 'Instore') await expect(basket).toContainText('Blue only');
    await expect(basket.getByRole('spinbutton', { name: new RegExp(`Quantity for ${blue.sku}`) })).toHaveValue('1');
    await expect(basket.getByRole('spinbutton', { name: `Quantity for ${catalogueProducts[0].sku}`, exact: true })).toHaveValue('2');
    if (scope === 'Instore') await expect(basket).toContainText('Blue only');
    expect(errors).toEqual([]);
    expect(safety.blockedRequests.filter(path => /send-order|product-request/.test(path))).toEqual([]);
  });
}
