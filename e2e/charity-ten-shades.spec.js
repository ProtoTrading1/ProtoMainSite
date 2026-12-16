import {test,expect} from '@playwright/test';
import {Buffer} from 'node:buffer';
import {installAccessibilityServices,signInCatalogue} from './helpers/accessibility-services.js';
import {publicationColourGallery} from '../lib/publication-colour-labels.mjs';
const rawLabels=["Colour: Red", "Colour: Blue", "Colour: Green", "Colour: Yellow", "Colour: Orange", "Colour: Purple", "Colour: Brown", "Colour: Black", "Colour: White", "Colour: Grey"];
const labels=rawLabels.map(label=>label.slice('Colour: '.length));
const sku='SYNTHETIC-GALLERY',name='SYNTHETIC TEN-SHADE FAMILY';
const imageUrls=labels.map((_,i)=>'https://synthetic.invalid/shade-'+i+'.png');
const normalised=publicationColourGallery(sku,imageUrls[0],imageUrls,rawLabels);
if(normalised?.options.length!==10)throw Error('Exact label normalisation held');
const options=normalised.options.map((option,i)=>({...option,id:'synthetic-'+i,aliases:[]}));
const product={id:sku,sku,code:sku,barcode:sku,name,title:name,price:11.5,unitsOfIssue:'EACH',stockQty:70,stockOnHand:70,inStock:true,minQty:1,
 image:options[0].image,images:options.map(o=>o.image),categoryLabel:'Synthetic',categoryPath:[],
 publicationColourGallery:{sku,revision:1,anchor:options[0].image,currentImage:options[0].image,mainOptionId:options[0].id,imageUrls:options.map(o=>o.image),options}};
for(const width of [1280,390])test(`synthetic ten shades remain one SKU with exact photos in basket at ${width}px`,async({page,context})=>{
 await page.setViewportSize({width,height:844});
 const safety={blockedRequests:[]};await installAccessibilityServices(context,{products:[product],safety});
 await context.route('https://synthetic.invalid/**',route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADklEQVR4nGP4DwUMMAYAj4IP8TylVlEAAAAASUVORK5CYII=','base64')}));
 const writes=[];await context.route('**/api/account-cart',async route=>{if(route.request().method()==='PUT')writes.push(route.request().postDataJSON());await route.fallback();});
 await signInCatalogue(page);await page.getByRole('button',{name:'View '+name,exact:true}).click();
 const modal=page.getByRole('dialog').last(),choices=modal.getByRole('group',{name:'Colour or design options'});
 await expect(choices.getByRole('button')).toHaveCount(10);
 await expect(modal.locator('.pz-gallery-thumb')).toHaveCount(10);
 for(const [index,option]of options.entries()){
  await choices.getByRole('button',{name:option.label,exact:true}).click();await expect(modal.locator('.pz-main-image-img')).toHaveAttribute('src',new RegExp('shade-'+index));
  await modal.locator('.pz-add-btn').click();await expect.poll(()=>writes.filter(w=>w.mode==='save').at(-1)?.items.length).toBe(index+1);
  const item=writes.filter(w=>w.mode==='save').at(-1).items.at(-1);
  expect(item.preference).toBe(option.label);expect(item.product.image).toBe(option.image);expect(item.product.sku).toBe(sku);
  expect(item.product.stockQty).toBe(70);expect(item.product.price).toBe(11.5);expect(item.product.unitsOfIssue).toBe('EACH');
 }
 expect(new Set(writes.filter(w=>w.mode==='save').at(-1).items.map(i=>i.product.sku)).size).toBe(1);
 expect(safety.blockedRequests).toEqual([]);
});

