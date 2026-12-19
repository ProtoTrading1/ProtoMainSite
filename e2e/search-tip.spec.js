import { test, expect } from '@playwright/test';
import { installAccessibilityServices, signInCatalogue } from './helpers/accessibility-services.js';

const tip = (page) => page.getByRole('region', { name: 'Find more with Proto search' });
async function start(page, context) {
  await installAccessibilityServices(context);
  await page.clock.install();
  await signInCatalogue(page);
  await page.clock.fastForward(6000);
  await expect(tip(page)).toHaveCount(0);
}

test('no automatic search tip or reminder on arrival or reload', async ({page,context})=>{
  await start(page,context);
  await page.clock.fastForward(240000);
  await expect(tip(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.product-card').first()).toBeVisible();
  await page.clock.fastForward(6000);
  await expect(tip(page)).toHaveCount(0);
});

test('basket use prevents a reminder without changing its contents', async ({ page, context }) => {
  await start(page, context);
  const cart = page.locator('[data-cart-trigger]').filter({ visible: true });
  await cart.click();
  await expect(tip(page)).toHaveCount(0);
  await page.clock.fastForward(300000);
  await expect(tip(page)).toHaveCount(0);
  await expect(page.locator('.cart-item')).toHaveCount(0);
});

test('scrolling never brings back a search reminder', async ({ page, context }) => {
  await start(page, context);
  if (test.info().project.name.includes('mobile')) await page.evaluate(() => window.scrollBy(0, 200));
  else await page.locator('.content-area').evaluate((element) => { element.scrollTop = 100; });
  await expect(tip(page)).toHaveCount(0);
  await page.clock.fastForward(300000);
  await expect(tip(page)).toHaveCount(0);
});

test('no search reminder follows an unrelated dialog', async ({ page, context }) => {
  test.skip(test.info().project.name.includes('mobile'), 'About Us is a desktop navigation control.');
  await start(page, context);
  await page.clock.fastForward(13000);
  await page.getByRole('button', { name: 'About Us', exact: true }).click();
  await page.clock.fastForward(300000);
  await expect(tip(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(tip(page)).toHaveCount(0);
});

test('Instore never prompts on a fresh visit', async ({ page, context }) => {
  await start(page, context);
  await page.goto('/#/instore-products');
  await page.clock.fastForward(300000);
  await expect(tip(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('searchbox',{name:'Search Instore Products'})).toBeVisible();
  await page.clock.fastForward(300000);
  await expect(tip(page)).toHaveCount(0);
});

test('Header search focuses the correct desktop or mobile input and cancels reminders', async ({ page, context }) => {
  await start(page, context);
  if (test.info().project.name.includes('mobile')) await page.getByRole('navigation',{name:'Mobile navigation'}).getByRole('button',{name:'Search',exact:true}).click();
  else await page.getByRole('combobox',{name:'Search by product name, SKU or barcode'}).click();
  const input = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' }).filter({ visible: true });
  await expect(input).toBeFocused();
  await page.clock.fastForward(300000);
  await expect(tip(page)).toHaveCount(0);
});

test('using search suppresses reminders even after clearing the query', async ({ page, context }) => {
  await start(page, context);
  if (test.info().project.name.includes('mobile')) await page.getByRole('button', { name: 'Search', exact: true }).first().click();
  const input = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' }).filter({ visible: true });
  await input.fill('craft');
  await input.press('Enter');
  await expect(tip(page)).toHaveCount(0);
  await page.clock.fastForward(300000);
  await expect(tip(page)).toHaveCount(0);
});

test('opening a product or using the basket cancels reminders', async ({ page, context }) => {
  await start(page, context);
  await page.locator('.product-card').first().getByRole('button', { name: /^View / }).click();
  await expect(page.locator('.pz-modal')).toBeVisible();
  await expect(tip(page)).toHaveCount(0);
  await page.clock.fastForward(300000);
  await expect(tip(page)).toHaveCount(0);
});
