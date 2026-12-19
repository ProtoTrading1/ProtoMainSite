import { test, expect } from '@playwright/test';
import { installAccessibilityServices, signInCatalogue, catalogueProducts } from './helpers/accessibility-services.js';
import { instorePage } from '../lib/instore-page.mjs';

for (const instore of [false,true]) test('catalogue-wide suggestions '+(instore?'In-store':'Showroom'), async ({page,context})=>{
  const products = ['TRAVEL MUG','SPARE MUG LID','BLUE STAPLER'].map((name,i)=>({
    ...catalogueProducts[i], name, title:name, id:'T'+i, code:'T'+i, sku:'T'+i, barcode:'B'+i,
    stockSource:'positill_live',stockCheckedAt:new Date().toISOString(),isExtendedRange:instore
  }));
  await installAccessibilityServices(context,{products:instore?catalogueProducts:products});
  if (instore) await context.route('**/api/extended-range*',route=>route.fulfill({json:{
    catalogue:products,...instorePage(products,{query:new URL(route.request().url()).searchParams.get('q')||'',page:1,pageSize:24}),tiles:[]
  }}));
  await signInCatalogue(page);
  await page.goto(instore?'/#/instore-products?q=travel+mug':'/#/?q=travel+mug');
  const strip=page.getByRole('complementary',{name:'Related products'});
  const link=strip.getByRole('link',{name:/SPARE MUG LID/});
  await expect(link).toBeVisible({timeout:10000});
  await expect(strip.getByRole('link')).toHaveCount(1);
  await expect(page.getByRole('heading',{name:'TRAVEL MUG'}).first()).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if (test.info().project.name.includes('mobile')) await link.tap();
  else await link.press('Enter');
  await expect(page).toHaveURL(instore?/instore-products.*q=T1/:/q=T1/);
  await expect(page.getByRole('heading',{name:/SPARE MUG LID/}).first()).toBeVisible();
});
