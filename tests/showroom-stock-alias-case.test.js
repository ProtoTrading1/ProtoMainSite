import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createStockHandler} from '../api/stock.js';
import {validateShowroomStockObservation} from '../lib/showroom-live-stock.mjs';

const sourceCode='LOR';
const response=()=>({setHeader(){},status(code){this.code=code;return this;},json(data){this.data=data;return this;}});

async function fixture(t,aliases){
  const db=new PGlite();t.after(()=>db.close());
  await db.exec('create table website_stock(sku text primary key, barcode text, units_of_issue text, stock_qty numeric, available_stock numeric, to_order boolean, keep_live_when_oos boolean, image_url_one text)');
  for(const [alias,barcode=sourceCode] of aliases){
    await db.query('insert into website_stock values($1,$2,$3,96,96,false,false,$4)',[alias,barcode,'EACH','https://images.example.test/original.jpg']);
  }
  const lookups=[];
  const client={from(table){
    assert.equal(table,'website_stock');let filter;
    const q={select(){return q;},eq(field,value){filter={field,value,operator:'='};return q;},
      ilike(field,value){filter={field,value,operator:'ilike'};return q;},
      or(){throw Error('Website alias must remain a bound literal, not an OR filter');},
      async limit(n){
        assert.equal(filter.field,'sku');lookups.push(filter);
        const result=await db.query(`select * from website_stock where sku ${filter.operator} $1 limit $2`,[filter.value,n]);
        return {data:result.rows};
      }};return q;
  },async rpc(){return {data:[]};}};
  let sourceReads=0;
  const handler=createStockHandler({authenticate:async()=>({id:'synthetic-test'}),approve:async()=>true,
    getClient:()=>client,readStock:async codes=>{
      sourceReads++;assert.deepEqual(codes,[sourceCode]);
      return new Map([[sourceCode,validateShowroomStockObservation(sourceCode,{CODE:sourceCode,ONHAND:32,BOOKED:0,UNITS:'EACH'})]]);
    }});
  return {client,handler,lookups,sourceReads:()=>sourceReads};
}

test('mixed-case stored alias resolves its exact source pool with fresh stock',async t=>{
  const f=await fixture(t,[['Splendente']]),res=response();
  await f.handler({method:'GET',query:{sku:sourceCode,website_sku:'SPLENDENTE'}},res);
  assert.equal(res.code,200);assert.equal(res.data.qty,32);
  assert.equal(res.data.sku,'SPLENDENTE');assert.equal(res.data.source_code,sourceCode);
  assert.equal(res.data.stock_source,'positill_live');assert.equal(f.sourceReads(),1);
});

test('percent underscore and backslash in aliases remain literal characters',async t=>{
  const alias='Box_%\\Blue';
  const f=await fixture(t,[[alias],['BoxZZBlue','OTHER']]),res=response();
  await f.handler({method:'GET',query:{sku:sourceCode,website_sku:alias.toUpperCase()}},res);
  assert.equal(res.code,200);assert.equal(res.data.qty,32);assert.equal(f.sourceReads(),1);
  assert.equal(f.lookups.length,1);
});

test('case-colliding aliases stay blocked before a source read',async t=>{
  const f=await fixture(t,[['Splendente'],['SPLENDENTE']]),res=response();
  await f.handler({method:'GET',query:{sku:sourceCode,website_sku:'SPLENDENTE'}},res);
  assert.equal(res.code,502);assert.equal(f.sourceReads(),0);
});

test('a case-insensitive alias match cannot switch to a different source pool',async t=>{
  const f=await fixture(t,[['Splendente','OTHER']]),res=response();
  await f.handler({method:'GET',query:{sku:sourceCode,website_sku:'SPLENDENTE'}},res);
  assert.ok(res.code===404||res.code===502);assert.equal(f.sourceReads(),0);
});

test('an absent alias cannot fall through to Instore or cached stock',async t=>{
  const f=await fixture(t,[['OtherAlias']]),res=response();
  await f.handler({method:'GET',query:{sku:sourceCode,website_sku:'MISSING'}},res);
  assert.equal(res.code,404);assert.equal(f.sourceReads(),0);
});

test('unauthenticated callers cannot query a mixed-case alias',async t=>{
  const f=await fixture(t,[['Splendente']]),res=response();
  const handler=createStockHandler({authenticate:async()=>null,getClient:()=>{throw Error('Unauthenticated database read');}});
  await handler({method:'GET',query:{sku:sourceCode,website_sku:'SPLENDENTE'}},res);
  assert.equal(f.lookups.length,0);assert.equal(f.sourceReads(),0);
});
