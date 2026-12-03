import {test,expect} from '@playwright/test';
import families from '../lib/reviewed-publication-colours.json' with { type:'json' };
import {installAccessibilityServices,signInCatalogue} from './helpers/accessibility-services.js';
const family=families[0];
const product={id:family.sku,sku:family.sku,code:family.sku,barcode:family.sku,name:'SUSPENSION FILES | 25PCS',title:'SUSPENSION FILES | 25PCS',price:55,minQty:1,unitsOfIssue:'5PC',stockOnHand:21,stockQty:21,image:family.canonicalMainImage,images:family.options.map(o=>o.image),categoryPath:[],categoryLabel:'Stationery'};

test('actual product thumbnails and named colours save seven distinct colour lines with their photos',async({page,context},testInfo)=>{
  await installAccessibilityServices(context,{products:[product]});
  const writes=[];
  await context.route('**/api/account-cart',async route=>{if(route.request().method()==='PUT')writes.push(route.request().postDataJSON());await route.fallback();});
  await signInCatalogue(page);
  await page.getByRole('button',{name:`View ${product.name}`,exact:true}).click();
  const modal=page.getByRole('dialog').last();
  await expect(modal.locator('.pz-add-btn')).toBeDisabled();
  await expect(modal.locator('.pc-colour-option')).toHaveCount(7);
  for(const [index,option]of family.options.entries()){
    if(index%2===0)await modal.getByRole('button',{name:`View ${option.label}`,exact:true}).click();
    else await modal.getByRole('button',{name:option.label,exact:true}).click();
    await expect(modal.getByRole('button',{name:option.label,exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(modal.locator('.pz-add-btn')).toBeEnabled();
    await modal.locator('.pz-add-btn').click();
    await expect.poll(()=>writes.filter(w=>w.mode==='save').at(-1)?.items.length).toBe(index+1);
    const item=writes.filter(w=>w.mode==='save').at(-1).items.at(-1);
    expect(item.preference).toBe(option.label);expect(item.product.image).toBe(option.image);
    expect(item.product.sku).toBe('14-0505');expect(item.product.price).toBe(55);expect(item.product.unitsOfIssue).toBe('5PC');
  }
  expect(writes.filter(w=>w.mode==='save').at(-1).items.map(i=>i.preference)).toEqual(family.options.map(o=>o.label));
  await page.screenshot({path:testInfo.outputPath('selected-colour-with-basket.png')});
});
