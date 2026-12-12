import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

const sku='32-0363', anchor='https://fixture.invalid/32-0363/main.png';
const colours=['Blue','Lemon','Lime','Magenta','Orange','Pink','Purple'];
const sourceOptions=colours.map((label,index)=>({id:'legacy:'+createHash('sha256').update(`https://fixture.invalid/32-0363/${index}.png`).digest('hex'),label,image:`https://fixture.invalid/32-0363/${index}.png`}));
const soldSku='14-0505',soldAnchor='https://fixture.invalid/14-0505/main.png';
const soldOptions=[{id:'legacy:'+createHash('sha256').update(soldAnchor).digest('hex'),label:'Blue',image:soldAnchor},{id:'legacy:'+createHash('sha256').update('https://fixture.invalid/14-0505/pink.png').digest('hex'),label:'Pink',image:'https://fixture.invalid/14-0505/pink.png'}];
const instoreSku='INST-0032',instoreAnchor='https://fixture.invalid/instore/INST-0032/main.png';
const instoreOptions=['Blue','Pink'].map((label,index)=>({id:'legacy:'+createHash('sha256').update(`https://fixture.invalid/instore/INST-0032/${index}.png`).digest('hex'),label,image:`https://fixture.invalid/instore/INST-0032/${index}.png`}));
const migration=new URL('../migrations/20261212_shared_gallery_editor.sql',import.meta.url);

