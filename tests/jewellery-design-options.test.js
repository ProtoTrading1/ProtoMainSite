import test from 'node:test';
import assert from 'node:assert/strict';
import {gallery,images,labels} from './fixtures/jewellery-design-gallery.mjs';
import {publicationColourGallery} from '../lib/publication-colour-labels.mjs';
import {attachArchivePublicationGalleries} from '../lib/archive-publication-galleries.mjs';
import {reviewedColourOptions,withReviewedColourPhoto} from '../lib/reviewed-colour-options.mjs';
import {addBasketLine} from '../lib/basket-lines.mjs';
import {applyPublishedColourChoices} from '../api/send-order.js';
const base={id:gallery.sku,sku:gallery.sku,code:gallery.sku,barcode:gallery.sku,
  name:'JEWELLERY BOX',title:'JEWELLERY BOX',price:285,unitsOfIssue:'EACH',
  stockOnHand:47,stockQty:47,image:images[0],images:[images[0]]};
const client={rpc(name){return name==='website_showroom_listing_policy_v1'?Promise.resolve({data:[]}):{abortSignal:async()=>({data:name==='website_colour_controls_v1'?[]:[gallery]})};}};

test('JB00834 keeps all eight reviewed designs distinct, including three Pink designs',async()=>{
  const [product]=await attachArchivePublicationGalleries([base],client,'website');
  const options=reviewedColourOptions(product);
  assert.deepEqual(options.map(o=>o.label),labels);
  assert.equal(options.length,8);
  for(const [i,label]of labels.entries()){
    const selected=withReviewedColourPhoto(product,label);
    assert.equal(selected.image,images[i]);
    for(const field of ['sku','barcode','price','unitsOfIssue','stockQty','stockOnHand'])assert.equal(selected[field],base[field]);
  }
  assert.deepEqual(base.images,[images[0]]);
});

test('design identity survives basket restoration and authoritative order image resolution with one shared cap',async()=>{
  const [product]=await attachArchivePublicationGalleries([base],client,'website');
  let basket=[];
  for(const label of labels)basket=addBasketLine(basket,{product:withReviewedColourPhoto(product,label),preference:label,qty:7},{quantityCapForProduct:p=>p.stockQty}).items;
  assert.equal(basket.reduce((sum,line)=>sum+line.qty,0),47);
  assert.equal(basket.length,7);
  // applyPublishedColourChoices runs after the price/source resolver has
  // rebuilt each product from the authoritative row, whose image is the main.
  const restored=JSON.parse(JSON.stringify(basket)).map(line=>({...line,product:{...base}}));
  const resolved=await applyPublishedColourChoices(restored,client);
  for(const [i,line]of resolved.entries()){
    assert.equal(line.preference,labels[i]);assert.equal(line.product.image,images[i]);
    assert.equal(line.product.sku,'JB00834');assert.equal(line.product.price,285);assert.equal(line.product.unitsOfIssue,'EACH');
  }
});

test('changed, partial, duplicate and foreign design galleries fail closed without colour guessing',()=>{
  for(const [sku,anchor,urls,names]of [
    ['OTHER',images[0],images,labels],
    [gallery.sku,images[1],images,labels],
    [gallery.sku,images[0],images.slice(0,7),labels.slice(0,7)],
    [gallery.sku,images[0],images,[...labels.slice(0,7),'Blue']],
    [gallery.sku,images[0],images,[...labels.slice(0,7),labels[0]]],
    [gallery.sku,images[0],[...images.slice(0,7),images[0]],labels],
    [gallery.sku,images[0],[...images.slice(0,7),'https://wrong.invalid/image.png'],labels],
    [gallery.sku,images[0],[...images.slice(0,7),images[7].replace('/'+'0f1d0f862e31b335911ad227d3a3809cc63b608ac22819c7cc8072eece3fa7cf'+'/', '/'+'c'.repeat(64)+'/')],labels]
  ])assert.equal(publicationColourGallery(sku,anchor,urls,names),null);
});
