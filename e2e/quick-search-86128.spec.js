import { expect, test } from '@playwright/test';
import { installAccessibilityServices, signInCatalogue } from './helpers/accessibility-services.js';

test('quick search exposes In-store prefix matches and opens the exact channel', async ({ page, context }) => {
  await installAccessibilityServices(context);
  const products = [
    { id: 'instore-8612800138', sku: '8612800138', code: '8612800138', name: 'Synthetic ceramic bead', price: 12, stockQty: 5 },
    { id: 'instore-8612800141', sku: '8612800141', code: '8612800141', name: 'Synthetic glass bead', price: 14, stockQty: 8 },
  ];
  await context.route('**/api/extended-range*', route => {
    const q = new URL(route.request().url()).searchParams.get('q') || '';
    const matches = q === '86128' ? products : products.filter(p => p.sku === q);
    return route.fulfill({ json: { products: matches, total: matches.length, page: 1, pageSize: 24, tiles: [] } });
  });
  await signInCatalogue(page);
  const search = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  if (!await search.isVisible()) {
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  }
  await search.fill('86128');
  await expect(page.getByText('Instore products · 2 matches')).toBeVisible();
  await expect(page.getByRole('option').filter({ hasText: 'Synthetic ceramic bead' })).toBeVisible();
  await expect(page.getByText('No quick matches for', { exact: false })).toHaveCount(0);
  await page.getByRole('option').filter({ hasText: 'Synthetic ceramic bead' }).click();
  await expect(page).toHaveURL(/instore-products.*q=8612800138/);
});
