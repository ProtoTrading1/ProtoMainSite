import { test, expect } from '@playwright/test';
import { ACCOUNT_ID, installAccessibilityServices, signInCatalogue, catalogueProducts } from './helpers/accessibility-services.js';
import { instorePage } from '../lib/instore-page.mjs';

for (const instore of [false,true]) test('previous purchase ranks second accessory first ' + (instore?'In-store':'Main'), async ({page,context})=>{
  const products = ['NOTEBOOK', 'GOLD PENCILS', 'SILVER PENCILS'].map((name,i)=>({
    ...catalogueProducts[i], name, title:name, id:'P'+i, code:'P'+i, sku:'P'+i, barcode:'B'+i,
    stockSource:'positill_live',stockCheckedAt:new Date().toISOString(),isExtendedRange:instore
  }));
  await installAccessibilityServices(context,{products:instore?catalogueProducts:products,
    lastOrder:{customer_id:ACCOUNT_ID,status:'completed',items:[{productId:'P2',code:'B2',qty:1}],created_at:new Date().toISOString()}});
  if (instore) await context.route('**/api/extended-range*',route=>route.fulfill({json:{
    catalogue:products,...instorePage(products,{query:new URL(route.request().url()).searchParams.get('q')||'',page:1,pageSize:24}),tiles:[]
  }}));
  let release, started;
  const pending = new Promise(resolve => { release = resolve; });
  const reading = new Promise(resolve => { started = resolve; });
  await context.route('**/mock-supabase/rest/v1/orders*', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has('status')) {
      started();
      await pending;
    }
    await route.fallback();
  });
  await signInCatalogue(page);
  await page.goto(instore?'/#/instore-products?q=notebook':'/#/?q=notebook');
  const strip=page.getByRole('complementary',{name:'You may also need'});
  await reading;
  try {
    await expect(page.getByRole('heading',{name:'NOTEBOOK',exact:true}).first()).toBeVisible();
    await expect(strip).toHaveCount(0);
  } finally { release(); }
  await expect(strip.getByRole('link',{name:/SILVER PENCILS/})).toHaveAttribute('href',/q=P2$/);
  await expect(strip.getByRole('link',{name:/GOLD PENCILS/})).toHaveCount(0);
});

for (const signal of ['view','search']) test(signal + ' affects a subsequent Showroom search', async ({page,context})=>{
  const products = ['NOTEBOOK','GOLD PENCILS','SILVER PENCILS'].map((name,i)=>({
    ...catalogueProducts[i], name, title:name, id:'P'+i, code:'P'+i, sku:'P'+i, barcode:'B'+i,
    stockSource:'positill_live',stockCheckedAt:new Date().toISOString()
  }));
  await installAccessibilityServices(context,{products});
  await signInCatalogue(page);
  if (signal === 'view') {
    await page.getByRole('button',{name:'SILVER PENCILS',exact:true}).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
  } else {
    await page.goto('/#/?q=silver+pencils');
    await expect(page.getByRole('heading',{name:/SILVER PENCILS/}).first()).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('proto_pairings_v1:')))).toBeTruthy();
  }
  await page.goto('/#/?q=notebook');
  await page.reload();
  const strip=page.getByRole('complementary',{name:'You may also need'});
  await expect(strip.getByRole('link',{name:/SILVER PENCILS/})).toHaveAttribute('href',/q=P2$/);
});
