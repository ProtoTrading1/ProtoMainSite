import { numericSkuMatchRank, numericSkuPrefix, literalSkuCandidate } from '../src/lib/identifierNormalize.js';
import {createSchoolCatalogueCache} from '../src/lib/schoolCatalogueCache.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {schoolCategoryForProduct} from '../src/lib/schoolCollection.js';
import {scrubCachedShowroomStock} from '../src/lib/catalogueStockFreshness.js';
import {filterSchoolCollection} from '../src/lib/schoolCollection.js';
import {applyCollection,justAddedStockObserved} from '../src/lib/collectionFilter.js';
const product=(now,qty=12)=>({sku:'TEST-SCHOOL',id:'TEST-SCHOOL',code:'TEST-SCHOOL',barcode:'TEST-SCHOOL',name:'A4 college exercise book',categoryPath:['Stationery'],schoolCollection:{ready:true,booksEligible:true},stockSource:'positill_live',stockCheckedAt:new Date(now).toISOString(),stockQty:qty,stockOnHand:qty,stockUnitConfigured:true,price:10,unitsOfIssue:'PACK 5'});
async function actualSchoolClient(t,{now,stored=null,load}){
 const storage=new Map(stored?[['proto_catalog_v15',JSON.stringify(stored)]]:[]),previous=globalThis.localStorage;
 globalThis.localStorage={getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
 t.after(()=>{if(previous===undefined)delete globalThis.localStorage;else globalThis.localStorage=previous;});
 t.mock.method(Date,'now',()=>now.value);
 const source=(await readFile(new URL('../src/lib/products.js',import.meta.url),'utf8')).replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*/gm,'').replace(/\bexport /g,'');
 const deps={numericSkuMatchRank,numericSkuPrefix,literalSkuCandidate,createSchoolCatalogueCache,schoolCategoryForProduct,filterSchoolCollection,scrubCachedShowroomStock,authenticatedGetJson:async url=>({response:{ok:true},data:await load(url)}),getFeaturedProducts:async()=>['8640000255'],invalidateFeaturedCache:()=>{},getActiveTaxonomy:()=>[],preloadProductImages:()=>{},fuzzyFilter:p=>p,applyCollection,justAddedStockObserved,sortNewArrivals:p=>p,isIdentifierQuery:query=>/^\d{10}$/.test(query),expandBarcodeSiblings:(_pool,p)=>p,groupProductsByBarcode:p=>p,spotlightChristmasPenCode:p=>p,resolveNavPathForProducts:path=>path,productCountKey:path=>path.join('/'),inferMotarroPathFromRow:()=>[],isMotarroBrowsePath:()=>false,isMotarroProduct:()=>false,motarroPathMatchesFilter:()=>false,applySkuOrder:p=>p,lookupSortOrder:()=>[]};
 return new Function('deps',`const {${Object.keys(deps).join(',')}}=deps;\n${source}\nreturn {refreshSchoolCollection,subscribeCatalogRefresh,invalidateProductCache,fetchProducts,refreshProductCache,fetchProductPage,fetchCategoryCounts,fetchProductsBySkus,fetchIdentifierProducts};`)(deps);
}


