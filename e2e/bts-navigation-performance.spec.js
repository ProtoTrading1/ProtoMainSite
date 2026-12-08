import {test,expect} from '@playwright/test';
import {catalogueProducts,installAccessibilityServices,signInCatalogue} from './helpers/accessibility-services.js';
import {fulfillStockFixture} from './helpers/live-stock-fixture.js';
const make=(id,name,category,extra={})=>({...catalogueProducts[0],id,sku:id,code:id,barcode:id,name,title:name,schoolCollection:{ready:true,category,booksEligible:true},categoryPath:['Stationery'],...extra});
const school=[make('TEST-COLLEGE','Synthetic college exercise book A4 72 pages','books'),make('TEST-NATURE','Synthetic nature study book A4 72 pages','books'),make('TEST-GLUE','Synthetic glue stick 36g','glue'),...Array.from({length:197},(_,i)=>make(`TEST-ART-${i}`,`Synthetic paint brush ${i}`,'art'))];
const ordinary=Array.from({length:7679},(_,i)=>({...catalogueProducts[0],id:`ORDINARY-${i}`,sku:`ORDINARY-${i}`,barcode:`ORDINARY-${i}`,code:`ORDINARY-${i}`,name:`Synthetic office stock ${i}`,schoolCollection:{ready:true,excluded:true}}));
async function enter(page){
 const tip=page.getByRole('button',{name:'Dismiss search tip'});if(await tip.isVisible())await tip.click();
 if(page.viewportSize().width<901){await page.getByRole('navigation',{name:'Mobile navigation'}).getByRole('button',{name:'Categories',exact:true}).click();await page.getByRole('dialog',{name:'Browse categories'}).getByRole('button',{name:'Back to School',exact:true}).click();}
 else await page.locator('.header-nav').getByRole('button',{name:'Back to School',exact:true}).click();
}
test('large catalogue category switches clear committed and pending search, coalesce expiry and retain latest category',async({page,context})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.clock.install();
 await installAccessibilityServices(context,{products:[...ordinary,...school]});
 await context.route('**/api/featured-products',route=>route.fulfill({json:{items:school.slice(0,3).map(({sku})=>({sku}))}}));
 await context.route('**/api/taxonomy',route=>route.fulfill({json:{categories:[{id:'stationery',label:'Stationery',children:[]}]}}));
 let full=0,scoped=0,delayNext=false,release;
 await context.route('**/api/products**',async route=>{
  const url=new URL(route.request().url());if(url.searchParams.get('collection')==='back-to-school'){
   scoped++;if(delayNext){delayNext=false;await new Promise(resolve=>{release=resolve;});}await fulfillStockFixture(route,school);
  }else{full++;const requested=url.searchParams.get('skus')?.split(',');await fulfillStockFixture(route,requested?[...ordinary,...school].filter(row=>requested.includes(row.sku)):[...ordinary,...school]);}
 });
 await signInCatalogue(page);await enter(page);
 const nav=page.getByRole('navigation',{name:'School supply categories'}),grid=page.locator('.catalog-page');
 await nav.getByRole('button',{name:'Books',exact:true}).click();await expect(grid.getByText(school[0].name,{exact:true})).toBeVisible();
 await page.goto('/#/stationery?collection=back-to-school&schoolCategory=books&q=college');await expect(grid.getByText(school[0].name,{exact:true})).toBeVisible();
 await nav.getByRole('button',{name:'Glue & adhesives',exact:true}).click();await expect(page).not.toHaveURL(/(?:[?&])q=/);await expect(page).not.toHaveURL(/#\/stationery/);await expect(grid.getByText(school[2].name,{exact:true})).toBeVisible();
 await nav.getByRole('button',{name:'Books',exact:true}).click();await page.goto('/#/stationery?collection=back-to-school&schoolCategory=books&q=college');
 await page.getByRole('navigation',{name:'Book types'}).getByRole('button',{name:'Nature study books',exact:true}).click();await expect(page).not.toHaveURL(/(?:[?&])q=/);await expect(page).not.toHaveURL(/#\/stationery/);await expect(grid.getByText(school[1].name,{exact:true})).toBeVisible();
 if(page.viewportSize().width>=901){
  const input=page.getByRole('combobox',{name:'Search by product name, SKU or barcode'});await input.fill('obsolete draft');await nav.getByRole('button',{name:'Glue & adhesives',exact:true}).click();await page.clock.fastForward(600);await expect(input).toHaveValue('');await expect(page).not.toHaveURL(/q=/);await expect(grid.getByText(school[2].name,{exact:true})).toBeVisible();
 }
 const fullBefore=full,scopedBefore=scoped;
 await page.clock.fastForward(31000);delayNext=true;
 await nav.getByRole('button',{name:'Books',exact:true}).click();await expect.poll(()=>scoped).toBe(scopedBefore+1);
 await nav.getByRole('button',{name:'Art supplies',exact:true}).click();await nav.getByRole('button',{name:'Glue & adhesives',exact:true}).click();
 release();await expect(grid.getByText(school[2].name,{exact:true})).toBeVisible();await expect(nav.getByRole('button',{name:'Glue & adhesives',exact:true})).toHaveAttribute('aria-pressed','true');
 expect(scoped).toBe(scopedBefore+1);expect(full).toBe(fullBefore);await expect(grid.getByText(school[0].name,{exact:true})).toHaveCount(0);expect(errors).toEqual([]);
});
