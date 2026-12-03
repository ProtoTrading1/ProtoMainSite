import test from 'node:test';
import assert from 'node:assert/strict';
import {visibleSupplierProducts} from '../lib/supplier-customer-visibility.mjs';
import {visibleInstoreSupplierProducts} from '../api/_supplier-customer-visibility.js';

const now=100000,stamp=new Date(now).toISOString();
test('customer results retain Excel stock and fresh positive Positill stock, hide unsupported supplier items and preserve unrelated products',()=>{
 const rows=[{sku:'B-BOW2104',stockQty:0},{sku:'KANK3101',stockQty:3,stockSource:'positill_live',stockCheckedAt:stamp},{sku:'KBEL1001',stockQty:0},{sku:'KBRA2014',stockQty:10},{sku:'OTHER',stockQty:0}];
 const before=structuredClone(rows);
 assert.deepEqual(visibleSupplierProducts(rows,{now}).map(row=>row.sku),['B-BOW2104','KANK3101','OTHER']);
 assert.deepEqual(rows,before);
 assert.deepEqual(visibleSupplierProducts([{sku:'KANK3101',stockQty:3,stockSource:'positill_live',stockCheckedAt:new Date(now-40000).toISOString()}],{now}),[]);
});
test('unavailable supplier variants disappear without changing unrelated choices or removing their Admin originals',()=>{
 const rows=[{sku:'GROUP',isVariantGroup:true,variants:[{sku:'KANK3101',stockQty:0},{sku:'B-BOW2104',stockQty:0}]},{sku:'EMPTY',isVariantGroup:true,variants:[{sku:'KANK3101',stockQty:0}]}];
 const result=visibleSupplierProducts(rows,{now});
 assert.equal(result.length,1);assert.equal(result[0].variants.length,1);assert.equal(result[0].variants[0].sku,'B-BOW2104');assert.equal(result[0].variantCount,1);
 assert.equal(rows[0].variants.length,2);assert.equal(rows[1].variants.length,1);
});
test('Instore visibility uses one bounded read-only batch for unlisted supplier codes and retains prices, units and photos',async()=>{
 const rows=[{sku:'B-BOW2104',stockQty:0,price:49.5,unitsOfIssue:'EACH',image:'unchanged.jpg'},{sku:'KANK3101',stockQty:99,price:12,unitsOfIssue:'4PC',image:'existing.jpg'},{sku:'KBEL1001',stockQty:99},{sku:'OTHER',stockQty:0}];
 const before=structuredClone(rows);let reads=0;
 const result=await visibleInstoreSupplierProducts(rows,{now:()=>now,readStock:async codes=>{
  reads++;assert.deepEqual(codes,['KANK3101','KBEL1001']);
  return new Map(codes.map(code=>[code,{sourceCode:code,stockSource:'positill_live',qty:code==='KANK3101'?3:0,stockCheckedAt:stamp}]));
 }});
 assert.equal(reads,1);assert.deepEqual(result.map(row=>row.sku),['B-BOW2104','KANK3101','OTHER']);
 for(const field of ['price','unitsOfIssue','image'])assert.equal(result[1][field],rows[1][field]);
 assert.equal(result[1].stockQty,3);assert.deepEqual(rows,before);
 const unavailable=await visibleInstoreSupplierProducts(rows,{now:()=>now,readStock:async()=>{throw Error('offline');}});
 assert.deepEqual(unavailable.map(row=>row.sku),['B-BOW2104','OTHER']);
});
