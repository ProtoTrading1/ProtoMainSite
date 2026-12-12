import test from 'node:test';
import assert from 'node:assert/strict';
import { attachCatalogueSharedGalleries, reviewedPublicationColourOptions, reviewedPublicationOptionForPreference } from '../lib/reviewed-publication-colours.mjs';
import { withReviewedColourPhoto } from '../lib/reviewed-colour-options.mjs';
import { addBasketLine } from '../lib/basket-lines.mjs';
import { cartPayload, parseCartMutation } from '../api/account-cart.js';

const sku='32-0363', anchor='https://fixture.invalid/32-0363/original.png';
const legacy=[
  ['legacy:blue','Blue','22'],['legacy:lemon','Lemon','28'],['legacy:lime','Lime','26'],
  ['legacy:magenta','Magenta','25'],['legacy:orange','Orange','29'],['legacy:pink','Pink','38'],['legacy:purple','Purple','21'],
].map(([id,label,code])=>({id,label,image:`https://fixture.invalid/32-0363/${code}.png`,aliases:[]}));
const added={id:'10000000-0000-4000-8000-000000000008',label:'Neon Green',image:'https://fixture.invalid/uploads/genuine-neon-green.png',aliases:[]};
const product={id:sku,sku,code:sku,barcode:sku,name:"NEON STICK'N PADS 76 x 76 mm",price:12.5,unitsOfIssue:'EACH',stockQty:8,stockOnHand:8,toOrder:false,image:anchor,images:[anchor,...legacy.map(o=>o.image)]};
const row=(options=legacy,extra={})=>({sku,anchor,revision:4,mainOptionId:null,options,...extra});
const clientFor=(rows, calls=[])=>({rpc(name,args){calls.push({name,args});return Promise.resolve({data:rows});}});

test('Admin gallery extends seven synthetic neon choices by UUID and preserves exact shared product authority',async()=>{
  const calls=[],options=[...legacy,added],source=structuredClone(product);
  const [enriched]=await attachCatalogueSharedGalleries([product],clientFor([row(options)],calls),'website');
  assert.deepEqual(reviewedPublicationColourOptions(enriched).map(o=>[o.id,o.label]),options.map(o=>[o.id,o.label]));
  assert.equal(calls.length,1);assert.deepEqual(calls[0].args,{action:'read',body:{destination:'website',skus:[sku]}});
  for(const key of ['sku','id','code','barcode','price','unitsOfIssue','stockQty','stockOnHand','toOrder'])assert.equal(enriched[key],source[key],key);
  assert.equal(enriched.publicationColourGallery.anchor,anchor);
  assert.equal(enriched.publicationColourGallery.currentImage,anchor,'null main restores the immutable original');
  assert.deepEqual(enriched.publicationColourGallery.options.map(o=>o.image),options.map(o=>o.image));
  assert.deepEqual(product,source,'attaching display metadata does not mutate the source product');
});

test('renamed legacy colours retain their original option identity and alias after restore',async()=>{
  const renamed=legacy.map(o=>o.id==='legacy:lemon'?{...o,label:'Bright Citrus',aliases:['Lemon']}:o);
  const [enriched]=await attachCatalogueSharedGalleries([product],clientFor([row(renamed,{mainOptionId:'legacy:magenta'})]),'website');
  const options=reviewedPublicationColourOptions(enriched);
  assert.equal(options.find(o=>o.id==='legacy:lemon').label,'Bright Citrus');
  assert.deepEqual(options.find(o=>o.id==='legacy:lemon').aliases,['Lemon']);
  assert.equal(enriched.publicationColourGallery.currentImage,legacy[3].image);
  const [restored]=await attachCatalogueSharedGalleries([product],clientFor([row(renamed,{mainOptionId:null})]),'website');
  assert.equal(restored.publicationColourGallery.currentImage,anchor);
  assert.equal(reviewedPublicationColourOptions(restored).find(o=>o.id==='legacy:lemon').id,'legacy:lemon');
});

