import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('PostgreSQL label reader is service-only, preserves v1 proof and performs no data writes',async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon;create role authenticated;create role service_role;create schema proto_loader_archive_publication_v1;create table proto_loader_archive_publication_v1.operations(status text,sku text,intent jsonb,image jsonb);grant usage on schema proto_loader_archive_publication_v1 to service_role;grant select on proto_loader_archive_publication_v1.operations to service_role;create function public.loader_archive_publication_galleries_v1(jsonb) returns jsonb language sql as $$select current_setting('test.galleries')::jsonb$$;");
  const root='https://admin.proto.co.za/api/archive-publication-image/'+'a'.repeat(64)+'/', photos=['Blue','Green'].map((label,i)=>({label,operationId:`10000000-0000-4000-8000-00000000000${i}`,derivative:{sha256:'b'.repeat(64)}})), urls=photos.map(p=>root+p.operationId+'/'+p.derivative.sha256+'.png');
  const gallery={sku:'TEST',currentImage:urls[0],imageUrls:urls};
  await db.query('select set_config($1,$2,false)',['test.galleries',JSON.stringify([gallery])]);
  await db.query('insert into proto_loader_archive_publication_v1.operations values($1,$2,$3,$4)',['complete','TEST',{destination:'website',photoGroup:{photos}},{url:urls[0]}]);
  const sql=await readFile(new URL('../migrations/20261203_publication_gallery_colour_labels.sql',import.meta.url),'utf8');
  await db.exec(sql);await db.exec(sql);
  const acl=await db.query("select has_function_privilege('anon','public.loader_archive_publication_galleries_v2(jsonb)','EXECUTE') a,has_function_privilege('authenticated','public.loader_archive_publication_galleries_v2(jsonb)','EXECUTE') b,has_function_privilege('service_role','public.loader_archive_publication_galleries_v2(jsonb)','EXECUTE') s");
  assert.deepEqual(acl.rows,[{a:false,b:false,s:true}]);
  await assert.rejects(db.query("select public.loader_archive_publication_galleries_v2('{}')"),/gallery held/);
  await db.exec('set role service_role');
  const result=await db.query("select public.loader_archive_publication_galleries_v2('{\"destination\":\"website\",\"skus\":[\"TEST\"]}') as data");
  assert.deepEqual(result.rows[0].data,[{...gallery,imageLabels:['Blue','Green']}]);
  await db.exec('reset role');
  const rows=await db.query('select * from proto_loader_archive_publication_v1.operations');assert.equal(rows.rows.length,1);assert.deepEqual(rows.rows[0].intent,{destination:'website',photoGroup:{photos}});
  await db.query('select set_config($1,$2,false)',['test.galleries',JSON.stringify([{...gallery,imageUrls:[urls[0],urls[1]+'wrong']}])]);
  await db.exec('set role service_role');const bad=await db.query("select public.loader_archive_publication_galleries_v2('{\"destination\":\"website\",\"skus\":[\"TEST\"]}') as data");assert.deepEqual(bad.rows[0].data,[]);
 }finally{await db.close();}
});
