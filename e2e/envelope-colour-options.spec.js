import {test,expect} from '@playwright/test';
import {gallery,images,labels} from '../tests/fixtures/envelope-colour-gallery.mjs';
import {publicationColourGallery} from '../lib/publication-colour-labels.mjs';
import {installAccessibilityServices,signInCatalogue} from './helpers/accessibility-services.js';

const product={id:gallery.sku,sku:gallery.sku,code:gallery.sku,barcode:gallery.sku,
  name:'SYNTHETIC A5 ENVELOPE — 20-3537',title:'SYNTHETIC A5 ENVELOPE — 20-3537',
  price:5,unitsOfIssue:'EACH',minQty:1,stockOnHand:320,stockQty:320,
  categoryLabel:'Filing & Organisation',categoryPath:[],image:images[0],images,
  publicationColourGallery:publicationColourGallery(gallery.sku,images[0],images,labels)};

test('four reviewed colours switch photos and retain distinct basket preferences after reload',async({page,context},testInfo)=>{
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
  await expect(modal.locator('.pc-colour-option')).toHaveCount(4);
  await expect(modal.locator('.pz-add-btn')).toBeDisabled();
  for(const [i,label]of labels.entries()){
    await modal.getByRole('button',{name:label,exact:true}).click();
    await expect(modal.getByRole('button',{name:label,exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(modal.locator('.pz-add-btn')).toBeEnabled();
    await modal.locator('.pz-add-btn').click();
    await expect.poll(()=>writes.filter(w=>w.mode==='save').at(-1)?.items.length).toBe(i+1);
    const line=writes.filter(w=>w.mode==='save').at(-1).items.at(-1);
    expect(line.preference).toBe(label);expect(line.product.image).toBe(images[i]);
    expect(line.product.sku).toBe('20-3537');expect(line.product.price).toBe(5);expect(line.product.unitsOfIssue).toBe('EACH');
  }
  expect(writes.filter(w=>w.mode==='save').at(-1).items.map(line=>line.preference)).toEqual(labels);
  await page.screenshot({path:testInfo.outputPath('four-envelope-colours.png')});
  await page.reload();
  await expect(page.locator('.product-card').first()).toBeVisible();
  await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:/^(Open cart\. 4 items|Cart 4$)/}).click();
  const restored=page.locator('.drawer-line');
  await expect(restored).toHaveCount(4);
  for(const [i,label]of labels.entries()){
    const row=restored.filter({has:page.getByRole('button',{name:`Remove ${product.name} (${label}) from cart`,exact:true})});
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(`Preferred colour/design: ${label} (subject to availability)`);
    await expect(row.locator('img')).toHaveAttribute('src',images[i]);
    await expect(row).toContainText('20-3537');
    await expect(row.locator('.drawer-line-footer strong')).toHaveText('R5.00');
  }
  expect(safety.blockedRequests).toEqual([]);
});