test('duplicate option identities, repeated URLs and invalid main identity fail closed without price or stock changes',async()=>{
  const duplicates=[...legacy.slice(0,6),{...legacy[6],id:legacy[0].id}];
  const before={...product};
  const [invalid]=await attachCatalogueSharedGalleries([product],clientFor([row(duplicates)]),'website');
  assert.equal(invalid.publicationColourGallery,undefined,'an optional malformed catalogue row is ignored');
  assert.deepEqual(reviewedPublicationColourOptions(invalid),[],'unverified metadata cannot create synthetic choices');
  await assert.rejects(attachCatalogueSharedGalleries([product],clientFor([row(duplicates)]),'website',{strict:true}),/could not be verified/i);
  for(const key of ['sku','price','stockQty','stockOnHand','unitsOfIssue'])assert.equal(invalid[key],before[key]);
  const duplicateImage=[...legacy.slice(0,6),{...legacy[6],image:legacy[0].image}];
  const [invalidImage]=await attachCatalogueSharedGalleries([product],clientFor([row(duplicateImage)]),'website');
  assert.equal(invalidImage.publicationColourGallery,undefined);
  const [badMain]=await attachCatalogueSharedGalleries([product],clientFor([row(legacy,{mainOptionId:'missing'})]),'website');
  assert.equal(badMain.publicationColourGallery,undefined);
  await assert.rejects(attachCatalogueSharedGalleries([product],clientFor([row(legacy,{mainOptionId:'missing'})]),'website',{strict:true}),/could not be verified/i);
});

test('stable option ID wins over a renamed customer label and aliases resolve legacy labels',async()=>{
  const renamed=legacy.map(o=>o.id==='legacy:lemon'?{...o,label:'Bright Citrus',aliases:['Lemon']}:o);
  const [enriched]=await attachCatalogueSharedGalleries([product],clientFor([row(renamed)]),'website');
  assert.equal(reviewedPublicationOptionForPreference(enriched,'Obsolete label','legacy:lemon').label,'Bright Citrus');
  assert.equal(reviewedPublicationOptionForPreference(enriched,'Lemon').id,'legacy:lemon');
  assert.equal(reviewedPublicationOptionForPreference(enriched,'No such option','unknown-id'),null);
  await assert.rejects(attachCatalogueSharedGalleries([product],clientFor([row(renamed,{anchor:'https://stale.invalid/main.png'})]),'website',{strict:true}),/anchor changed/i);
});

test('a selected stable option ID survives basket save, restore and customer-label rename',async()=>{
  const renamed=legacy.map(o=>o.id==='legacy:lemon'?{...o,label:'Bright Citrus',aliases:['Lemon']}:o);
  const [enriched]=await attachCatalogueSharedGalleries([product],clientFor([row(renamed)]),'website');
  const selected=withReviewedColourPhoto(enriched,'Lemon','legacy:lemon');
  let basket=addBasketLine([],{product:selected,preference:'Lemon',preferenceId:'legacy:lemon',qty:2},{quantityCapForProduct:p=>p.stockQty}).items;
  const now=1800000000000;
  const mutation=parseCartMutation({mode:'save',revision:1,activityAt:now,items:basket},{now});
  const saved=cartPayload({items:mutation.items,revision:2,activity_at:now});
  assert.equal(saved.items[0].preferenceId,'legacy:lemon');
  assert.equal(saved.items[0].preference,'Lemon');
  const restored=withReviewedColourPhoto(enriched,saved.items[0].preference,saved.items[0].preferenceId);
  assert.equal(restored.image,legacy[1].image);
  assert.equal(restored.selectedColourLabel,'Bright Citrus');
  assert.equal(restored.sku,sku);assert.equal(restored.price,product.price);assert.equal(restored.stockQty,product.stockQty);
});

test('sold-out family metadata remains separate and retains the exact leading-zero SKU',async()=>{
  const soldSku='14-0505', soldAnchor='https://fixture.invalid/14-0505/original.png';
  const sold={...product,id:soldSku,sku:soldSku,code:soldSku,barcode:soldSku,image:soldAnchor,images:[soldAnchor,'https://fixture.invalid/14-0505/blue.png'],stockQty:0,stockOnHand:0};
  const soldOptions=[{id:'legacy:'+soldAnchor,label:'Blue',image:soldAnchor,aliases:[]},{id:'legacy:https://fixture.invalid/14-0505/blue.png',label:'Pink',image:'https://fixture.invalid/14-0505/blue.png',aliases:[]}];
  const calls=[];const [changed,untouched]=await attachCatalogueSharedGalleries([product,sold],clientFor([row([...legacy,added]),{sku:soldSku,anchor:soldAnchor,revision:1,mainOptionId:null,options:soldOptions}],calls),'website');
  assert.equal(changed.publicationColourGallery.options.length,8);
  assert.equal(untouched.sku,'14-0505');assert.equal(untouched.stockQty,0);assert.equal(untouched.stockOnHand,0);
  assert.equal(calls[0].args.body.skus[1],'14-0505');
});
