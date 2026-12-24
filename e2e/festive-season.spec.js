import { expect, test } from '@playwright/test';
import { catalogueProducts, installAccessibilityServices, signInCatalogue } from './helpers/accessibility-services.js';
import { isFestiveSeason } from '../src/lib/festiveSeason.js';

test.skip(!isFestiveSeason(), 'The festive look has ended.');

test('the festive banner tops the catalogue and the cards still sell', async ({ context, page }) => {
  await installAccessibilityServices(context);
  await signInCatalogue(page);

  const banner = page.getByRole('region', { name: 'Stocked for the festive season' });
  await expect(banner).toBeVisible();
  const card = page.locator('.product-card').filter({ hasText: catalogueProducts[2].name });
  expect((await banner.boundingBox()).y).toBeLessThan((await card.boundingBox()).y);

  await expect(card.locator('.pc-price-amount')).toHaveText('R24.00');
  await expect(card.locator('.pc-orderability')).toBeVisible();
  await card.getByRole('button', { name: /Increase quantity/ }).click();
  await expect(card.getByRole('spinbutton', { name: 'Quantity' })).toHaveValue('2');
  await card.getByRole('button', { name: 'Add to Cart' }).click();
  await expect(card.locator('.pc-in-order')).toHaveText('In Your Order: 2');
  await expect(page.locator('body')).not.toContainText(/merry/i);

  // The page must not scroll sideways, and a search goes straight to results.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.goto('/#/?q=pencils');
  await expect(card).toBeVisible();
  await expect(banner).toBeHidden();
});
