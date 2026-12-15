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

test('32-0363 retains the seven verified neon pad choices on one shared code',()=>{
  const sku='32-0363';
  const urls=[
  "https://admin.proto.co.za/api/archive-publication-image/1057aecc77a7c2693a3c4f54dbdcc51ed3b2577b37ce8a52c91a129a0194f264/f65d1c1e-46c0-438d-897b-c5add3d71e47/850087e15306aa871568fe688860b5ff624527da3bfa5a29575016db0993be58.png",
  "https://admin.proto.co.za/api/archive-publication-image/1057aecc77a7c2693a3c4f54dbdcc51ed3b2577b37ce8a52c91a129a0194f264/5762a04a-f71a-4eab-934e-5b121204582a/771c86102e2aabdf5732e9316c1d14e3b6d048b077f660270ec038e777bc3224.png",
  "https://admin.proto.co.za/api/archive-publication-image/1057aecc77a7c2693a3c4f54dbdcc51ed3b2577b37ce8a52c91a129a0194f264/53f0eeea-809c-4fe9-b2fe-34e482bb4452/31b52c8d8f35b2f93d301d39d9300f452997148dbb134d1dd11ee6bd2c782650.png",
  "https://admin.proto.co.za/api/archive-publication-image/1057aecc77a7c2693a3c4f54dbdcc51ed3b2577b37ce8a52c91a129a0194f264/1f939eda-88f1-47e1-b0d2-d7153260fc96/5c38b20852a0580b6431616b9257f92d6ebbcac5e0046df983abac829735fb41.png",
  "https://admin.proto.co.za/api/archive-publication-image/1057aecc77a7c2693a3c4f54dbdcc51ed3b2577b37ce8a52c91a129a0194f264/94107d19-ba22-4b9a-8313-d37a4647be01/5d2733f05ee7222e2fb07ddceb232e314e9637fc1df84dd82e4c6cac5dc46a01.png",
  "https://admin.proto.co.za/api/archive-publication-image/1057aecc77a7c2693a3c4f54dbdcc51ed3b2577b37ce8a52c91a129a0194f264/552366ce-809c-4495-8068-6c3dfe328116/4ce7d8fe04933d465b27d483fd0eda7a776bb34893310de15409fa771c3df542.png",
  "https://admin.proto.co.za/api/archive-publication-image/1057aecc77a7c2693a3c4f54dbdcc51ed3b2577b37ce8a52c91a129a0194f264/fc728c3a-f9d9-4028-8606-31f9a7fdd234/212ec0f20d40e0b4f81415ebf9b75d9cbc9dfe709902259cf08464dd18b92a20.png"
];
  const labels=[
  "BSC-057 | 32-0363-22 | Blue NEON 76x76mm  Stick'N Pads",
  "BSC-058 | 32-0363-28 | Lemon NEON 76x76mm  Stick'N Pads",
  "BSC-059 | 32-0363-26 | Lime NEON 76x76mm  Stick'N Pads  - 21167",
  "BSC-060 | 32-0363-25 | Magenta NEON 76x76mm  Stick'N Pads",
  "BSC-061 | 32-0363-29 | Orange NEON 76x76mm  Stick'N Pads",
  "BSC-062 | 32-0363-38 | Pink NEON 76x76mm  Stick'N Pads",
  "BSC-063 | 32-0363-21 | Purple NEON 76x76mm  Stick'N Pads"
];
  const g=publicationColourGallery(sku,urls[0],urls,labels);
  const product={...base,sku,id:sku,code:sku,image:urls[0],images:urls,publicationColourGallery:g};
  const names=['Blue','Lemon','Lime','Magenta','Orange','Pink','Purple'];
  assert.deepEqual(reviewedColourOptions(product).map(o=>o.label),names);
  for(const [i,name] of names.entries()){
    const choice=withReviewedColourPhoto(product,name);
    assert.equal(choice.image,urls[i]);
    assert.equal(choice.sku,sku);
  }
  assert.equal(publicationColourGallery('OTHER',urls[1],urls.slice(1,4),labels.slice(1,4)),null);
  assert.equal(publicationColourGallery(sku,images[0],images.slice(0,3),labels.slice(1,4)),null);
});

test('twenty-one-shade family keeps exact photos and one shared basket stock limit',async()=>{
 const many=Array.from({length:21},(_,i)=>root+`10000000-0000-4000-8000-${String(i).padStart(12,'0')}/`+'b'.repeat(64)+'.png');
 const labels=many.map((_,i)=>`Colour: Shade ${i+1}`);
 const record={sku:'SYNTHETIC-YARN',currentImage:many[0],imageUrls:many,imageLabels:labels};
 const api={rpc(name){if(name==='website_showroom_listing_policy_v1')return Promise.resolve({data:[]});return {abortSignal:async()=>({data:name==='website_colour_controls_v1'?[]:[record]})};}};
 const product={...base,sku:record.sku,id:record.sku,code:record.sku,image:many[0],images:[many[0]]};
 const [enriched]=await attachArchivePublicationGalleries([product],api,'website');
 const options=reviewedColourOptions(enriched);
 assert.equal(options.length,21);
 let basket=[];
 for(const index of [0,10,20]){
  const preference=`Shade ${index+1}`;
  assert.equal(withReviewedColourPhoto(enriched,preference).image,many[index]);
  basket=addBasketLine(basket,{product:withReviewedColourPhoto(enriched,preference),preference,qty:5},{quantityCapForProduct:p=>p.stockOnHand}).items;
 }
 assert.deepEqual(basket.map(x=>x.qty),[5,5,2]);
 const restored=basket.map(line=>({...line,product:{...product,image:many[0]}}));
 const resolved=await applyPublishedColourChoices(restored,api);
 assert.deepEqual(resolved.map(x=>x.product.image),[many[0],many[10],many[20]]);
 for(const line of resolved){assert.equal(line.product.sku,product.sku);assert.equal(line.product.price,31.5);assert.equal(line.product.stockOnHand,12);}
});