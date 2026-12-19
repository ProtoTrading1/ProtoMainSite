import { test, expect } from '@playwright/test';
import { catalogueProducts, installAccessibilityServices, signInCatalogue } from './helpers/accessibility-services.js';
import { instorePage } from '../lib/instore-page.mjs';
for(const scope of ['Showroom','Instore'])test(scope+' counts',async({page,context})=>{
  const rows=['SLEEVES 9x11cm 100 PCS','WRONG SIZE 9x11.5cm 100 PCS','WRONG COUNT 9x11cm 1000PCS'].map((name,i)=>({...catalogueProducts[0],sku:'DEMO'+i,code:'DEMO'+i,id:'DEMO'+i,barcode:'DEMO'+i,name,title:name,isExtendedRange:scope==='Instore'}));
  await installAccessibilityServices(context,{products:scope==='Showroom'?rows:catalogueProducts});
  if(scope==='Instore')await context.route('**/api/extended-range*',r=>{
    const {products,total}=instorePage(rows,{query:new URL(r.request().url()).searchParams.get('q')||''});
    return r.fulfill({json:{products,total,catalogue:rows,page:1,pageSize:24,tiles:[]}});
  });
  await signInCatalogue(page);
  if(scope==='Instore')await page.goto('/#/instore-products');
  const input=scope==='Instore'?page.locator('#instore-search'):page.getByRole('combobox',{name:'Search by product name, SKU or barcode'});
  if(!await input.isVisible()&&scope==='Showroom')await page.getByRole('navigation',{name:'Mobile navigation'}).getByRole('button',{name:'Search',exact:true}).click();
  await input.fill('9 X 11cm 100pcs');
  await input.press('Enter');
  await expect.poll(()=>new URLSearchParams(page.url().split('?')[1]).get('q')).toBe('9 X 11cm 100pcs');
  const grid=page.locator(scope==='Instore'?'.instore':'.catalog-page');
  await expect(grid.getByRole('button',{name:'View '+rows[0].name,exact:true})).toBeVisible();
  await expect(grid.getByRole('button',{name:/View WRONG/})).toHaveCount(0);
});
