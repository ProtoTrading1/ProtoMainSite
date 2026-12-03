import {test,expect} from '@playwright/test';
import {CLAY_COLOURS,withClayGroup} from '../lib/clay-colour-group.mjs';
import {installAccessibilityServices,signInCatalogue} from './helpers/accessibility-services.js';
const groups=withClayGroup(null);
const products=CLAY_COLOURS.map(([sku,label],index)=>({id:sku,sku,code:sku,barcode:sku,name:`MOTARRO AIR CLAY | ${label} | 60g`,title:`MOTARRO AIR CLAY | ${label} | 60g`,image:`https://yiqsvwajozafvalwcero.supabase.co/storage/v1/object/public/product-images/${sku}/1.jpg`,price:9.5,minQty:1,stockQty:index===5?0:79,stockOnHand:index===5?0:79,unitsOfIssue:'EACH',categoryPath:[],...groups.get(sku)}));

test('one clay card keeps exact option codes, photos and independent availability in the basket',async({page,context})=>{
 const old={product:products[0],qty:2};
 await installAccessibilityServices(context,{products,cartItems:[old]});
 const writes=[];await context.route('**/api/account-cart',async route=>{if(route.request().method()==='PUT')writes.push(route.request().postDataJSON());await route.fallback();});
 await signInCatalogue(page);
 await expect(page.locator('.product-card')).toHaveCount(1);
 await page.getByRole('button',{name:'View MOTARRO AIR CLAY | 60g',exact:true}).click();
 const modal=page.getByRole('dialog').last();
 await expect(modal.getByRole('radio')).toHaveCount(13);
 await expect(modal.locator('[data-variant-id=\"ME035-7\"] img')).toHaveAttribute('src',products[0].image);
 await modal.locator('[data-variant-id="ME035-12"]').click();
 await expect(modal.locator('.pz-add-btn')).toBeDisabled();
 for(const index of [0,6,12]){
  const option=products[index];
  await modal.locator(`[data-variant-id="${option.sku}"]`).click();
  await expect(modal.locator('.pz-code').first()).toContainText(option.sku);
  await expect(modal.locator(`[data-variant-id="${option.sku}"] img`)).toHaveAttribute('src',option.image);
  await expect(modal.locator('.pz-add-btn')).toBeEnabled();
  if(index===0)continue;
  await modal.locator('.pz-add-btn').click();
  await expect.poll(()=>writes.filter(w=>w.mode==='save').at(-1)?.items.some(item=>item.product.sku===option.sku)).toBe(true);
  const line=writes.filter(w=>w.mode==='save').at(-1).items.find(item=>item.product.sku===option.sku);
  expect(line.product.image).toBe(option.image);expect(line.product.price).toBe(9.5);expect(line.product.barcode).toBe(option.sku);
 }
 expect(writes.filter(w=>w.mode==='save').at(-1).items.find(item=>item.product.sku===products[0].sku).qty).toBe(2);
});