test('shared gallery SQL isolates owner access and persists stable variants, order, main and aliases without source writes',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role;
      create table public.product_group_members(website_sku text primary key);
      create table public.website_stock(sku text primary key,image_url_one text,image_url_two text,image_url_three text,image_url_four text,price numeric,available_stock integer,title text);
      create table public.extended_range_items(sku text primary key,image_url text);
      create schema proto_website_colour_controls_v1;
      create table proto_website_colour_controls_v1.controls(destination text,sku text,current_image text,image_url text,unavailable boolean);
      create schema proto_instore_content_v1;
      create table proto_instore_content_v1.state(id boolean primary key,generation integer not null);
      grant select,insert,update on public.website_stock,public.extended_range_items,public.product_group_members to service_role;
      grant usage on schema proto_website_colour_controls_v1 to service_role;
      grant select on proto_website_colour_controls_v1.controls to service_role;
      grant usage on schema proto_instore_content_v1 to service_role;
      grant select,update on proto_instore_content_v1.state to service_role;
      insert into proto_instore_content_v1.state values(true,4);
      insert into public.website_stock values('${sku}','${anchor}',null,null,null,12.50,23,'Synthetic neon pads');
      insert into public.website_stock values('${soldSku}','${soldAnchor}',null,null,null,0,0,'Synthetic sold out family');
      insert into public.product_group_members values('0000140505');
      insert into public.website_stock values('0000140505','https://fixture.invalid/0000140505/main.png',null,null,null,19.99,3,'Independently stocked fixture');
      insert into public.extended_range_items values('${instoreSku}','${instoreAnchor}');
      insert into proto_website_colour_controls_v1.controls values('website','${soldSku}','${soldAnchor}','${soldAnchor}',true);`);
    await db.exec(await readFile(migration,'utf8'));
    await db.exec('set role anon');
    await assert.rejects(db.query('select public.catalogue_shared_gallery_v1($1,$2)', ['read',{destination:'website',skus:[sku]}]),/permission denied/);
    await db.exec('reset role;set role authenticated');
    await assert.rejects(db.query('select public.catalogue_shared_gallery_v1($1,$2)', ['read',{destination:'website',skus:[sku]}]),/permission denied/);
    await db.exec('reset role;set role service_role');
    const rpc=async(action,body)=>(await db.query('select public.catalogue_shared_gallery_v1($1,$2) result',[action,body])).rows[0].result;
    const baseline={sku,destination:'website',anchor,options:sourceOptions};
    const read=await rpc('read',{destination:'website',skus:[sku,'0000140505'],baselines:[baseline]});
    assert.equal(read.length,1);assert.equal(read[0].sku,sku,'exact string SKU identity is retained');
    assert.deepEqual(read[0].options.map(o=>o.id),sourceOptions.map(o=>o.id));

    const image='https://yiqsvwajozafvalwcero.supabase.co/storage/v1/object/public/product-images/32-0363/1-10000000-0000-4000-8000-000000000099.png';
    const add={destination:'website',sku,anchor,revision:0,operation:'10000000-0000-4000-8000-000000000001',actor:'fixture-owner',action:'add',label:'Neon Green',image,
      baseline,uploadedImage:{url:image,mime:'image/png',bytes:1024,sha256:'a'.repeat(64)}};
    const added=await rpc('save',add);
    assert.equal(added.options.length,8);assert.equal(added.options[7].label,'Neon Green');
    assert.deepEqual(await rpc('save',add),added,'retry with same operation returns the first receipt');
    await assert.rejects(rpc('save',{...add,operation:'10000000-0000-4000-8000-000000000002',revision:1,label:'nEoN gReEn'}),/duplicate|invalid shared option/);
    await assert.rejects(rpc('save',{...add,operation:'10000000-0000-4000-8000-000000000003',revision:0,label:'Another'}),/conflict/);

    const lemon=added.options.find(o=>o.label==='Lemon');
    const rename={destination:'website',sku,anchor,revision:1,operation:'10000000-0000-4000-8000-000000000004',actor:'fixture-owner',action:'rename',id:lemon.id,label:'Bright Citrus',baseline};
    const renamed=await rpc('save',rename);
    assert.equal(renamed.options.find(o=>o.id===lemon.id).label,'Bright Citrus');
    assert.deepEqual(renamed.options.find(o=>o.id===lemon.id).aliases,['Lemon']);
    await assert.rejects(rpc('save',{...rename,operation:'10000000-0000-4000-8000-000000000005',revision:2,id:renamed.options[0].id,label:'Lemon'}),/duplicate label/);

    const ordered=[...renamed.options].reverse().map(o=>o.id);
    const reorder={destination:'website',sku,anchor,revision:2,operation:'10000000-0000-4000-8000-000000000006',actor:'fixture-owner',action:'reorder',orderedIds:ordered,baseline};
    const reordered=await rpc('save',reorder);assert.deepEqual(reordered.options.map(o=>o.id),ordered);
    await assert.rejects(rpc('save',{...reorder,operation:'10000000-0000-4000-8000-000000000007',revision:3,orderedIds:ordered.slice(1)}),/invalid reorder/);

    const promote={destination:'website',sku,anchor,revision:3,operation:'10000000-0000-4000-8000-000000000008',actor:'fixture-owner',action:'main',mainOptionId:reordered.options[2].id,baseline};
    const promoted=await rpc('save',promote);assert.equal(promoted.mainOptionId,promote.mainOptionId);
    const restore=await rpc('save',{...promote,revision:4,operation:'10000000-0000-4000-8000-000000000009',mainOptionId:null});
    assert.equal(restore.mainOptionId,null,'null restores the immutable original source main');

    const soldBaseline={sku:soldSku,destination:'website',anchor:soldAnchor,options:soldOptions};
    const soldMain={destination:'website',sku:soldSku,anchor:soldAnchor,revision:0,operation:'10000000-0000-4000-8000-000000000010',actor:'fixture-owner',action:'main',mainOptionId:soldOptions[0].id,baseline:soldBaseline};
    await assert.rejects(rpc('save',soldMain),/sold out/);
    const groupSku='0000140505',groupAnchor='https://fixture.invalid/0000140505/main.png';
    const groupBaseline={sku:groupSku,destination:'website',anchor:groupAnchor,options:[{id:'legacy:a',label:'Blue',image:'https://fixture.invalid/0000140505/blue.png'},{id:'legacy:b',label:'Pink',image:'https://fixture.invalid/0000140505/pink.png'}]};
    await assert.rejects(rpc('save',{destination:'website',sku:groupSku,anchor:groupAnchor,revision:0,operation:'10000000-0000-4000-8000-000000000011',actor:'fixture-owner',action:'rename',id:'legacy:a',label:'Azure',baseline:groupBaseline}),/separate stock group/);
    const unchanged=(await db.query(`select sku,image_url_one,price,available_stock,title from public.website_stock where sku in ('${sku}','${soldSku}','0000140505') order by sku`)).rows;
    assert.deepEqual(unchanged,[
      {sku:'0000140505',image_url_one:groupAnchor,price:'19.99',available_stock:3,title:'Independently stocked fixture'},
      {sku:'14-0505',image_url_one:soldAnchor,price:'0',available_stock:0,title:'Synthetic sold out family'},
      {sku,image_url_one:anchor,price:'12.50',available_stock:23,title:'Synthetic neon pads'},
    ]);
    const final=await rpc('read',{destination:'website',skus:[sku],baselines:[baseline]});
    assert.deepEqual(final[0].options.map(o=>o.id),ordered);
    assert.equal(final[0].options.find(o=>o.id===lemon.id).aliases[0],'Lemon');
    assert.equal(final[0].mainOptionId,null);

    const republishedAnchor='https://fixture.invalid/32-0363/republished-main.png';
    await db.query('update public.website_stock set image_url_one=$1 where sku=$2',[republishedAnchor,sku]);
    const republishedOptions=sourceOptions.map((o,index)=>({...o,id:'legacy:'+createHash('sha256').update(`https://fixture.invalid/republished/${index}.png`).digest('hex'),image:`https://fixture.invalid/republished/${index}.png`}));
    const republishedBaseline={sku,destination:'website',anchor:republishedAnchor,options:republishedOptions};
    const fresh=await rpc('read',{destination:'website',skus:[sku],baselines:[republishedBaseline]});
    assert.equal(fresh[0].revision,0,'a genuinely changed published anchor starts a separate gallery revision');
    assert.equal(fresh[0].anchor,republishedAnchor);
    await assert.rejects(rpc('save',{...promote,revision:5,operation:'10000000-0000-4000-8000-000000000012'}),/source changed/);

    const instoreBaseline={sku:instoreSku,destination:'instore',anchor:instoreAnchor,options:instoreOptions};
    const instoreRead=await rpc('read',{destination:'instore',skus:[instoreSku],baselines:[instoreBaseline]});
    assert.equal(instoreRead[0].sku,instoreSku);assert.equal(instoreRead[0].revision,0);
    assert.equal((await db.query('select generation from proto_instore_content_v1.state where id=true')).rows[0].generation,4,'website writes do not bump the Instore generation');
    const instoreSave={destination:'instore',sku:instoreSku,anchor:instoreAnchor,revision:0,operation:'10000000-0000-4000-8000-000000000013',actor:'fixture-owner',action:'main',mainOptionId:instoreOptions[1].id,baseline:instoreBaseline};
    const instorePromoted=await rpc('save',instoreSave);
    assert.equal(instorePromoted.mainOptionId,instoreOptions[1].id);
    assert.equal((await db.query('select generation from proto_instore_content_v1.state where id=true')).rows[0].generation,5);
    await assert.rejects(rpc('save',{...instoreSave,operation:'10000000-0000-4000-8000-000000000014'}),/conflict/);
    assert.equal((await db.query('select generation from proto_instore_content_v1.state where id=true')).rows[0].generation,5,'failed stale writes do not bump generation');
  }finally{await db.close();}
});
