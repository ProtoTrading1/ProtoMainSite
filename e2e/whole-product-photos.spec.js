import { expect, test } from '@playwright/test';
import { catalogueProducts, installAccessibilityServices, signInCatalogue } from './helpers/accessibility-services.js';

async function checkImage(image, minimum) {
  await expect(image).toBeVisible();
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
  await expect(image).toHaveCSS('object-fit','contain');
  const gap = await image.evaluate(el => {
    const frame = el.closest('.pc-image-frame') || el;
    const style = getComputedStyle(frame);
    return Math.min(...[style.paddingLeft,style.paddingRight,style.paddingTop,style.paddingBottom].map(parseFloat));
  });
  expect(gap).toBeGreaterThanOrEqual(minimum);
}

test('Showroom and In-store keep the whole product inside its frame',async({page,context})=>{
  await installAccessibilityServices(context);
  const product={...catalogueProducts[0],isExtendedRange:true};
  await context.route('**/api/extended-range*',route=>route.fulfill({json:{
    products:[product],catalogue:[product],total:1,page:1,pageSize:24,
    tiles:[{label:'Jewellery',image:product.image,count:1}]
  }}));
  await signInCatalogue(page);
  await checkImage(page.locator('.pc-product-img').first(),10);
  await page.locator('.product-image-button').first().click();
  await checkImage(page.locator('.pz-main-image-img'),14);
  await page.keyboard.press('Escape');
  await page.goto('/#/instore-products');
  await checkImage(page.locator('.instore-tiles img').first(),4);
  await checkImage(page.locator('.instore-grid .pc-product-img').first(),10);
});

test('In-store suggestions preserve a tall image on the Showroom results page',async({page,context})=>{
  const product={id:'SYNTHETIC-HAIR',sku:'HAIR001',name:'Hair clip purple',price:15,stockQty:20,image:'/tall-photo.svg'};
  await context.route('**/tall-photo.svg',route=>route.fulfill({contentType:'image/svg+xml',
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="800"><rect width="100" height="800" fill="purple"/></svg>'}));
  await context.route('**/api/extended-range*',route=>route.fulfill({json:{products:[product],total:1,page:1,pageSize:24}}));
  await page.goto('/e2e/fixtures/combined-instore-search.html');
  const image=page.locator('.instore-result-image img').first();
  await checkImage(image,4);
  expect(await image.evaluate(el=>el.clientHeight<=el.parentElement.clientHeight && el.clientWidth<=el.parentElement.clientWidth)).toBe(true);
});
