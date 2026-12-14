import { expect, test } from '@playwright/test';
import { catalogueProducts, installAccessibilityServices, signInCatalogue } from './helpers/accessibility-services.js';

test('home warms only the leading Just Added thumbnails before opening the collection', async ({ page, context }) => {
  const products = Array.from({ length: 75 }, (_, i) => {
    const sku = 'TEST-' + String(i).padStart(3, '0');
    return { ...catalogueProducts[0], id: sku, code: sku, sku, barcode: sku,
      title: sku, name: sku, image: '/bag_black.png?arrival=' + i,
      isNew: i > 0, createdAt: new Date(Date.UTC(2026, 1, 1, 0, i)).toISOString() };
  });
  await installAccessibilityServices(context, { products });
  await context.route('**/api/featured-products', route => route.fulfill({ json: { items: [{ sku: products[0].sku }] } }));
  const arrivals = new Set();
  page.on('request', request => {
    const id = new URL(request.url()).searchParams.get('arrival');
    if (id && id !== '0') arrivals.add(Number(id));
  });
  await signInCatalogue(page);
  await expect.poll(() => [...arrivals].sort((a,b) => b-a).slice(0, 8), { timeout: 4000 }).toEqual([74,73,72,71,70,69]);
  const tip = page.getByRole('button', { name: 'Dismiss search tip' });
  if (await tip.isVisible()) await tip.click();
  if (page.viewportSize().width < 901) {
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Categories', exact: true }).click();
    await page.getByRole('dialog', { name: 'Browse categories' }).getByRole('button', { name: 'Just Added', exact: true }).click();
  } else {
    await page.locator('.header-nav').getByRole('button', { name: 'Just Added', exact: true }).click();
  }
  const photos = page.locator('.catalog-page .pc-product-img');
  await expect(photos.first()).toHaveAttribute('src', /arrival=74$/);
  await expect.poll(() => photos.first().evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  await expect(photos.nth(6)).toHaveAttribute('loading','lazy');
  await photos.nth(59).scrollIntoViewIfNeeded();
  await expect.poll(() => photos.nth(59).evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
});
