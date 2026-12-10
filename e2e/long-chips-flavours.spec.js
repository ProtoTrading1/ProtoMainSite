import {test,expect} from '@playwright/test';
import {publicationColourGallery} from '../lib/publication-colour-labels.mjs';
import {installAccessibilityServices,signInCatalogue} from './helpers/accessibility-services.js';

const labels=['Honey BBQ','Sour Cream','Salt & Vinegar','Thai Sweet Chilli','Cheese and Spring Onion','Prawn','Flaming Chili','Turkish Kebab'];
const root='https://admin.proto.co.za/api/archive-publication-image/'+'a'.repeat(64)+'/';
const images=labels.map((_,i)=>root+`10000000-0000-4000-8000-${String(i).padStart(12,'0')}/`+'b'.repeat(64)+'.png');
const sku='LONG';
const product={id:sku,sku,code:sku,barcode:sku,name:'LONG CHIPS',title:'LONG CHIPS',price:18.5,minQty:1,unitsOfIssue:'EACH',stockOnHand:12,stockQty:12,image:images[0],images,publicationColourGallery:publicationColourGallery(sku,images[0],images,labels),categoryPath:[],categoryLabel:'Snacks'};

test('flavour choices retain their labels and photos in an isolated basket',async({page,context})=>{
 await installAccessibilityServices(context,{products:[product]});
 const writes=[];
 await context.route('**/api/account-cart',async route=>{if(route.request().method()==='PUT')writes.push(route.request().postDataJSON());await route.fallback();});
 await signInCatalogue(page);
 await page.getByRole('button',{name:'View LONG CHIPS',exact:true}).click();
 const modal=page.getByRole('dialog').last();
 await expect(modal.getByText('Choose a flavour',{exact:true})).toBeVisible();
 await expect(modal.getByText('Flavour preference is subject to availability. All options share one stock balance.',{exact:true})).toBeVisible();
 await expect(modal.locator('.pc-colour-option')).toHaveCount(8);
 for(const [index,label] of labels.entries()){
  await modal.getByRole('button',{name:label,exact:true}).click();
  await modal.locator('.pz-add-btn').click();
  await expect.poll(()=>writes.filter(w=>w.mode==='save').at(-1)?.items.length).toBe(index+1);
  const item=writes.filter(w=>w.mode==='save').at(-1).items.at(-1);
  expect(item.preference).toBe(label);
  expect(item.product.image).toBe(images[index]);
  expect(item.product.sku).toBe(sku);
 }
});
