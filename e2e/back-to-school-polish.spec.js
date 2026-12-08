import process from 'node:process';
import {Buffer} from 'node:buffer';
import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {catalogueProducts,installAccessibilityServices,signInCatalogue} from './helpers/accessibility-services.js';
import {fixtureStockBody} from './helpers/live-stock-fixture.js';
const make=(id,name,extra={})=>({...catalogueProducts[0],id,sku:id,code:id,barcode:id,name,title:name,image:'/polish-synthetic.svg',schoolCollection:{ready:true},categoryPath:['Stationery'],...extra});
const rows=[make('BOOK-TEST','A4 COLLEGE UNRULED EXERCISE BOOK | 72 PAGES | PACK OF 20',{unitsOfIssue:'20PC'}),make('GLUE-TEST','MOTARRO GLUE STICK | 36g'),make('NEW-TEST','JUST ADDED NOTEBOOK',{isNew:true}),make('UNKNOWN-TEST','Synthetic long description display file with an intentionally long recorded selling unit for wrapping',{unitsOfIssue:'PACK OF 100 DOCUMENT POCKETS',stockQty:null,stockOnHand:null,stockSource:'unavailable',stockCheckedAt:null,minQty:2}),make('MISSING-TEST','Synthetic glue stick with missing selling unit',{unitsOfIssue:'',stockQty:null,stockOnHand:null,stockSource:'unavailable',stockCheckedAt:null})];
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="360" height="300"><rect width="360" height="300" fill="#fffaf0"/><rect x="100" y="40" width="160" height="190" rx="8" fill="#7f1d1d"/><path d="M125 40V230M145 85H230M145 110H230M145 135H210" stroke="#e8bd6a" stroke-width="5"/><text x="180" y="268" text-anchor="middle" fill="#7f1d1d" font-family="sans-serif" font-size="14">SYNTHETIC TEST ITEM</text></svg>';
async function setup(context,metrics){
 await context.addInitScript(()=>localStorage.setItem('proto_search_tip_dismissed_v1','true'));
 await installAccessibilityServices(context,{products:rows});
 await context.route('**/polish-synthetic.svg',route=>{metrics.thumbnailRequests++;return route.fulfill({contentType:'image/svg+xml',body:svg});});
 await context.route('**/api/stock?**',async route=>{if(['UNKNOWN-TEST','MISSING-TEST'].includes(new URL(route.request().url()).searchParams.get('sku')))return route.fulfill({status:503,json:{error:'Synthetic stock outage'}});return route.fallback();});
 await context.route('**/api/products**',async route=>{const body=await fixtureStockBody(route,rows);metrics.requests.push({scope:new URL(route.request().url()).searchParams.get('collection')||'ordinary',bytes:Buffer.byteLength(JSON.stringify(body))});return route.fulfill({json:body});});
}
async function enter(page){
 if(page.viewportSize().width<901){await page.getByRole('navigation',{name:'Mobile navigation'}).getByRole('button',{name:'Categories',exact:true}).click();await page.getByRole('dialog',{name:'Browse categories'}).getByRole('button',{name:'Back to School',exact:true}).click();}
 else await page.locator('.header-nav').getByRole('button',{name:'Back to School',exact:true}).click();
 await expect(page.locator('.catalog-page--school .product-card').first()).toBeVisible();
}
test('same-signature reset cancels pending search and clearer empty actions preserve the scope',async({page,context})=>{
 const metrics={requests:[],thumbnailRequests:0};await setup(context,metrics);await page.clock.install();await signInCatalogue(page);await enter(page);
 await expect.poll(()=>metrics.requests.filter(r=>r.scope==='back-to-school').length).toBe(1);
 const initial=metrics.requests.filter(r=>r.scope==='back-to-school').length;
 const card=page.locator('.product-card').filter({hasText:'GLUE-TEST'});await card.getByRole('button',{name:'Increase quantity from 1',exact:true}).click();await expect(card.getByRole('spinbutton',{name:'Quantity',exact:true})).toHaveValue('2');await card.getByRole('button',{name:'Decrease quantity from 2',exact:true}).click();await expect(card.getByRole('spinbutton',{name:'Quantity',exact:true})).toHaveValue('1');
 const firstType=page.getByRole('navigation',{name:'School supply categories'}).getByRole('button',{name:'All school supplies',exact:true});await firstType.focus();await page.keyboard.press('Tab');await expect(page.getByRole('navigation',{name:'School supply categories'}).getByRole('button',{name:'Books',exact:true})).toBeFocused();expect(await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle)).toBe('solid');
 if(page.viewportSize().width>=901){const input=page.getByRole('combobox',{name:'Search by product name, SKU or barcode'});await input.fill('pending obsolete query');await page.getByRole('button',{name:'Reset school filters',exact:true}).click();await page.clock.fastForward(600);await expect(input).toHaveValue('');await expect(page).not.toHaveURL(/q=/);expect(metrics.requests.filter(r=>r.scope==='back-to-school').length).toBe(initial);}
 await page.goto('/#/?collection=back-to-school&q=unmatched');await expect(page.getByRole('heading',{name:'No school supplies match your search.'})).toBeVisible();await page.locator('.school-empty-state').getByRole('button',{name:'Clear search',exact:true}).click();await expect(page).not.toHaveURL(/q=/);await expect(page.locator('.catalog-page--school .product-card').first()).toBeVisible();
 await page.getByRole('navigation',{name:'School supply categories'}).getByRole('button',{name:'Rulers & measuring',exact:true}).click();await expect(page.getByRole('heading',{name:'No confirmed stock in this selection.'})).toBeVisible();await page.getByRole('button',{name:'View unavailable or unverified items',exact:true}).click();await expect(page.getByRole('heading',{name:'No unavailable or unverified items in this selection.'})).toBeVisible();await page.getByRole('button',{name:'View confirmed stock',exact:true}).click();await expect(page.getByRole('heading',{name:'No confirmed stock in this selection.'})).toBeVisible();
});
test('batched synthetic desktop/mobile visual and accessibility measurements',async({page,context},testInfo)=>{
 test.skip(testInfo.project.name!=='desktop-chromium','One batched inspection includes desktop and mobile.');
 const metrics={synthetic:true,requests:[],thumbnailRequests:0,viewports:[]};await setup(context,metrics);await signInCatalogue(page);await enter(page);
 await page.evaluate(()=>{const p=document.createElement('p');p.dataset.syntheticPreview='true';p.textContent='DESIGN PREVIEW · SYNTHETIC SAMPLE DATA';p.style.cssText='font:700 12px/1.5 system-ui;color:#7f1d1d;margin:0 0 12px';document.querySelector('.catalog-page').prepend(p);});
 for(const width of [1440,390,320,844]){
  await page.setViewportSize({width,height:width===1440?1000:844});
  const nav=page.getByRole('navigation',{name:'School supply categories'});await nav.getByRole('button',{name:'All school supplies',exact:true}).focus();
  metrics.viewports.push(await page.evaluate(()=>{const nav=document.querySelector('.school-collection'),card=document.querySelector('.product-card');return {width:innerWidth,pageOverflow:document.documentElement.scrollWidth>innerWidth,panelHeight:nav.getBoundingClientRect().height,firstCardY:card.getBoundingClientRect().top+scrollY,buttons:[...nav.querySelectorAll('button')].map(b=>({label:b.textContent,height:b.getBoundingClientRect().height,width:b.getBoundingClientRect().width})),focusedOutline:getComputedStyle(document.activeElement).outlineStyle,cardUnitFont:getComputedStyle(document.querySelector('.pc-order-quantity')).fontSize};}));
  expect(metrics.viewports.at(-1).pageOverflow).toBe(false);expect(metrics.viewports.at(-1).buttons.every(b=>b.height>=44&&b.width>=44)).toBe(true);
  if(!process.env.PROTO_POLISH_METRICS_ONLY && [1440,390].includes(width))await page.screenshot({path:testInfo.outputPath(`after-${width===1440?'desktop':'mobile'}.png`),fullPage:true});
 }
 await page.setViewportSize({width:1280,height:1000});await page.evaluate(()=>{document.documentElement.style.zoom='2';});
 metrics.zoom200=await page.evaluate(()=>({pageOverflow:document.documentElement.scrollWidth>innerWidth,schoolOverflow:document.querySelector('.school-collection').scrollWidth>document.querySelector('.school-collection').clientWidth}));expect(metrics.zoom200.schoolOverflow).toBe(false);await page.evaluate(()=>{document.documentElement.style.zoom='';});await page.setViewportSize({width:390,height:844});
 await page.getByRole('combobox',{name:'Availability',exact:true}).selectOption('needs-checking');await expect(page.locator('.product-card')).toHaveCount(2);await expect(page.locator('.product-card').filter({hasText:'missing selling unit'})).toContainText('Sold as: Unit not specified');await expect(page.locator('.product-card').filter({hasText:'missing selling unit'}).locator('.pc-price-vat')).not.toContainText('per item');metrics.unknownUnit=await page.locator('.pc-order-quantity').first().evaluate(el=>({font:getComputedStyle(el).fontSize,color:getComputedStyle(el).color,width:el.getBoundingClientRect().width,parentWidth:el.parentElement.getBoundingClientRect().width,opacity:getComputedStyle(el.parentElement).opacity}));if(!process.env.PROTO_POLISH_METRICS_ONLY)await page.screenshot({path:testInfo.outputPath('after-needs-checking.png'),fullPage:true});
 await writeFile(testInfo.outputPath('polish-metrics.json'),JSON.stringify(metrics,null,2));
});
