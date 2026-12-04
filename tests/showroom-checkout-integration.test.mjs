import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveAuthoritativePrices} from '../api/send-order.js';
import {validateShowroomStockObservation} from '../lib/showroom-live-stock.mjs';
import families from '../lib/reviewed-publication-colours.json' with {type:'json'};
const images=families.find(f=>f.sku==='14-0505').options.slice(0,2).map(o=>o.image);
test('real checkout resolver rechecks whole listing and preserves unavailable colours at zero stock',async()=>{
 let hidden=false,allowZeroStock=true;
 const rows=['SINGLE','MULTI'].map(sku=>({sku,barcode:sku,title:'Test '+sku,price:10,units_of_issue:'EACH',min_order_qty:1,available_stock:0,stock_qty:0,to_order:false,image_url_one:images[0]}));
 const index={from(){return {select(){return this;},in(){return Promise.resolve({data:rows,error:null});}};},rpc(name,args){
  const skus=args.p_body?.skus||[];let data;
  if(name==='get_website_product_availability')data=[];
  else if(name==='website_showroom_listing_policy_v1')data=skus.map(sku=>({sku,hidden,allowZeroStock,revision:1}));
  else if(name==='website_colour_controls_v1')data=skus.map(sku=>({sku,currentImage:images[0],controls:images.map((image,i)=>({image,description:i?'Test Green':'Test Blue',unavailable:i===0,revision:1}))}));
  else if(name==='loader_archive_publication_galleries_v2')data=skus.filter(sku=>sku==='MULTI').map(sku=>({sku,currentImage:images[0],imageUrls:images,imageLabels:['Blue','Green']}));
  else throw Error('Unexpected RPC '+name);
  const promise=Promise.resolve({data,error:null});promise.abortSignal=()=>promise;return promise;
 }};
 const readStock=async codes=>new Map(codes.map(code=>[code,validateShowroomStockObservation(code,{CODE:code,UNITS:'EACH',ONHAND:0,BOOKED:0})]));
 const order=(sku,preference)=>resolveAuthoritativePrices([{qty:1,...(preference?{preference}:{}),product:{sku,showroomHidden:false,showroomAllowZeroStock:true,checkoutSnapshot:{unitPrice:10,stockQty:0}}}],{index,readStock,classify:async()=>new Set()});
 for(const sku of ['SINGLE','MULTI']){
  hidden=true;await assert.rejects(()=>order(sku,sku==='MULTI'?'Green':null),e=>e.status===409&&/hidden/.test(e.message));
  hidden=false;const accepted=await order(sku,sku==='MULTI'?'Green':null);assert.equal(accepted[0].product.stockQty,0);assert.equal(accepted[0].product.toOrder,true);assert.equal(accepted[0].product.availability.canOrder,true);
  if(sku==='MULTI'){assert.equal(accepted[0].product.image,images[1]);assert.equal(accepted[0].preference,'Green');await assert.rejects(()=>order(sku,'Blue'),e=>e.status===409&&/unavailable/.test(e.message));}
 }
 allowZeroStock=false;assert.notEqual((await order('SINGLE'))[0].product.toOrder,true);
});
