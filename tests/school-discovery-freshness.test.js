import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {schoolCategoryForProduct} from '../src/lib/schoolCollection.js';
import {scrubCachedShowroomStock} from '../src/lib/catalogueStockFreshness.js';
import {filterSchoolCollection} from '../src/lib/schoolCollection.js';
import {applyCollection} from '../src/lib/collectionFilter.js';
const product=(now,qty=12)=>({sku:'TEST-SCHOOL',id:'TEST-SCHOOL',code:'TEST-SCHOOL',barcode:'TEST-SCHOOL',name:'A4 college exercise book',categoryPath:['Stationery'],schoolCollection:{ready:true,booksEligible:true},stockSource:'positill_live',stockCheckedAt:new Date(now).toISOString(),stockQty:qty,stockOnHand:qty,stockUnitConfigured:true,price:10,unitsOfIssue:'PACK 5'});
async function actualSchoolClient(t,{now,stored=null,load}){
 const storage=new Map(stored?[['proto_catalog_v15',JSON.stringify(stored)]]:[]),previous=globalThis.localStorage;
 globalThis.localStorage={getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
 t.after(()=>{if(previous===undefined)delete globalThis.localStorage;else globalThis.localStorage=previous;});
 t.mock.method(Date,'now',()=>now.value);
 const source=(await readFile(new URL('../src/lib/products.js',import.meta.url),'utf8')).replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*/gm,'').replace(/\bexport /g,'');
 const deps={schoolCategoryForProduct,filterSchoolCollection,scrubCachedShowroomStock,authenticatedGetJson:async url=>({response:{ok:true},data:await load(url)}),getFeaturedProducts:async()=>['8640000255'],invalidateFeaturedCache:()=>{},getActiveTaxonomy:()=>[],preloadProductImages:()=>{},fuzzyFilter:p=>p,applyCollection,sortNewArrivals:p=>p,isIdentifierQuery:query=>/^\d{10}$/.test(query),expandBarcodeSiblings:(_pool,p)=>p,groupProductsByBarcode:p=>p,spotlightChristmasPenCode:p=>p,resolveNavPathForProducts:path=>path,productCountKey:path=>path.join('/'),inferMotarroPathFromRow:()=>[],isMotarroBrowsePath:()=>false,isMotarroProduct:()=>false,motarroPathMatchesFilter:()=>false,applySkuOrder:p=>p,lookupSortOrder:()=>[]};
 return new Function('deps',`const {${Object.keys(deps).join(',')}}=deps;\n${source}\nreturn {subscribeCatalogRefresh,invalidateProductCache,fetchProducts,refreshProductCache,fetchProductPage,fetchCategoryCounts,fetchProductsBySkus,fetchIdentifierProducts};`)(deps);
}

