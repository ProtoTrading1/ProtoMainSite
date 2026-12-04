import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {readShowroomPolicies,enforceShowroomCheckout} from '../lib/showroom-listing-policy.mjs';

test('database hide/restore is revision guarded, auditable and leaves quantity, Instore and colours intact',async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create table public.website_stock(sku text primary key,title text,stock_qty int);insert into public.website_stock values('SINGLE','Single',0),('MULTI','Multi',0);grant select on public.website_stock to service_role;create table public.instore(sku text,status text);insert into instore values('MULTI','visible');create table public.colours(sku text,colour text,unavailable boolean);insert into colours values('MULTI','Blue',true),('MULTI','Green',false);");
  await db.exec(await readFile(new URL('../migrations/20261204_showroom_listing_policy.sql',import.meta.url),'utf8'));
  const before=(await db.query("select (select jsonb_agg(w) from website_stock w) as stock,(select jsonb_agg(i) from instore i) as instore,(select jsonb_agg(c) from colours c) as colours")).rows;
  await db.exec('set role service_role');
  const rpc=async(action,body)=>(await db.query('select public.website_showroom_listing_policy_v1($1,$2) as value',[action,JSON.stringify(body)])).rows[0].value;
  for(const sku of ['SINGLE','MULTI']){
   const hide={sku,action:'hide',allowZeroStock:false,expectedRevision:0,operationId:crypto.randomUUID(),actor:'owner'};
   assert.equal((await rpc('save',hide))[0].hidden,true);
   assert.equal((await rpc('save',hide))[0].revision,1);
   await assert.rejects(()=>rpc('save',{...hide,operationId:crypto.randomUUID()}),/conflict/);
   const restore={...hide,action:'restore',allowZeroStock:true,expectedRevision:1,operationId:crypto.randomUUID()};
   const saved=(await rpc('save',restore))[0];assert.equal(saved.hidden,false);assert.equal(saved.allowZeroStock,true);
   await assert.rejects(()=>rpc('save',{...restore,allowZeroStock:false}),/operation changed/);
   const client={rpc:async(name,args)=>({data:await rpc(args.p_action,args.p_body)})};
   const product={sku,stockQty:0,images:sku==='MULTI'?['blue.jpg','green.jpg']:['single.jpg'],colourControls:sku==='MULTI'?[{image:'blue.jpg',unavailable:true}]:[]};
   const visible=await readShowroomPolicies([product],client);assert.equal(visible[0].availability.canOrder,true);assert.equal(visible[0].stockQty,0);assert.deepEqual(visible[0].colourControls,product.colourControls);
   assert.equal((await enforceShowroomCheckout([{qty:2,product}],client))[0].product.toOrder,true);
   await rpc('save',{...hide,expectedRevision:2,operationId:crypto.randomUUID()});
   assert.deepEqual(await readShowroomPolicies([product],client),[]);
   await assert.rejects(()=>enforceShowroomCheckout([{qty:1,product:{...product,showroomHidden:false}}],client),e=>e.status===409);
   assert.equal((await readShowroomPolicies([product],client,{customer:false})).length,1);
   assert.equal((await readShowroomPolicies([{...product,isExtendedRange:true}],client))[0].isExtendedRange,true);
  }
  await db.exec('reset role');assert.deepEqual((await db.query("select (select jsonb_agg(w) from website_stock w) as stock,(select jsonb_agg(i) from instore i) as instore,(select jsonb_agg(c) from colours c) as colours")).rows,before);
  await db.exec('set role authenticated');await assert.rejects(()=>rpc('save',{}),/permission denied/);
 }finally{await db.close();}
});
test('catalogue and checkout fail closed on unavailable or malformed policy reads',async()=>{
 for(const result of [{error:Error('unavailable')},{data:[{sku:'OTHER',hidden:false,allowZeroStock:true,revision:1}]},{data:[{sku:'S',hidden:false,allowZeroStock:'yes',revision:1}]}]){
  const client={rpc:async()=>result};await assert.rejects(()=>readShowroomPolicies([{sku:'S'}],client),e=>e.status===503);
 }
});
