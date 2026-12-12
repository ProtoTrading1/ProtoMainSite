import {mock} from 'node:test';
import assert from 'node:assert/strict';
import {validateShowroomStockObservation} from '../../lib/showroom-live-stock.mjs';
let displayReads=0,sharedGalleryReads=0;
const [enabled,path,deny]=process.argv.slice(2);
if(enabled==='on')process.env.PROTO_ARCHIVE_MOVE_GALLERIES_ENABLED='1';else delete process.env.PROTO_ARCHIVE_MOVE_GALLERIES_ENABLED;
globalThis.fetch=()=>{throw Error('External IO forbidden in fixture');};
const urls=Array.from({length:8},(_,n)=>`https://images.example.test/synthetic-${n}.jpg`),sku='9999910000001';
const raw={sku,barcode:sku,title:'Synthetic fixture',price:12.5,stock_qty:20,available_stock:20,units_of_issue:'EACH',category:'Synthetic category',image_url_one:urls[0],image_url_two:urls[1],image_url_three:urls[2],image_url_four:urls[3],moved_from:'instore',created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'};
const original=JSON.stringify(raw),queries=[],rpcCalls=[],clients=[];
let sourceQty=20,sourceReads=0,colourReads=0,policyReads=0;
mock.module('../../lib/showroom-batch-stock.mjs',{namedExports:{readShowroomBatchStock:async codes=>{sourceReads++;assert.deepEqual(codes,[sku]);return new Map([[sku,validateShowroomStockObservation(sku,{CODE:sku,ONHAND:sourceQty,BOOKED:0,UNITS:'EACH'})]]);}}});
const client={from(table){assert.ok(['website_stock','products'].includes(table));let columns;
 const q={select(value){columns=value;queries.push({table,columns});if(enabled!=='on')assert.ok(!value.includes('moved_from'),'disabled queries must support the old schema');return q;},range(){return q;},order(){return q;},limit(){return q;},eq(){return q;},in(){return q;},or(){return q;},then(yes,no){return Promise.resolve({data:table==='products'?[]:columns==='updated_at'?[{updated_at:raw.updated_at}]:[raw],count:1}).then(yes,no);}};return q;},rpc(name,body){if(name==='catalogue_shared_gallery_v1'){sharedGalleryReads++;assert.deepEqual(body,{action:'read',body:{destination:'website',skus:[sku]}});return Promise.resolve({data:[]});}if(name==='catalogue_display_photos_v1'){displayReads++;assert.equal(body.action,'read');assert.equal(body.body.destination,'website');return Promise.resolve({data:[]});}if(name==='website_showroom_listing_policy_v1'){policyReads++;assert.deepEqual(body,{p_action:'read',p_body:{skus:[sku]}});return Promise.resolve({data:[]});}if(name==='website_colour_controls_v1'){colourReads++;return {abortSignal:async()=>({data:[]})};}rpcCalls.push({name,body});assert.equal(name,'loader_archive_listing_move_galleries_v1');assert.deepEqual(body,{p_body:{skus:[sku]}});return {abortSignal:async()=>({data:[{sku,currentImage:urls[0],imageUrls:urls}]})};}};
mock.module('../../lib/stock-supabase.mjs',{namedExports:{createStockClient:options=>{clients.push(options||{});return client;}}});
mock.module('../../api/_auth.js',{namedExports:{requireApprovedCustomer:async(req,res)=>{if(deny==='denied'){res.status(401).json({error:'denied'});return null;}return{id:'synthetic-approved'};}}});
mock.module('../../api/_site-config.js',{namedExports:{readSiteConfigJson:async name=>name==='taxonomy/categories.json'?[{id:'synthetic-category',label:'Synthetic category',children:[]}]:null}});
mock.module('../../api/_placements.js',{namedExports:{loadPlacementMapIfEnabled:async()=>null,skusMatchingBrowsePath:()=>[]}});
mock.module('../../api/_groups.js',{namedExports:{loadGroupInfoMapIfEnabled:async()=>null}});
mock.module('../../api/_product-availability.js',{namedExports:{availabilityForRow:row=>({state:'in_stock',canOrder:true,stockQty:row.stock_qty}),loadIncomingAvailabilityMap:async()=>new Map(),loadIncomingAvailabilityVersion:async()=>({newest:'0',count:0})}});
const {default:handler}=await import('../../api/products.js');
const query=path==='full'?{}:path==='skus'?{skus:sku}:path==='browse'?{browsePath:'synthetic-category'}:{identifier:'9999910000001'};
function response(){return{headers:{},setHeader(k,v){this.headers[k]=v;},status(n){this.code=n;return this;},json(value){this.body=value;return this;},end(){return this;}};}
const res=response();await handler({method:'GET',query,headers:{}},res);
if(deny==='denied'){assert.equal(res.code,401);assert.equal(clients.length,0);assert.equal(queries.length,0);assert.equal(rpcCalls.length,0);assert.equal(sourceReads,0);assert.equal(sharedGalleryReads,0);}
else{assert.equal(res.code,200);assert.equal(res.body.length,1);const p=res.body[0];assert.equal(p.sku,sku);assert.equal(p.price,12.5);assert.equal(p.stockQty,20);assert.equal(p.stockOnHand,20);assert.equal(p.unitsOfIssue,'EACH');assert.equal(p.category,'synthetic-category');assert.equal(JSON.stringify(raw),original);assert.deepEqual(p.images,enabled==='on'?urls:urls.slice(0,4));assert.equal(rpcCalls.length,enabled==='on'?1:0);assert.equal(clients.filter(c=>c.legacyServiceRole===true).length,(enabled==='on'?1:0)+colourReads+policyReads+displayReads+sharedGalleryReads);assert.equal(displayReads,1);assert.equal(sharedGalleryReads,1);
 if(enabled!=='on')assert.ok(!Object.hasOwn(p,'hasPreservedInstoreGallery'));
 if(path==='full'){assert.equal(res.headers.ETag.includes('moves-v1'),enabled==='on');const calls=rpcCalls.length;sourceQty=19;const cached=response();await handler({method:'GET',query,headers:{'if-none-match':res.headers.ETag}},cached);assert.equal(cached.code,200);assert.equal(cached.body[0].stockOnHand,19);assert.equal(cached.body[0].stockQty,19);assert.deepEqual(cached.body[0].images,p.images);assert.equal(sourceReads,2);assert.equal(rpcCalls.length,calls);}}
console.log(JSON.stringify({enabled,path,denied:deny==='denied',status:res.code,rpcCalls:rpcCalls.length,unchanged:JSON.stringify(raw)===original}));
