import test from 'node:test';
import assert from 'node:assert/strict';
import gallery from './fixtures/long-published-flavours.json' with { type: 'json' };
import { publicationColourGallery } from '../lib/publication-colour-labels.mjs';
import { attachArchivePublicationGalleries } from '../lib/archive-publication-galleries.mjs';
import { reviewedColourOptions, withReviewedColourPhoto } from '../lib/reviewed-colour-options.mjs';
import { addBasketLine } from '../lib/basket-lines.mjs';
import { applyPublishedColourChoices } from '../api/send-order.js';
const base={id:'LONG',sku:'LONG',code:'LONG',barcode:'LONG',name:'LONG CHIPS',title:'LONG CHIPS',price:18.5,unitsOfIssue:'EACH',stockOnHand:144,stockQty:144,image:gallery.currentImage,images:[gallery.currentImage]};
const client={rpc(name){return name==='website_showroom_listing_policy_v1'?Promise.resolve({data:[]}):{abortSignal:async()=>({data:name==='website_colour_controls_v1'?[]:[gallery]})};}};

test('LONG presents all eight original flavours while preserving exact SKU, unit, price and one balance',async()=>{
  const [product]=await attachArchivePublicationGalleries([base],client,'website');
  assert.deepEqual(reviewedColourOptions(product).map(p=>p.label),gallery.imageLabels);
  for(const [i,label] of gallery.imageLabels.entries()){
    const selected=withReviewedColourPhoto(product,label);
    assert.equal(selected.image,gallery.imageUrls[i]);
    for(const field of ['sku','barcode','price','unitsOfIssue','stockQty','stockOnHand'])assert.equal(selected[field],base[field]);
  }
});

test('all eight flavour preferences survive basket restoration and server image resolution under one cap',async()=>{
  const [product]=await attachArchivePublicationGalleries([base],client,'website');let basket=[];
  for(const preference of gallery.imageLabels)basket=addBasketLine(basket,{product:withReviewedColourPhoto(product,preference),preference,qty:1},{quantityCapForProduct:p=>p.stockQty}).items;
  assert.equal(basket.length,8);
  const restored=JSON.parse(JSON.stringify(basket)).map(line=>({...line,product:{...base}}));
  const resolved=await applyPublishedColourChoices(restored,client);
  assert.deepEqual(resolved.map(line=>line.preference),gallery.imageLabels);
  assert.deepEqual(resolved.map(line=>line.product.image),gallery.imageUrls);
  const capped=addBasketLine(basket,{product:withReviewedColourPhoto(product,gallery.imageLabels[0]),preference:gallery.imageLabels[0],qty:144},{quantityCapForProduct:p=>p.stockQty}).items;
  assert.equal(capped.reduce((sum,line)=>sum+line.qty,0),144);
});

test('LONG holds partial, changed, duplicate or foreign galleries without guessing flavour identities',()=>{
  for(const [sku,anchor,urls,labels] of [
    ['OTHER',gallery.currentImage,gallery.imageUrls,gallery.imageLabels],
    ['LONG',gallery.imageUrls[1],gallery.imageUrls,gallery.imageLabels],
    ['LONG',gallery.currentImage,gallery.imageUrls.slice(0,7),gallery.imageLabels.slice(0,7)],
    ['LONG',gallery.currentImage,gallery.imageUrls,[...gallery.imageLabels.slice(0,7),'Blue']],
    ['LONG',gallery.currentImage,[...gallery.imageUrls.slice(0,7),gallery.currentImage],gallery.imageLabels],
    ['LONG',gallery.currentImage,[...gallery.imageUrls.slice(0,7),'https://wrong.invalid/image.png'],gallery.imageLabels]
  ])assert.equal(publicationColourGallery(sku,anchor,urls,labels),null);
});