test('actual BTS pages and counts coalesce a fresh discovery after31seconds and retain stocked results',async t=>{
 const now={value:100000};let calls=0;let finish;
 const client=await actualSchoolClient(t,{now,load:async()=>{calls++;if(calls===2)await new Promise(resolve=>{finish=resolve;});return Array.from({length:200},(_,index)=>({...product(now.value),sku:`TEST-${index}`,id:`TEST-${index}`}));}});
 assert.equal((await client.fetchProductPage({collection:'back-to-school'})).total,200);
 now.value+=31000;
 const page=client.fetchProductPage({collection:'back-to-school',schoolCategory:'books'});
 const counts=client.fetchCategoryCounts({collection:'back-to-school'});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,2);finish();
 assert.equal((await page).total,200);assert.equal((await counts)[''],200);assert.equal(calls,2);
});
test('cold pre-policy persistent cache waits for current authenticated response before BTS filtering',async t=>{
 const now={value:100000};const old={...product(now.value-60000)};delete old.schoolCollection;let finish,calls=0;
 const client=await actualSchoolClient(t,{now,stored:{data:[old],ts:now.value-1000},load:async()=>{calls++;await new Promise(resolve=>{finish=resolve;});return [product(now.value)];}});
 let settled=false;const result=client.fetchProductPage({collection:'back-to-school'}).finally(()=>{settled=true;});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(settled,false);assert.equal(calls,1);finish();assert.equal((await result).total,1);
});
test('expired memory/persistence plus network failure reports unavailable rather than an empty school range',async t=>{
 const now={value:100000};let offline=false;const client=await actualSchoolClient(t,{now,load:async()=>{if(offline)throw Error('offline');return [product(now.value)];}});
 await client.fetchProductPage({collection:'back-to-school'});offline=true;now.value+=31000;
 await assert.rejects(client.fetchProductPage({collection:'back-to-school'}),/School collection unavailable/);
 await assert.rejects(client.fetchCategoryCounts({collection:'back-to-school'}),/School collection unavailable/);
});
test('cold persisted stock cannot turn a failed authenticated read into empty school results',async t=>{
 const now={value:100000};const client=await actualSchoolClient(t,{now,stored:{data:[product(now.value-60000)],ts:now.value-1000},load:async()=>{throw Error('offline');}});
 await assert.rejects(client.fetchProductPage({collection:'back-to-school'}),/School collection unavailable/);
});
test('slow response cannot renew expired source proofs using arrival time or spin refresh requests',async t=>{
 const now={value:100000};let calls=0;const client=await actualSchoolClient(t,{now,load:async()=>{calls++;return [product(now.value-31000)];}});
 await assert.rejects(client.fetchProductPage({collection:'back-to-school'}),/School collection unavailable/);assert.equal(calls,1);
});
test('a freshly observed genuine zero remains an empty available range and appears under needs-checking',async t=>{
 const now={value:100000};let calls=0;const client=await actualSchoolClient(t,{now,load:async()=>{calls++;return [product(now.value,0)];}});
 assert.equal((await client.fetchProductPage({collection:'back-to-school'})).total,0);
 assert.equal((await client.fetchProductPage({collection:'back-to-school',schoolAvailability:'needs-checking'})).total,1);assert.equal(calls,1);
});
test('unrelated stale and separately preserved floral observations do not expire fresh school discovery',async t=>{
 const now={value:100000};const stale={...product(now.value-60000),sku:'OTHER',name:'Original flower',barcode:'8626000794',categoryPath:['Flowers'],schoolCollection:{ready:true}};
 const client=await actualSchoolClient(t,{now,load:async()=>[stale,product(now.value)]});
 assert.equal((await client.fetchProductPage({collection:'back-to-school'})).total,1);
 assert.equal((await client.fetchCategoryCounts({collection:'back-to-school'}))[''],1);
});
test('cache invalidation isolates new discovery and late old requests cannot replace data or clear new coalescing',async t=>{
 const now={value:100000};let calls=0,oldFinish,newFinish;
 const client=await actualSchoolClient(t,{now,load:async()=>{const call=++calls;if(call===2)await new Promise(resolve=>{oldFinish=resolve;});if(call===3)await new Promise(resolve=>{newFinish=resolve;});return [product(now.value,call)];}});
 await client.fetchProductPage({collection:'back-to-school'});now.value+=31000;
 const old=client.fetchProductPage({collection:'back-to-school'});const oldRejected=assert.rejects(old,/cancelled/);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,2);
 client.invalidateProductCache();
 const current=client.fetchProductPage({collection:'back-to-school'});
 const counts=client.fetchCategoryCounts({collection:'back-to-school'});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,3);
 oldFinish();await oldRejected;
 const another=client.fetchCategoryCounts({collection:'back-to-school'});await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,3);
 newFinish();assert.equal((await current).products[0].stockQty,3);assert.equal((await counts)[''],1);assert.equal((await another)[''],1);assert.equal(calls,3);
 assert.equal((await client.fetchProducts())[0].stockQty,3);
});
test('offline fallback does not notify subscribers or loop page/count requests; a real retry notifies once',async t=>{
 const now={value:100000};let offline=false,calls=0,events=0;const pending=[];
 const client=await actualSchoolClient(t,{now,load:async()=>{calls++;if(offline)throw Error('offline');return [product(now.value)];}});
 await client.fetchProductPage({collection:'back-to-school'});
 const unsubscribe=client.subscribeCatalogRefresh(()=>{
  events++;
  if(events<4)pending.push(Promise.allSettled([client.fetchProductPage({collection:'back-to-school'}),client.fetchCategoryCounts({collection:'back-to-school'})]));
 });t.after(unsubscribe);
 now.value+=31000;offline=true;
 await assert.rejects(client.fetchProductPage({collection:'back-to-school'}),/School collection unavailable/);
 await new Promise(resolve=>setImmediate(resolve));await Promise.all(pending);await new Promise(resolve=>setImmediate(resolve));
 assert.equal(events,0);assert.equal(calls,2);assert.equal((await client.fetchProducts())[0].stockQty,null);
 offline=false;await client.refreshProductCache({maxAgeMs:0});await Promise.all(pending);
 assert.equal(events,1);assert.equal(calls,3);assert.equal((await client.fetchCategoryCounts({collection:'back-to-school'}))[''],1);
});
test('successful response with expired school proof settles unavailable without subscriber retry loops',async t=>{
 const now={value:100000};let stale=false,calls=0,events=0;const pending=[];
 const client=await actualSchoolClient(t,{now,load:async()=>{calls++;return [product(now.value-(stale?31000:0))];}});
 await client.fetchProductPage({collection:'back-to-school'});
 const unsubscribe=client.subscribeCatalogRefresh(()=>{
  events++;
  if(events<5)pending.push(Promise.allSettled([client.fetchProductPage({collection:'back-to-school'}),client.fetchCategoryCounts({collection:'back-to-school'})]));
 });t.after(unsubscribe);
 now.value+=31000;stale=true;
 await assert.rejects(client.fetchProductPage({collection:'back-to-school'}),/School collection unavailable/);
 await new Promise(resolve=>setImmediate(resolve));await Promise.all(pending);await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls,2);assert.equal(events,1);
 await assert.rejects(client.fetchCategoryCounts({collection:'back-to-school'}),/School collection unavailable/);assert.equal(calls,2);
 stale=false;await client.refreshProductCache({maxAgeMs:0});await Promise.all(pending);
 assert.equal(events,2);assert.equal(calls,3);assert.equal((await client.fetchProductPage({collection:'back-to-school'})).total,1);
});
test('each explicit offline retry makes one network attempt and settles page/count errors until fresh recovery',async t=>{
 const now={value:100000};let offline=false,calls=0;
 const client=await actualSchoolClient(t,{now,load:async()=>{calls++;if(offline)throw Error('offline');return [product(now.value)];}});
 await client.fetchProductPage({collection:'back-to-school'});now.value+=31000;offline=true;
 await assert.rejects(client.fetchProductPage({collection:'back-to-school'}),/School collection unavailable/);assert.equal(calls,2);
 await client.refreshProductCache({maxAgeMs:0});assert.equal(calls,3);
 await Promise.all([
  assert.rejects(client.fetchProductPage({collection:'back-to-school'}),/School collection unavailable/),
  assert.rejects(client.fetchCategoryCounts({collection:'back-to-school'}),/School collection unavailable/),
 ]);assert.equal(calls,3);
 offline=false;await client.refreshProductCache({maxAgeMs:0});
 assert.equal((await client.fetchProductPage({collection:'back-to-school'})).total,1);assert.equal(calls,4);
});
