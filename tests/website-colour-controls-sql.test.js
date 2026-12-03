import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
test('website colour wording/availability uses audited revision guards and never changes source stock or baskets',async()=>{
 const db=new PGlite();try{
  await db.exec("create role anon;create role authenticated;create role service_role;create table public.website_stock(sku text primary key,title text,image_url_one text,image_url_two text,image_url_three text,image_url_four text,stock_qty int,price numeric);create table public.extended_range_items(sku text primary key,title text,image_url text,stock_qty int,price numeric);create table public.customer_account_carts(id text,items jsonb);create schema proto_instore_content_v1;create table proto_instore_content_v1.state(id boolean primary key,generation bigint);insert into proto_instore_content_v1.state values(true,7);grant usage on schema proto_instore_content_v1 to service_role;grant select,update on proto_instore_content_v1.state to service_role;grant select on public.website_stock,public.extended_range_items to service_role;insert into public.website_stock values('TEST','Product','https://example.test/main.png','https://example.test/blue.png',null,null,21,55);insert into public.extended_range_items values('INSTORE','Instore','https://example.test/main.png',12,31.5);insert into public.customer_account_carts values('unchanged','[{\"qty\":3}]');");
  const sql=await readFile(new URL('../migrations/20261203_website_colour_controls.sql',import.meta.url),'utf8');await db.exec(sql);await db.exec(sql);
  assert.equal((await db.query("select has_function_privilege('authenticated','public.website_colour_controls_v1(text,jsonb)','execute') allowed")).rows[0].allowed,false);
  await assert.rejects(db.query("select public.website_colour_controls_v1('read','{}')"),/colour held/);
  await db.exec('set role service_role');
  const body={destination:'website',sku:'TEST',currentImage:'https://example.test/main.png',image:'https://example.test/blue.png',description:'Blue finish',unavailable:true,expectedRevision:0,operationId:'10000000-0000-4000-8000-000000000001',actor:'verified-admin',verifiedImages:['https://example.test/blue.png']};
  const call=async value=>(await db.query("select public.website_colour_controls_v1('save',$1) result",[value])).rows[0].result;
  const first=await call(body);assert.equal(first[0].controls[0].revision,1);assert.equal(first[0].controls[0].unavailable,true);
  assert.deepEqual(await call(body),first);
  await assert.rejects(call({...body,description:'Changed replay'}),/operation changed/);
  await assert.rejects(call({...body,operationId:'10000000-0000-4000-8000-000000000002'}),/colour conflict/);
  const restored=await call({...body,description:'Restored blue',unavailable:false,expectedRevision:1,operationId:'10000000-0000-4000-8000-000000000003'});assert.equal(restored[0].controls[0].revision,2);assert.equal(restored[0].controls[0].unavailable,false);
  await assert.rejects(call({...body,currentImage:'https://example.test/changed.png',operationId:'10000000-0000-4000-8000-000000000004'}),/source changed/);
  await call({...body,destination:'instore',sku:'INSTORE',operationId:'10000000-0000-4000-8000-000000000005'});
  await db.exec('reset role');
  assert.deepEqual((await db.query('select stock_qty,price from public.website_stock')).rows,[{stock_qty:21,price:'55'}]);
  assert.deepEqual((await db.query('select stock_qty,price from public.extended_range_items')).rows,[{stock_qty:12,price:'31.5'}]);
  assert.deepEqual((await db.query('select * from public.customer_account_carts')).rows,[{id:'unchanged',items:[{qty:3}]}]);
  assert.equal((await db.query('select generation from proto_instore_content_v1.state')).rows[0].generation,8);
  assert.equal((await db.query('select count(*)::int n from proto_website_colour_controls_v1.audit')).rows[0].n,3);
 }finally{await db.close();}
});
