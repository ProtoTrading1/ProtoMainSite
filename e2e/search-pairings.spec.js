import {instorePage} from '../lib/instore-page.mjs';
import { test, expect } from '@playwright/test';
import { installAccessibilityServices, signInCatalogue, catalogueProducts } from './helpers/accessibility-services.js';

for (const instore of [false,true]) test('search pairing ' + (instore?'Instore':'Main'), async ({page,context})=>{
  await installAccessibilityServices(context,{products:catalogueProducts.map(p=>({...p,stockSource:'positill_live',stockCheckedAt:new Date(Date.now()-90000).toISOString()}))});
  if(!instore) await context.route('**/api/stock*',route=>{
    const params=new URL(route.request().url()).searchParams;
    return route.fulfill({json:{sku:params.get('website_sku'),source_code:params.get('sku'),stock_source:'positill_live',qty:12,available_stock:12,checked_at:new Date().toISOString()}});
  });
  if(instore) {
    const catalogue=['CERAMIC BEADS','JUMP RINGS'].map((name,index)=>({...catalogueProducts[index],name,title:name,id:'instore-'+index,sku:'861280000'+index,code:'861280000'+index,isExtendedRange:true}));
    await context.route('**/api/extended-range*',route=>route.fulfill({json:{catalogue,...instorePage(catalogue,{query:new URL(route.request().url()).searchParams.get('q')||'',page:1,pageSize:24}),tiles:[]}}));
  }
  await signInCatalogue(page);
  await page.goto(instore?'/#/instore-products?q=ceramic+beads':'/#/?q=notebook');
  const strip=page.getByRole('complementary',{name:'You may also need'});
  const link=strip.getByRole('link',{name:instore?/JUMP RINGS/:/PENCILS/});
  await expect(link).toBeVisible({timeout:12000});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if (test.info().project.name.includes("mobile")) await link.tap(); else { await link.focus();
  await page.keyboard.press('Enter'); }
  await expect(page).toHaveURL(instore?/instore-products.*q=8612800001/:/q=E2E-PACK/);
  await expect(page.getByRole('heading',{name:instore?/JUMP RINGS/:/PENCILS/}).first()).toBeVisible();
});
