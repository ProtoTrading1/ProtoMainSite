import { expect, test } from '@playwright/test';
import { installAccessibilityServices, signInCatalogue } from './helpers/accessibility-services.js';

// Real product photos from public/product-images with made-up prices and stock.
const item = (sku, name, price, stock, extra = {}) => ({
  id: sku, sku, code: sku, barcode: sku, name, title: name, price, unitsOfIssue: 'Each', image: `/product-images/${sku}.webp`,
  stockOnHand: stock, stockQty: stock, inStock: stock > 0, minQty: 1, categoryLabel: 'Stationery', categoryPath: [], ...extra,
});
const products = [
  item('MA040-2', 'MAGNETIC LETTERS | 26 PIECES', 34.5, 120),
  item('MC008-10', 'BALLPOINT PENS | ASSORTED | PACK OF 6', 22, 340),
  item('MA006-1', 'THUMBTACKS | GOLD | 100 PIECES', 12.9, 8),
  item('MC024', 'FINELINER SET | 12 COLOURS', 58, 96),
  item('MB001-2', 'DIDACTIC ELECTRIC FAN KIT', 74.5, 0),
  item('MA002-6', 'PAPERCLIPS | COLOURED | 25 PIECES', 9.95, 410),
  item('MC009-7', 'BALLPOINT PENS | BLACK | BOX', 86, 55),
  item('MA014-2', 'KEY TAGS | ASSORTED | 5 PIECES', 14.5, 230),
  item('MA001-1', 'WOODEN PEGS | 20 PIECES', 11.5, 175),
];

test('pictures', async ({ context, page }, info) => {
  const phone = info.project.name.startsWith('mobile');
  const at = (name) => `festive-pictures/${phone ? 'phone' : 'desktop'}-${name}.png`;
  await installAccessibilityServices(context, { products, specials: [{ productId: 'MC024', mode: 'percent', value: 10 }] });
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.continue());
  if (!phone) await page.setViewportSize({ width: 1440, height: 900 });
  await signInCatalogue(page);
  await page.locator('.customer-journey-prompt button[aria-label*="ismiss"], .customer-journey-prompt button[aria-label*="lose"]').first().click({ timeout: 8000 }).catch(() => {});
  await page.mouse.move(5, 500);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(2500);
  await page.screenshot({ path: at('top') });
  await page.locator('.festive-banner').screenshot({ path: at('banner') });
  const cards = page.locator('.product-card');
  await cards.nth(0).scrollIntoViewIfNeeded();
  if (phone) {
    await cards.nth(0).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70));
    await page.waitForTimeout(800);
    await page.screenshot({ path: at('cards') });
  } else {
    await page.setViewportSize({ width: 1440, height: 2100 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: at('cards') });
    for (const width of [1000, 1200, 1920]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.waitForTimeout(500);
      await page.screenshot({ path: at(`w${width}`) });
    }
  }
  if (phone) {
    await page.setViewportSize({ width: 360, height: 760 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(500);
    await page.screenshot({ path: at('w360') });
  }
  const text = await page.evaluate(() => document.documentElement.outerHTML);
  expect(text).not.toMatch(/merry/i);
});
