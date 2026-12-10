import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationColourLabel,publicationColourGallery} from '../lib/publication-colour-labels.mjs';
import {reviewedColourOptions,withReviewedColourPhoto} from '../lib/reviewed-colour-options.mjs';
import {addBasketLine} from '../lib/basket-lines.mjs';
import {applyPublishedColourChoices} from '../api/send-order.js';

const labels=['Honey BBQ','Sour Cream','Salt & Vinegar','Thai Sweet Chilli','Cheese and Spring Onion','Prawn','Flaming Chili','Turkish Kebab'];
const root='https://admin.proto.co.za/api/archive-publication-image/'+'a'.repeat(64)+'/';
const images=labels.map((_,i)=>root+`10000000-0000-4000-8000-${String(i).padStart(12,'0')}/`+'b'.repeat(64)+'.png');
const sku='LONG',gallery=publicationColourGallery(sku,images[0],images,labels);
const product={sku,id:sku,code:sku,name:'LONG CHIPS',price:18.5,unitsOfIssue:'EACH',stockQty:12,stockOnHand:12,image:images[0],images,publicationColourGallery:gallery};

test('only the eight explicitly confirmed LONG flavours become selectable',()=>{
 assert.deepEqual(reviewedColourOptions(product).map(option=>option.label),labels);
 for(const [i,label] of labels.entries()){
  assert.equal(publicationColourLabel(sku,label),label);
  assert.equal(withReviewedColourPhoto(product,label).image,images[i]);
 }
 assert.equal(publicationColourLabel('OTHER','Honey BBQ'),null);
 assert.equal(publicationColourLabel(sku,'Blue'),null);
 assert.equal(publicationColourLabel(sku,'Honey BBQ extra'),null);
});

test('flavour lines keep one SKU and combined stock cap; server restores the selected photos',async()=>{
 let basket=[];
 for(const preference of [labels[0],labels[4],labels[7]])basket=addBasketLine(basket,{product:withReviewedColourPhoto(product,preference),preference,qty:5},{quantityCapForProduct:p=>p.stockOnHand}).items;
 assert.deepEqual(basket.map(line=>line.qty),[5,5,2]);
 assert.deepEqual(basket.map(line=>line.preference),[labels[0],labels[4],labels[7]]);
 const record={sku,currentImage:images[0],imageUrls:images,imageLabels:labels};
 const client={rpc(name){if(name==='website_showroom_listing_policy_v1')return Promise.resolve({data:[]});return {abortSignal:async()=>({data:name==='website_colour_controls_v1'?[]:[record]})};}};
 const resolved=await applyPublishedColourChoices(basket.map(line=>({...line,product:{...product,image:images[0]}})),client);
 assert.deepEqual(resolved.map(line=>line.product.image),[images[0],images[4],images[7]]);
 assert.ok(resolved.every(line=>line.product.sku===sku&&line.product.price===18.5&&line.product.unitsOfIssue==='EACH'));
});