test('scoped pages/counts coalesce200rowsafter31seconds and never download full catalogue for category switches',async t=>{
 const now={value:100000};const calls=[];let finish;
 const client=await actualSchoolClient(t,{now,load:async url=>{calls.push(url);if(calls.length===2)await new Promise(resolve=>{finish=resolve;});return Array.from({length:200},(_,index)=>({...product(now.value),sku:`TEST-${index}`,id:`TEST-${index}`}));}});
 assert.equal((await client.fetchProductPage({collection:'back-to-school'})).total,200);now.value+=31000;
 const page=client.fetchProductPage({collection:'back-to-school',schoolCategory:'books'}),counts=client.fetchCategoryCounts({collection:'back-to-school'});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(calls.length,2);finish();
 assert.equal((await page).total,200);assert.equal((await counts)[''],200);assert.ok(calls.every(url=>url==='/api/products?collection=back-to-school'));
});
test('cold persisted pre-policy full catalogue cannot seed or block the scoped response',async t=>{
 const now={value:100000};const old={...product(now.value-60000)};delete old.schoolCollection;let finish;const calls=[];
 const client=await actualSchoolClient(t,{now,stored:{data:[old],ts:now.value-1000},load:async url=>{calls.push(url);await new Promise(resolve=>{finish=resolve;});return [product(now.value)];}});
 let settled=false;const page=client.fetchProductPage({collection:'back-to-school'}).finally(()=>{settled=true;});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(settled,false);assert.deepEqual(calls,['/api/products?collection=back-to-school']);finish();assert.equal((await page).total,1);
});
test('separate scoped cache cannot truncate an ordinary thousands-row catalogue or alter Just Added',async t=>{
 const now={value:100000};const all=Array.from({length:7879},(_,i)=>({...product(now.value),sku:`MAIN-${i}`,id:`MAIN-${i}`,isNew:i<3}));const calls=[];
 const client=await actualSchoolClient(t,{now,load:async url=>{calls.push(url);return url.includes('collection=')?[product(now.value)]:all;}});
 assert.equal((await client.fetchProductPage({collection:'back-to-school'})).total,1);
 assert.equal((await client.fetchProducts()).length,7879);assert.equal((await client.fetchProductPage({collection:'just-added',sort:'name-asc'})).total,3);
 assert.equal((await client.fetchProductPage({collection:'back-to-school'})).total,1);assert.deepEqual(calls,['/api/products?collection=back-to-school','/api/products']);
});
test('expired failed or HTTP-success-oldproof reads settle without subscriber loops; explicit scoped retry recovers once',async t=>{
 const now={value:100000};let mode='fresh',calls=0,events=0;
 const client=await actualSchoolClient(t,{now,load:async()=>{calls++;if(mode==='offline')throw Error('offline');return [product(now.value-(mode==='stale'?31000:0))];}});
 const unsubscribe=client.subscribeCatalogRefresh(()=>{events++;});t.after(unsubscribe);
 await client.fetchProductPage({collection:'back-to-school'});now.value+=31000;mode='stale';
 await assert.rejects(client.fetchProductPage({collection:'back-to-school'}),/School collection unavailable/);
 await assert.rejects(client.fetchCategoryCounts({collection:'back-to-school'}),/School collection unavailable/);assert.equal(calls,2);assert.equal(events,0);
 mode='offline';await assert.rejects(client.refreshSchoolCollection(),/School collection unavailable/);await assert.rejects(client.fetchCategoryCounts({collection:'back-to-school'}),/School collection unavailable/);assert.equal(calls,3);
 mode='fresh';await client.refreshSchoolCollection();assert.equal((await client.fetchProductPage({collection:'back-to-school'})).total,1);assert.equal(calls,4);assert.equal(events,0);
});
test('invalidation isolates pending old scoped reads and cannot clear new page/count coalescing',async t=>{
 const now={value:100000};let calls=0,oldFinish,newFinish;
 const client=await actualSchoolClient(t,{now,load:async()=>{const call=++calls;if(call===1)await new Promise(resolve=>{oldFinish=resolve;});if(call===2)await new Promise(resolve=>{newFinish=resolve;});return [product(now.value,call)];}});
 const old=client.fetchProductPage({collection:'back-to-school'}),rejected=assert.rejects(old,/cancelled/);await new Promise(resolve=>setImmediate(resolve));
 client.invalidateProductCache();const page=client.fetchProductPage({collection:'back-to-school'}),counts=client.fetchCategoryCounts({collection:'back-to-school'});await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,2);
 oldFinish();await rejected;newFinish();assert.equal((await page).products[0].stockQty,2);assert.equal((await counts)[''],1);assert.equal(calls,2);
});
test('fresh observed zero remains needs-checking without inventing availability',async t=>{
 const now={value:100000};const client=await actualSchoolClient(t,{now,load:async()=>[product(now.value,0)]});
 assert.equal((await client.fetchProductPage({collection:'back-to-school'})).total,0);assert.equal((await client.fetchProductPage({collection:'back-to-school',schoolAvailability:'needs-checking'})).total,1);
});

test('Just Added page and counts share the bounded full-catalogue refresh after expiry; zero and unknown remain distinct',async t=>{
 const now={value:100000};let calls=0,mode='fresh';let resume;
 const row=(sku,qty,props={})=>({...product(now.value,qty),sku,id:sku,barcode:sku,code:sku,isNew:true,...props});
 const client=await actualSchoolClient(t,{now,load:async url=>{
   assert.equal(url,'/api/products');calls++;
   if(mode==='waiting')await new Promise(resolve=>{resume=resolve;});
   if(mode==='unavailable')return [row('RECENT',null,{stockSource:'unavailable',stockCheckedAt:null})];
   return [row('RECENT',12),row('ZERO',0),row('UNKNOWN',null,{stockSource:'unavailable',stockCheckedAt:null})];
 }});
 assert.equal((await client.fetchProductPage({collection:'just-added',sort:'name-asc'})).total,1);
 assert.equal((await client.fetchCategoryCounts({collection:'just-added'}))[''],1); assert.equal(calls,1);
 now.value+=31000;mode='waiting';
 const page=client.fetchProductPage({collection:'just-added',sort:'name-asc'}),counts=client.fetchCategoryCounts({collection:'just-added'});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,2);resume();
 assert.equal((await page).total,1);assert.equal((await counts)[''],1);
 now.value+=31000;mode='unavailable';
 await assert.rejects(client.fetchProductPage({collection:'just-added',sort:'name-asc'}),/stock could not be verified/);
 assert.equal(calls,3);
 await assert.rejects(client.fetchCategoryCounts({collection:'just-added'}),/stock could not be verified/);
 assert.equal(calls,3);
 mode='fresh';await client.refreshProductCache({maxAgeMs:0});
 assert.equal((await client.fetchProductPage({collection:'just-added',sort:'name-asc'})).total,1);assert.equal(calls,4);
 assert.equal((await client.fetchProductPage({sort:'name-asc'})).total,3);
});
