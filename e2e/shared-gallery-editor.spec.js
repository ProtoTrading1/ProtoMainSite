import {test,expect} from '@playwright/test';
import {installAccessibilityServices,signInCatalogue} from './helpers/accessibility-services.js';

const sku='32-0363',name="E2E NEON STICK'N PADS 76 x 76 mm",anchor='/bag_black.png?shared=original';
const source=[
  ['blue','Blue','/bag_cream.png?shared=blue'],['lemon','Lemon','/bag_black.png?shared=lemon'],
  ['lime','Lime','/bag_cream.png?shared=lime'],['magenta','Magenta','/bag_black.png?shared=magenta'],
  ['orange','Orange','/bag_cream.png?shared=orange'],['pink','Pink','/bag_black.png?shared=promoted-cover'],
  ['purple','Purple','/bag_cream.png?shared=purple'],
].map(([id,label,image])=>({id:`legacy:${id}`,label,image,aliases:[],images:[image]}));
const added={id:'10000000-0000-4000-8000-000000000008',label:'Neon Green',image:'/bag_black.png?shared=new-upload',aliases:[],images:['/bag_black.png?shared=new-upload']};
const options=[source[0],source[1],source[2],source[3],source[4],source[6],source[5],added];
const product={id:sku,sku,code:sku,barcode:sku,name,title:name,price:12.5,unitsOfIssue:'EACH',stockQty:18,stockOnHand:18,inStock:true,minQty:1,
  image:source[5].image,localImage:source[5].image,images:[anchor,...options.map(option=>option.image)],categoryLabel:'Synthetic shared gallery',categoryPath:[],
  publicationColourGallery:{sku,revision:3,anchor,mainOptionId:source[5].id,currentImage:source[5].image,
    imageUrls:[anchor,...options.map(option=>option.image)],options}};

test('promoted cover stays independent of option order and a new shared colour adds with its exact option ID',async({page,context})=>{
  const safety={blockedRequests:[]};await installAccessibilityServices(context,{products:[product],safety});
  const writes=[];
  await context.route('**/api/account-cart',async route=>{if(route.request().method()==='PUT')writes.push(route.request().postDataJSON());return route.fallback();});
  await signInCatalogue(page);
  const card=page.locator('.product-card').filter({hasText:sku});
  await expect(card.locator('.pc-product-img')).toHaveAttribute('src',/shared=promoted-cover/);
  await page.getByRole('button',{name:`View ${name}`,exact:true}).click();
  const modal=page.getByRole('dialog').last(),choices=modal.getByRole('group',{name:'Colour or design options'});
  await expect(modal.locator('.pz-main-image-img')).toHaveAttribute('src',/shared=promoted-cover/);
  const thumbnailLabels = await modal.locator('.pz-gallery-thumb').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')));
  expect(thumbnailLabels.slice(0, options.length)).toEqual(options.map(option => 'View ' + option.label));
  await expect(choices.getByRole('button')).toHaveCount(8);
  await choices.getByRole('button',{name:'Neon Green',exact:true}).click();
  await expect(choices.getByRole('button',{name:'Neon Green',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(modal.locator('.pz-main-image-img')).toHaveAttribute('src',/shared=new-upload/);
  await expect(modal.locator('.pz-add-btn')).toBeEnabled();
  await modal.locator('.pz-add-btn').click();
  await expect.poll(()=>writes.at(-1)?.items?.at(-1)?.preferenceId).toBe(added.id);
  const line=writes.at(-1).items.at(-1);
  expect(line.preference).toBe('Neon Green');expect(line.product.sku).toBe(sku);expect(line.product.image).toBe(added.image);
  expect(line.product.stockQty).toBe(18);expect(line.product.price).toBe(12.5);
  expect(safety.blockedRequests).toEqual([]);
});
