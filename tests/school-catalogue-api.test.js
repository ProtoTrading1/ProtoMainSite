import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseSchoolCatalogueQuery,refreshSchoolCatalogue} from '../api/_school-catalogue.js';
import {refreshCatalogueStock} from '../api/_catalogue-stock.js';
import {validateShowroomStockObservation} from '../lib/showroom-live-stock.mjs';
const row=(sku,name,category='Stationery')=>({sku,barcode:sku,name,title:name,categoryPath:[category],unitsOfIssue:'PACK 5',stockUnitConfigured:true,stockQty:12,stockOnHand:12,price:10,image:'original.jpg',images:['original.jpg']});
const policy=extra=>JSON.stringify({version:1,active:true,rules:{},excludedSkus:[],excludedSourceCodes:[],...extra});

test('scope query is exact and cannot combine collection with caller-selected identities or other modes',()=>{
 assert.equal(parseSchoolCatalogueQuery({}),false);assert.equal(parseSchoolCatalogueQuery({skus:'TEST'}),false);
 assert.equal(parseSchoolCatalogueQuery({collection:'back-to-school'}),true);
 for(const query of [{collection:'all'},{collection:''},{collection:['back-to-school','back-to-school']},{collection:'back-to-school',skus:'TEST'},{collection:'back-to-school',identifier:'TEST'},{collection:'back-to-school',browsePath:'stationery'},{collection:'back-to-school',q:'glue'}])assert.throws(()=>parseSchoolCatalogueQuery(query),error=>error.code==='INVALID_SCHOOL_SCOPE');
});
test('7879-row metadata cache observes only tail200 school sources and remains complete and unmodified',async()=>{
 const ordinary=Array.from({length:7679},(_,index)=>row(`OTHER-${index}`,'Decorative desk ornament','Homeware'));
 const school=Array.from({length:200},(_,index)=>row(`SCHOOL-${index}`,'Glue stick'));
 const original=[...ordinary,...school];let sent,prepared,finished;
 const actual=await refreshSchoolCatalogue(original,{rawPolicy:policy(),prepare:async rows=>{prepared=rows.map(r=>r.sku);return rows;},finish:async rows=>{finished=rows.map(r=>r.sku);return rows;},refreshStock:rows=>refreshCatalogueStock(rows,{readStock:async codes=>{sent=codes;return new Map(codes.map(code=>[code,validateShowroomStockObservation(code,{CODE:code,ONHAND:8,BOOKED:1,UNITS:'PACK 5'})]));}})});
 assert.equal(original.length,7879);assert.equal(actual.length,200);assert.equal(sent.length,200);assert.deepEqual(sent,school.map(r=>r.sku));assert.deepEqual(prepared,sent);assert.deepEqual(finished,sent);
 assert.equal(actual.every(r=>r.stockQty===7&&r.stockSource==='positill_live'),true);
 assert.equal(original.every(r=>r.schoolCollection===undefined&&r.stockQty===12),true);
 for(let i=0;i<school.length;i++)for(const key of ['sku','barcode','name','price','unitsOfIssue','image'])assert.equal(actual[i][key],school[i][key]);
});
test('private exclusions, exact book allowlist and generic suitable Motarro retain the same membership',async()=>{
 const rows=[row('BOOK-OK','A4 college exercise book'),row('BOOK-HELD','A4 college exercise book'),row('RULER','MOTARRO ruler 30cm'),row('POOL-ALIAS','Glue stick'),row('OVERRIDE','Synthetic item','Homeware')];rows[3].barcode='HELD-SOURCE';
 const rawPolicy=policy({bookRules:{'BOOK-OK':'BOOK-OK'},excludedSourceCodes:['HELD-SOURCE'],rules:{OVERRIDE:{sourceCode:'OVERRIDE',category:'accessories'}}});
 const scoped=await refreshSchoolCatalogue(rows,{rawPolicy,refreshStock:async products=>products});assert.deepEqual(scoped.map(r=>r.sku),['BOOK-OK','RULER','OVERRIDE']);
 const changed=await refreshSchoolCatalogue(rows,{rawPolicy:policy({bookRules:{},excludedSkus:['RULER','OVERRIDE'],excludedSourceCodes:['HELD-SOURCE']}),refreshStock:async products=>products});assert.deepEqual(changed,[]);
});
test('ordinary same-source aliases preserve whole-pool unit holds without extra source reads or response rows',async()=>{
 const school={...row('SCHOOL-ALIAS','A4 college exercise book'),barcode:'SHARED-POOL'};
 const ordinary={...row('ORDINARY-ALIAS','Decorative desk ornament','Homeware'),barcode:'SHARED-POOL',unitsOfIssue:'EACH'};
 const unrelated=row('UNRELATED','Decorative desk ornament','Homeware');
 const rawPolicy=policy({bookRules:{'SCHOOL-ALIAS':'SHARED-POOL'}});let sent,prepared,finished;
 const options={rawPolicy,prepare:async rows=>{prepared=rows.map(r=>r.sku);return rows;},finish:async rows=>{finished=rows.map(r=>r.sku);return rows;},refreshStock:rows=>refreshCatalogueStock(rows,{readStock:async codes=>{sent=codes;return new Map(codes.map(code=>[code,validateShowroomStockObservation(code,{CODE:code,ONHAND:8,BOOKED:1,UNITS:'PACK 5'})]));}})};
 const [held]=await refreshSchoolCatalogue([school,ordinary,unrelated],options);
 assert.deepEqual(sent,['SHARED-POOL']);assert.deepEqual(prepared,['SCHOOL-ALIAS']);assert.deepEqual(finished,['SCHOOL-ALIAS']);
 assert.equal(held.sku,'SCHOOL-ALIAS');assert.equal(held.stockQty,null);assert.equal(held.stockSource,'unavailable');assert.equal(held.availability.canOrder,false);
 const unapprovedBookPeer={...ordinary,name:'A4 college exercise book',categoryPath:['Stationery']};
 const result=await refreshSchoolCatalogue([school,unapprovedBookPeer,unrelated],options);assert.equal(result.length,1);assert.equal(result[0].stockQty,null);
 const [matched]=await refreshSchoolCatalogue([school,{...unapprovedBookPeer,unitsOfIssue:'PACK 5'},unrelated],options);
 assert.equal(matched.stockQty,7);assert.equal(matched.unitsOfIssue,'PACK 5');assert.deepEqual(sent,['SHARED-POOL']);
});
test('unobserved stock remains unknown and missing policy fails before any enrichment/read even for empty input',async()=>{
 const [unknown]=await refreshSchoolCatalogue([row('GLUE','Glue stick')],{rawPolicy:policy(),refreshStock:rows=>refreshCatalogueStock(rows,{readStock:async()=>new Map()})});assert.equal(unknown.stockQty,null);assert.equal(unknown.availability.canOrder,false);assert.equal(unknown.stockSource,'unavailable');
 for(const rawPolicy of ['',undefined,'{',policy({active:false})])for(const products of [[],[row('GLUE','Glue stick')]]){
  let calls=0;await assert.rejects(refreshSchoolCatalogue(products,{rawPolicy:rawPolicy??'',prepare:async()=>{calls++;},refreshStock:async()=>{calls++;}}),error=>error.code==='SCHOOL_COLLECTION_UNAVAILABLE');assert.equal(calls,0);
 }
});
test('both shared metadata-cache paths scope after authorization before ordinary full-stock chain',async()=>{
 const source=await readFile(new URL('../api/products.js',import.meta.url),'utf8');
 assert.ok(source.indexOf('await requireApprovedCustomer(req, res)')<source.indexOf('const schoolCollection = parseSchoolCatalogueQuery'));
 assert.ok(source.indexOf('if (schoolCollection) requireSchoolCataloguePolicy()')<source.indexOf('const supabase = createStockClient()'));
 assert.match(source,/if \(schoolCollection\) return res\.status\(200\)\.json\(await schoolResponse\(cached\)\)/);
 assert.match(source,/if \(schoolCollection\) return res\.status\(200\)\.json\(await schoolResponse\(products\)\)/);
 assert.equal((source.match(/json\(attachSchoolCollectionPolicy\(await withSarongiAvailability\(await refreshCatalogueStock\(/g)||[]).length,3);
});

test('scoped Files classification keeps mapped filing records while exercise books retain exact book allowlist', async () => {
 const items=[row('SYNTHETIC-POCKETS','Synthetic filing pockets A4 20PC'),row('SYNTHETIC-DISPLAY','Synthetic display book 30 pages'),row('SYNTHETIC-FOLDER','Synthetic button folder A4'),row('SYNTHETIC-BOOK','Synthetic college exercise book'),row('SYNTHETIC-EXCLUDED','Synthetic display file')];
 const rawPolicy=policy({bookRules:{},excludedSkus:['SYNTHETIC-EXCLUDED'],rules:{'SYNTHETIC-POCKETS':{sourceCode:'SYNTHETIC-POCKETS',category:'other'},'SYNTHETIC-DISPLAY':{sourceCode:'SYNTHETIC-DISPLAY',category:'accessories'},'SYNTHETIC-FOLDER':{sourceCode:'SYNTHETIC-FOLDER',category:'files'}}});
 const scoped=await refreshSchoolCatalogue(items,{rawPolicy,refreshStock:async products=>products});
 assert.deepEqual(scoped.map(p=>p.sku),['SYNTHETIC-POCKETS','SYNTHETIC-DISPLAY','SYNTHETIC-FOLDER']);
 for(let i=0;i<scoped.length;i++)for(const key of ['sku','barcode','name','price','unitsOfIssue','image'])assert.equal(scoped[i][key],items[i][key]);
});
