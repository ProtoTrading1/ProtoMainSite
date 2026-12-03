import {test,expect} from '@playwright/test';
import {installAccessibilityServices,signInCatalogue} from './helpers/accessibility-services.js';
import {publicationColourGallery} from '../lib/publication-colour-labels.mjs';
const root='https://admin.proto.co.za/api/archive-publication-image/'+'a'.repeat(64)+'/',images=[0,1,2].map(n=>root+`10000000-0000-4000-8000-00000000000${n}/`+'b'.repeat(64)+'.png');
const product={id:'UNLISTED-COLOUR-FAMILY',sku:'UNLISTED-COLOUR-FAMILY',code:'UNLISTED-COLOUR-FAMILY',barcode:'UNLISTED-COLOUR-FAMILY',name:'New folder',title:'New folder',image:images[0],images,price:31.5,minQty:1,stockQty:21,stockOnHand:21,unitsOfIssue:'EACH',categoryPath:[],publicationColourGallery:publicationColourGallery('UNLISTED-COLOUR-FAMILY',images[0],images,['Overview','Blue','Green']),colourControls:[{image:images[1],description:'Blue folder — awaiting replenishment',unavailable:true,revision:1},{image:images[2],description:'Green folder — ready for daily filing',unavailable:false,revision:1}]};
test('descriptions follow colour; unavailable choices cannot be newly added and old basket lines remain',async({page,context})=>{
 const existing={product:{...product,image:images[1]},qty:2,preference:'Blue'};
 await installAccessibilityServices(context,{products:[product],cartItems:[existing]});
 const writes=[];await context.route('**/api/account-cart',async route=>{if(route.request().method()==='PUT')writes.push(route.request().postDataJSON());await route.fallback();});
 await signInCatalogue(page);await page.getByRole('button',{name:'View New folder',exact:true}).click();const modal=page.getByRole('dialog').last();
 await modal.getByRole('button',{name:'View Blue',exact:true}).click();await expect(modal.locator('.pz-desc')).toHaveText('Blue folder | awaiting replenishment');await expect(modal.locator('.pz-add-btn')).toBeDisabled();
 await modal.getByRole('button',{name:'View Green',exact:true}).click();await expect(modal.locator('.pz-desc')).toHaveText('Green folder | ready for daily filing');await expect(modal.locator('.pz-add-btn')).toBeEnabled();await modal.locator('.pz-add-btn').click();
 await expect.poll(()=>writes.filter(w=>w.mode==='save').at(-1)?.items.length).toBe(2);
 const lines=writes.filter(w=>w.mode==='save').at(-1).items;expect(lines.find(line=>line.preference==='Blue').qty).toBe(2);expect(lines.find(line=>line.preference==='Green').product.image).toBe(images[2]);expect(lines.find(line=>line.preference==='Green').product.price).toBe(31.5);
 await modal.getByRole('button',{name:'View image 2',exact:true}).click();await expect(modal.locator('.pz-add-btn')).toBeDisabled();
});
