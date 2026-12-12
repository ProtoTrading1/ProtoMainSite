import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {displayPhoto,attachDisplayPhotos} from '../lib/display-photos.mjs';

const replacement='https://yiqsvwajozafvalwcero.supabase.co/storage/v1/object/public/product-images/10000000-0000-4000-8000-000000000001-pad.png';
const cover=replacement.replace('pad.png','cover.jpg');
const source={sku:'001',image:'https://example.org/1.png',images:['https://example.org/1.png','https://example.org/2.png']};
test('cover and first colour can share the original without sharing a replacement',async()=>{
 const data=['main',source.image].map((slot,i)=>({anchor:source.image,sku:'001',slot,replacement:i?replacement:cover}));
 const [product,other]=await attachDisplayPhotos([source,{...source,sku:'1'}],{rpc:()=>({data})},'website');
 assert.equal(displayPhoto(product,source.image,true),cover);
 assert.equal(displayPhoto(product,source.image),replacement);
 assert.equal(displayPhoto(product,source.images[1]),source.images[1]);
 assert.equal(displayPhoto(other,source.image,true),source.image);
 const onlyColour={...product,displayPhotos:product.displayPhotos.filter(row=>row.slot!=='main')};
 assert.equal(displayPhoto(onlyColour,source.image,true),source.image);
 assert.equal(displayPhoto(onlyColour,source.image),replacement);
 assert.equal(product.image,source.image);
 assert.equal(product.images,source.images);
});
test('permission, source drift, conflict, retry, restore and isolation',async()=>{
 const db=new PGlite();
 try{
 await db.exec("create role anon;create role authenticated;create role service_role;create table website_stock(sku text primary key,image_url_one text,image_url_two text,image_url_three text,image_url_four text);create table extended_range_items(sku text primary key,image_url text);grant select,update on website_stock,extended_range_items to service_role;insert into website_stock values('001',null,'original',null,null);insert into extended_range_items values('001','original');");
 const sql=await readFile('migrations/20261212_display_photos.sql','utf8');
 await db.exec(sql);await db.exec(sql);
 const call=async (action,body)=>(await db.query('select public.catalogue_display_photos_v1($1,$2) result',[action,body])).rows[0].result;
 const body={sku:'001',destination:'website',anchor:'original',actor:'test',slot:'main',operation:'10000000-0000-4000-8000-000000000001',replacement,revision:'0'};
 await db.exec('set role authenticated');await assert.rejects(call('save',body),/permission denied/);
 await db.exec('set role service_role');
 const first=await call('save',body);
 assert.equal(first[0].replacement,replacement);
 assert.deepEqual(await call('save',body),first);
 await assert.rejects(call('save',{...body,replacement:cover}),/operation changed/);
 const next={...body,operation:'10000000-0000-4000-8000-000000000002'};
 await assert.rejects(call('save',next),/photo conflict/);
 await assert.rejects(call('save',{...next,anchor:'other'}),/source changed/);
 assert.deepEqual(await call('read',{destination:'instore'}),[]);
 const restored=await call('save',{...next,revision:first[0].revision,replacement:null});
 assert.equal(restored[0].replacement,null);
 assert.deepEqual(await call('read',{destination:'website'}),[]);
 assert.equal((await call('read',{destination:'website',sku:'001'}))[0].revision,restored[0].revision);
 assert.equal((await call('save',{...next,operation:'10000000-0000-4000-8000-000000000003',destination:'instore'}))[0].replacement,replacement);
 }finally{await db.close();}
});
