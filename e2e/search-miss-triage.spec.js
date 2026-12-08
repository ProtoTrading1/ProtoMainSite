import { expect, test } from '@playwright/test';
import { catalogueProducts, installAccessibilityServices, signInCatalogue } from './helpers/accessibility-services.js';
import { searchMissProducts } from '../tests/fixtures/search-miss-products.mjs';
import { instorePage } from '../lib/instore-page.mjs';
import { fuzzyFilter } from '../src/lib/fuzzySearch.js';
import { fulfillStockFixture } from './helpers/live-stock-fixture.js';

test('signed-in search entry replays wording and exact codes in the same collection without changing the basket', async ({ page, context, isMobile }) => {
  const writes = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const safety = await installAccessibilityServices(context, { products: [...searchMissProducts.main, ...catalogueProducts], cartItems: [{ product: catalogueProducts[0], qty: 2 }] });
  await context.routeWebSocket('**/*', socket => socket.close());
  // The production identifier endpoint narrows its response server-side;
  // the generic fixture intentionally serves the full list for browse calls.
  await context.route('**/api/products*', route => {
    const identifier = new URL(route.request().url()).searchParams.get('identifier');
    return identifier ? fulfillStockFixture(route, fuzzyFilter([...searchMissProducts.main, ...catalogueProducts], identifier)) : route.fallback();
  });
  await context.route('**/api/account-cart', async route => {
    if (route.request().method() !== 'GET') writes.push(route.request().postDataJSON());
    await route.fallback();
  });
  await context.route('**/api/extended-range*', route => {
    const params = new URL(route.request().url()).searchParams;
    const view = instorePage(searchMissProducts.instore, { query: params.get('q') || '', page: 1 });
    return route.fulfill({ json: { ...view, catalogue: searchMissProducts.instore, page: 1, pageSize: 24, tiles: [] } });
  });
  await signInCatalogue(page);
  const input = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  const mainCases = [
    ['plastic sleeves', ['MQ005-10', 'MQ005-100']], ['clear sleeves', ['MQ005-10', 'MQ005-100']],
    ['MQ005-10', ['MQ005-10']], ['MQ005-100', ['MQ005-100']],
    ['Zulu necklace', ['NEC-ZBC1-MC']], ['ZBC1', ['NEC-ZBC1-MC']], ['NEC-ZBC1-MC', ['NEC-ZBC1-MC']],
  ];
  for (const [query, skus] of mainCases) {
    if (isMobile && !await input.isVisible()) await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
    await input.fill(query);
    await input.press('Enter');
    await expect.poll(() => new URLSearchParams(page.url().split('?')[1]).get('q')).toBe(query);
    const cards = page.locator('.catalog-page .product-card');
    await expect(cards).toHaveCount(skus.length);
    for (const sku of skus) await expect(cards.getByRole('button', { name: `View ${searchMissProducts.main.find(p => p.sku === sku).name}`, exact: true })).toBeVisible();
  }
  // Enter through the main search, then use the visible Instore handoff.
  if (isMobile && !await input.isVisible()) await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  await input.fill('wooden photo frames');
  await input.press('Enter');
  const panel = page.getByRole('region', { name: 'More matching products across Proto' });
  await expect(panel).toContainText('1 additional Instore');
  await panel.getByRole('button', { name: /See all 1 Instore/ }).click();
  for (const query of ['wooden photo frame', 'wooden photo frames', '8620200108']) {
    await page.locator('#instore-search').fill(query);
    await page.locator('#instore-search').press('Enter');
    await expect(page.locator('.instore-grid .product-card')).toHaveCount(1);
    await expect(page.locator('.instore-grid')).toContainText('8620200108');
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(writes.filter(body => body.mode === 'save')).toEqual([]);
  await page.locator('[data-cart-trigger]').filter({ visible: true }).first().click();
  await expect(page.locator('.order-drawer').filter({ visible: true }).getByRole('spinbutton', { name: `Quantity for ${catalogueProducts[0].sku}`, exact: true })).toHaveValue('2');
  expect(errors).toEqual([]);
  expect(safety.blockedRequests.filter(path => /send-order|product-request/.test(path))).toEqual([]);
});
