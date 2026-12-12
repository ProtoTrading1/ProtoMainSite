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
 await expect(modal.getByRole('button',{name:/Blue/})).toHaveCount(0);await expect(modal.getByRole('button',{name:'Green',exact:true})).toBeVisible();await expect(modal.locator('.pz-add-btn')).toBeDisabled();
 await modal.getByRole('button',{name:'View Green',exact:true}).click();await expect(modal.locator('.pz-desc')).toHaveText('Green folder | ready for daily filing');await expect(modal.locator('.pz-add-btn')).toBeEnabled();await modal.locator('.pz-add-btn').click();
 await expect.poll(()=>writes.filter(w=>w.mode==='save').at(-1)?.items.length).toBe(2);
 const lines=writes.filter(w=>w.mode==='save').at(-1).items;expect(lines.find(line=>line.preference==='Blue').qty).toBe(2);expect(lines.find(line=>line.preference==='Green').product.image).toBe(images[2]);expect(lines.find(line=>line.preference==='Green').product.price).toBe(31.5);
 await modal.getByRole('button',{name:'View image 2',exact:true}).click();await expect(modal.locator('.pz-add-btn')).toBeDisabled();
});
for(const count of [0,2])test('32-0363 sold out choices '+count+' keep the correct buyer controls',async({page,context})=>{
 const sku='32-0363';
 const pads={...product,sku,id:sku,barcode:sku,code:sku,publicationColourGallery:publicationColourGallery(sku,images[0],images,['Overview','Blue','Green']),colourControls:product.colourControls.map(c=>({...c,unavailable:count===2}))};
 await installAccessibilityServices(context,{products:[pads]});await signInCatalogue(page);
 await page.getByRole('button',{name:'View New folder',exact:true}).click();const modal=page.getByRole('dialog').last();
 await expect(modal.locator('.pz-add-btn')).toBeDisabled();
 await expect(modal.locator('.pc-colour-option')).toHaveCount(2-count);
 if(count===2){await expect(modal.getByText('All colours or designs are sold out.')).toBeVisible();await expect(modal.locator('.pz-gallery-thumb')).toHaveCount(0);}
 else{await modal.getByRole('button',{name:'Blue',exact:true}).click();await expect(modal.locator('.pz-add-btn')).toBeEnabled();}
});
import reviewed from '../lib/reviewed-publication-photo-labels.json' with {type:'json'};
test('32-0363 hides a sold-out cover and two other choices across gallery and picker',async({page,context})=>{
 const sku='32-0363',labels=['Blue','Lemon','Lime','Magenta','Orange','Pink','Purple'];
 const urls=labels.map((label,i)=>reviewed.find(r=>r.sku===sku&&r.label===label)?.image||images[0].replace('000000000000/',String(i).padStart(12,'0')+'/'));
 const pads={...product,sku,id:sku,barcode:sku,code:sku,image:urls[0],images:urls,publicationColourGallery:publicationColourGallery(sku,urls[0],urls,labels),colourControls:[0,2,5].map(i=>({image:urls[i],unavailable:true,revision:1,description:''}))};
 await installAccessibilityServices(context,{products:[pads]});
 await context.route('https://admin.proto.co.za/api/archive-publication-image/**',route=>route.fulfill({path:'public/bag_black.png',contentType:'image/png'}));
 await signInCatalogue(page);
 await page.getByRole('button',{name:'View New folder',exact:true}).click();const modal=page.getByRole('dialog').last();
 await expect(modal.locator('.pc-colour-option')).toHaveText(['Lemon','Magenta','Orange','Purple']);
 await expect(modal.locator('.pz-gallery-thumb')).toHaveCount(4);
 await expect(modal.locator('.pz-main-image-img')).toHaveAttribute('src',urls[1]);
 await modal.getByRole('button',{name:'Magenta',exact:true}).click();
 await expect(modal.locator('.pz-main-image-img')).toHaveAttribute('src',urls[3]);
 await expect(modal.locator('.pz-add-btn')).toBeEnabled();
});
test('group cover follows the designated primary even when listed second',async({page,context})=>{
 const cover='https://yiqsvwajozafvalwcero.supabase.co/storage/v1/object/public/product-images/10000000-0000-4000-8000-000000000001-cover.jpg';
 const variant=id=>({...product,id,sku:id,barcode:id,code:id,image:'/'+id+'.png',images:['/'+id+'.png'],publicationColourGallery:null,colourControls:[]});
 const first=variant('FIRST'),primary=variant('SECOND');
 const group={...primary,isVariantGroup:true,primaryVariantId:'SECOND',variants:[first,primary],images:[first.image,primary.image],displayPhotos:[{slot:'main',replacement:cover}]};
 await installAccessibilityServices(context,{products:[group]});
 await context.route('**/*-cover.jpg*',route=>route.fulfill({path:'public/bag_black.png',contentType:'image/png'}));
 await signInCatalogue(page);
 await expect(page.locator('.pc-product-img').first()).toHaveAttribute('src',/000000000001-cover\.jpg/);
});
