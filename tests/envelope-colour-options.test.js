import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationColourGallery} from '../lib/publication-colour-labels.mjs';
import {attachArchivePublicationGalleries} from '../lib/archive-publication-galleries.mjs';
import {reviewedColourOptions,withReviewedColourPhoto} from '../lib/reviewed-colour-options.mjs';
import {addBasketLine} from '../lib/basket-lines.mjs';
import {applyPublishedColourChoices} from '../api/send-order.js';
const sku='20-3537',root='https://admin.proto.co.za/api/archive-publication-image/806b56cb9efcac67af4769c00513b842c1bb74d797fba66dbf7506df06fe4592/';
const ids=['04acd515-cf43-4790-b53a-a3c5a6434be7','100e2689-3f31-44c5-a156-878adc7a71e4','6cb199f3-7ed2-4531-abe3-6beb12dfd0ff','2ef3c002-044f-4c23-8e18-2e707fa16e77'];
const hashes=['9bdcfaac0ab3fea95339d1aec03467d54c4b55a6c12fcac3f14e48df47a7a40e','b3c99436e6a02591d49b16c92abd82e2994672647e3818df027b72e16ee711fb','4559b9cdb0fa20f4b0c30ce6864ba8e451c655e3c16010155fd72d988c407826','0d78e5c6121b5ad71354b9e235f45b12e50924b9caecf36191d2686b948a8107'];
const images=ids.map((id,i)=>root+id+'/'+hashes[i]+'.png');
const labels=['Blue','Clear','Green','Red'];
const gallery={sku,currentImage:images[0],imageUrls:images,imageLabels:labels.map((c,i)=>`BSC-${100+i} | 20-3537-${['02','40','04','03'][i]} | ${c} A5 Plastic Envelope with Stud`)};
const base={id:sku,sku,code:sku,barcode:sku,name:'A5 PLASTIC ENVELOPE W/STUD',price:5,unitsOfIssue:'EACH',stockQty:320,stockOnHand:320,image:images[0],images:[images[0]]};
const client={rpc(name){return name==='website_showroom_listing_policy_v1'?Promise.resolve({data:[]}):{abortSignal:async()=>({data:name==='website_colour_controls_v1'?[]:[gallery]})};}};
test('20-3537 exposes all four saved colours and preserves one exact stock/price/unit source',async()=>{
 const [p]=await attachArchivePublicationGalleries([base],client,'website');
 assert.deepEqual(reviewedColourOptions(p).map(o=>o.label),labels);
 for(const [i,label]of labels.entries()){
  const selected=withReviewedColourPhoto(p,label);assert.equal(selected.image,images[i]);
  for(const field of ['sku','barcode','price','unitsOfIssue','stockQty','stockOnHand'])assert.equal(selected[field],base[field]);
 }
});
test('Clear selection survives basket restoration and server-owned order resolution; stock is shared',async()=>{
 const [p]=await attachArchivePublicationGalleries([base],client,'website');let basket=[];
 for(const label of ['Clear','Red'])basket=addBasketLine(basket,{product:withReviewedColourPhoto(p,label),preference:label,qty:200},{quantityCapForProduct:p=>p.stockQty}).items;
 assert.deepEqual(basket.map(l=>l.qty),[200,120]);
 const restored=JSON.parse(JSON.stringify(basket)).map(line=>({...line,product:{...base}}));
 const result=await applyPublishedColourChoices(restored,client);
 assert.deepEqual(result.map(l=>l.preference),['Clear','Red']);assert.deepEqual(result.map(l=>l.product.image),[images[1],images[3]]);
});
test('Clear mapping cannot be reused for another code or another image',()=>{
 assert.equal(publicationColourGallery('OTHER',images[0],images,gallery.imageLabels).options.some(o=>o.label==='Clear'),false);
 const changed=[...images];changed[1]=changed[1].replace(hashes[1],'a'.repeat(64));
 assert.equal(publicationColourGallery(sku,images[0],changed,gallery.imageLabels).options.some(o=>o.label==='Clear'),false);
});
