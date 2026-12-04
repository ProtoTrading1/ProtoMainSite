import test from 'node:test';
import assert from 'node:assert/strict';
import families from '../lib/reviewed-publication-colours.json' with { type: 'json' };
import {reviewedColourOptions,withReviewedColourPhoto,reviewedColourOrderImage} from '../lib/reviewed-colour-options.mjs';
import {addBasketLine} from '../lib/basket-lines.mjs';
import {parseCartMutation,cartPayload} from '../api/account-cart.js';
import {resolveAuthoritativePrices} from '../api/send-order.js';
const family=families[0];
const product={id:family.sku,sku:family.sku,code:family.sku,barcode:family.sku,name:'SUSPENSION FILES | 25PCS',price:55,minQty:1,unitsOfIssue:'5PC',stockOnHand:21,stockQty:21,image:family.canonicalMainImage,images:family.options.map(o=>o.image)};

test('all seven completed suspension-file colours retain their own photo and shared identity',()=>{
  assert.deepEqual(reviewedColourOptions(product).map(o=>o.label),['Blue','Green','Orange','Pink','Purple','Red','Yellow']);
  for(const option of family.options){
    const selected=withReviewedColourPhoto(product,option.label);
    for(const field of ['sku','id','barcode','price','unitsOfIssue','stockOnHand','stockQty'])assert.equal(selected[field],product[field]);
    assert.equal(selected.image,option.image);
    assert.equal(reviewedColourOptions(selected).length,7);
    assert.equal(reviewedColourOrderImage(product.sku,product.image,option.label),option.image);
  }
});

test('colour lines survive account serialization, reload and a combined 21-unit cap',()=>{
  let items=[];
  for(const [preference,qty] of [['Green',10],['Pink',10],['Yellow',10]])items=addBasketLine(items,{product:withReviewedColourPhoto(product,preference),preference,qty},{quantityCapForProduct:p=>p.stockOnHand}).items;
  assert.deepEqual(items.map(i=>i.qty),[10,10,1]);
  const now=1800000000000;
  const saved=cartPayload({items:parseCartMutation({mode:'save',revision:1,activityAt:now,items},{now}).items,revision:2,activity_at:now});
  assert.deepEqual(saved.items.map(i=>i.preference),['Green','Pink','Yellow']);
  for(const item of saved.items){
    const hydrated=withReviewedColourPhoto(product,item.preference);
    assert.equal(item.product.image,hydrated.image);
    assert.equal(item.product.price,55);
    assert.equal(item.product.unitsOfIssue,'5PC');
  }
});

test('hidden, partial, duplicate, replaced and unrelated galleries never become colour variants',()=>{
  for(const p of [{...product,imageStatus:'hidden'},{...product,isVariantGroup:true},{...product,sku:'OTHER'},{...product,image:'https://untrusted.invalid/main.png'},{...product,images:product.images.slice(0,6)},{...product,images:product.images.map(()=>product.image)}])assert.deepEqual(reviewedColourOptions(p),[]);
  assert.equal(reviewedColourOrderImage(product.sku,'https://untrusted.invalid/main.png','Green'),'https://untrusted.invalid/main.png');
  assert.equal(reviewedColourOrderImage(product.sku,product.image,undefined),product.image);
});

test('actual checkout restores trusted colour images and authoritative price/unit without accepting client images',async()=>{
  const oldFetch=globalThis.fetch,oldUrl=process.env.VITE_STOCK_SUPABASE_URL,oldKey=process.env.VITE_STOCK_SUPABASE_KEY;
  process.env.VITE_STOCK_SUPABASE_URL='https://synthetic-checkout.invalid';process.env.VITE_STOCK_SUPABASE_KEY='synthetic';
  const stock={sku:product.sku,barcode:product.sku,title:product.name,price:55,units_of_issue:'5PC',min_order_qty:1,available_stock:21,stock_qty:21,image_url_one:product.image};
  globalThis.fetch=async input=>{const u=new URL(typeof input==='string'?input:input.url);assert.equal(u.hostname,'synthetic-checkout.invalid');const data=u.pathname.endsWith('/website_stock')?[stock]:u.pathname.endsWith('/get_website_product_availability')||(u.pathname.endsWith('/website_colour_controls_v1')||u.pathname.endsWith('/website_showroom_listing_policy_v1'))?[]:null;assert.notEqual(data,null);return new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});};
  try{
    const items=await resolveAuthoritativePrices(['Blue','Pink','Yellow'].map(preference=>({qty:1,preference,product:{sku:product.sku,price:0.01,image:'https://untrusted.invalid/wrong.png',checkoutSnapshot:{unitPrice:55,stockQty:21}}})),{classify:async()=>new Set()});
    for(const item of items){assert.equal(item.product.image,withReviewedColourPhoto(product,item.preference).image);assert.equal(item.product.price,55);assert.equal(item.product.unitsOfIssue,'5PC');assert.equal(item.product.sku,product.sku);}
  }finally{globalThis.fetch=oldFetch;for(const [key,value]of [['VITE_STOCK_SUPABASE_URL',oldUrl],['VITE_STOCK_SUPABASE_KEY',oldKey]]){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
});
