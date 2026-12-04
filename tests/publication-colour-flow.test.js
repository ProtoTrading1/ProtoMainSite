import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationColourLabel,publicationColourGallery} from '../lib/publication-colour-labels.mjs';
import {attachArchivePublicationGalleries} from '../lib/archive-publication-galleries.mjs';
import {reviewedColourOptions,withReviewedColourPhoto} from '../lib/reviewed-colour-options.mjs';
import {applyPublishedColourChoices} from '../api/send-order.js';
import {addBasketLine} from '../lib/basket-lines.mjs';
import publishedReceipts from './fixtures/published-colour-gallery-receipts.json' with {type:'json'};
const root='https://admin.proto.co.za/api/archive-publication-image/'+'a'.repeat(64)+'/';
const images=Array.from({length:4},(_,i)=>root+`10000000-0000-4000-8000-${String(i).padStart(12,'0')}/`+'b'.repeat(64)+'.png');
const gallery={sku:'ANY-NEW-CODE',currentImage:images[0],imageUrls:images,imageLabels:['Overview','Blue','Pink','Yellow']};
const client={rpc(name){if(name==='website_showroom_listing_policy_v1')return Promise.resolve({data:[]});return {abortSignal:async()=>({data:name==='website_colour_controls_v1'?[]:[gallery]})};}};
const base={sku:gallery.sku,id:gallery.sku,code:gallery.sku,price:31.5,stockQty:12,stockOnHand:12,unitsOfIssue:'EACH',image:images[0],images:[images[0]]};

test('explicit saved colours and exact supplier suffixes are recognised without a SKU allowlist',()=>{
  for(const [sku,label,want]of [['20-7500','BSC-168 | 20-7500-02 | Tokai Folder Blue 175gsm','Blue'],['26-0510','MS510 Stapler Sky Blue','Sky Blue'],['2306','Light Brown','Light Brown'],['KDIS1004','Photo 3: k.dis.1004whi (40cm).jpg','White'],['K-JWE1007','k.jwe.1007bei.2.jpg','Beige'],['D-DCX6006','d.dcx.6006brn (32cm).jpg','Brown'],['OTHER','k.dis.1004whi.jpg',null],['X','Front view',null],['X','Black and white',null],['X','Whiteboard',null]])assert.equal(publicationColourLabel(sku,label),want);
});
test('repeated angles are one colour; ordinary multi-angle and unlabelled galleries stay galleries',()=>{
  assert.equal(publicationColourGallery('X',images[0],images,['Beige','Beige','Front','Back']),null);
  assert.equal(publicationColourGallery('X',images[0],images,['Front','Side','Top','Back']),null);
  const g=publicationColourGallery('X',images[0],images,['Blue','Blue','Green','Overview']);
  assert.deepEqual(g.options.map(o=>[o.label,o.images.length]),[['Blue',2],['Green',1]]);
});
test('all current completed publication colour families work while the two-angle Beige gallery stays a gallery',()=>{
  let colours=0;
  for(const receipt of publishedReceipts){
    const gallery=publicationColourGallery(receipt.sku,receipt.currentImage,receipt.imageUrls,receipt.imageLabels);
    if(receipt.sku==='K-JWE1007'){assert.equal(gallery,null);continue;}
    assert.ok(gallery,receipt.sku);colours++;
    assert.equal(new Set(gallery.options.map(o=>o.label)).size,gallery.options.length);
    for(const option of gallery.options){const product={...base,sku:receipt.sku,id:receipt.sku,image:receipt.currentImage,images:receipt.imageUrls,publicationColourGallery:gallery};assert.equal(withReviewedColourPhoto(product,option.label).image,option.image);}
  }
  assert.equal(colours,12);
});
for(const destination of ['website','instore'])test(`new ${destination} colour family survives basket save identity and server-owned order image resolution`,async()=>{
  const product={...base,isExtendedRange:destination==='instore'};
  const [enriched]=await attachArchivePublicationGalleries([product],client,destination);
  assert.deepEqual(reviewedColourOptions(enriched).map(o=>o.label),['Blue','Pink','Yellow']);
  let basket=[];
  for(const preference of ['Pink','Yellow'])basket=addBasketLine(basket,{product:withReviewedColourPhoto(enriched,preference),preference,qty:7},{quantityCapForProduct:p=>p.stockOnHand}).items;
  assert.deepEqual(basket.map(line=>line.qty),[7,5]);
  const restored=basket.map(line=>({...line,product:{...product,image:images[0]}}));
  const resolved=await applyPublishedColourChoices(restored,client);
  assert.deepEqual(resolved.map(line=>line.product.image),[images[2],images[3]]);
  for(const item of resolved){assert.equal(item.product.price,31.5);assert.equal(item.product.stockQty,12);assert.equal(item.product.sku,base.sku);assert.equal(item.product.unitsOfIssue,'EACH');}
  assert.equal(restored[0].product.image,images[0]);
});
test('old gallery RPC remains compatible when the label-reader migration is absent',async()=>{
  const calls=[];const old={rpc(name){calls.push(name);return {abortSignal:async()=>name==='website_colour_controls_v1'?{data:[]}:name.endsWith('v2')?{error:{code:'PGRST202'}}:{data:[{sku:gallery.sku,currentImage:images[0],imageUrls:images}]}};}};
  const [result]=await attachArchivePublicationGalleries([base],old,'website');
  assert.deepEqual(result.images,images);assert.equal(result.publicationColourGallery,undefined);assert.equal(calls.length,3);
});
test('wrong main/foreign URLs/unrelated receipt never attach or accept a browser colour manifest',async()=>{
  for(const changed of [{...gallery,currentImage:images[1]},{...gallery,sku:'OTHER'},{...gallery,imageUrls:[images[0],images[1],images[2],images[3].replace('a'.repeat(64),'c'.repeat(64))]}]){
    const bad={rpc(){return {abortSignal:async()=>({data:[changed]})};}};
    assert.deepEqual(await attachArchivePublicationGalleries([base],bad,'website'),[base]);
  }
});
