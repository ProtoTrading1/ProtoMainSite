import {test,expect} from '@playwright/test';
import gallery from '../tests/fixtures/long-published-flavours.json' with {type:'json'};
const images=gallery.imageUrls,labels=gallery.imageLabels;
import {publicationColourGallery} from '../lib/publication-colour-labels.mjs';
import {installAccessibilityServices,signInCatalogue} from './helpers/accessibility-services.js';

const product={id:gallery.sku,sku:gallery.sku,code:gallery.sku,barcode:gallery.sku,
  name:'SYNTHETIC LONG CHIPS — LONG',title:'SYNTHETIC LONG CHIPS — LONG',
  price:18.5,unitsOfIssue:'EACH',minQty:1,stockOnHand:144,stockQty:144,
  categoryLabel:'Confectionery',categoryPath:[],image:images[0],images,
  publicationColourGallery:publicationColourGallery(gallery.sku,images[0],images,labels)};

test('eight reviewed flavours switch photos and retain distinct basket preferences after reload',async({page,context},testInfo)=>{
  test.setTimeout(60_000);
  const safety=await installAccessibilityServices(context,{products:[product]});
  // These are isolated display fixtures. Never fetch the production image or
  // call a live account, stock, upload or order service from a browser test.
  for(const [i,image]of images.entries())await context.route(image,route=>route.fulfill({status:200,contentType:'image/svg+xml',body:`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="150"><rect width="200" height="150" fill="hsl(${i*42} 60% 85%)"/><text x="15" y="75">Synthetic design ${i+1}</text></svg>`}));
  const writes=[];
  await context.route('**/api/account-cart',async route=>{if(route.request().method()==='PUT')writes.push(route.request().postDataJSON());await route.fallback();});
  await signInCatalogue(page);
  await page.getByRole('button',{name:`View ${product.name}`,exact:true}).click();
  const modal=page.getByRole('dialog').last();
  await expect(modal.locator('.pc-colour-option')).toHaveCount(8);
  await expect(modal.locator('.pz-add-btn')).toBeDisabled();
  for(const [i,label]of labels.entries()){
    await modal.getByRole('button',{name:label,exact:true}).click();
    await expect(modal.getByRole('button',{name:label,exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(modal.locator('.pz-add-btn')).toBeEnabled();
    await modal.locator('.pz-add-btn').click();
    await expect.poll(()=>writes.filter(w=>w.mode==='save').at(-1)?.items.length).toBe(i+1);
    const line=writes.filter(w=>w.mode==='save').at(-1).items.at(-1);
    expect(line.preference).toBe(label);expect(line.product.image).toBe(images[i]);
    expect(line.product.sku).toBe('LONG');expect(line.product.price).toBe(18.5);expect(line.product.unitsOfIssue).toBe('EACH');
  }
  expect(writes.filter(w=>w.mode==='save').at(-1).items.map(line=>line.preference)).toEqual(labels);
  await page.screenshot({path:testInfo.outputPath('eight-long-flavours.png')});
  await page.reload();
  await expect(page.locator('.product-card').first()).toBeVisible();
  await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:/^(Open cart\. 8 items|Cart 8$)/}).click();
  const restored=page.locator('.drawer-line');
  await expect(restored).toHaveCount(8);
  for(const [i,label]of labels.entries()){
    const row=restored.filter({has:page.getByRole('button',{name:`Remove ${product.name} (${label}) from cart`,exact:true})});
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(`Preferred colour/design: ${label} (subject to availability)`);
    await expect(row.locator('img')).toHaveAttribute('src',images[i]);
    await expect(row).toContainText('LONG');
    await expect(row.locator('.drawer-line-footer strong')).toHaveText('R18.50');
  }
  expect(safety.blockedRequests).toEqual([]);
});
