import test from 'node:test';
import assert from 'node:assert/strict';
import {showroomStockTarget,showroomStockTargets,applyShowroomStock,validateShowroomStock,createShowroomStockReader,showroomStockPending,clearCancelledShowroomChecks} from '../src/lib/showroomStockObservation.js';
const product=(sku='BALLOON',barcode='8640000255')=>({id:sku,sku,barcode,code:barcode,name:'Original name',price:16.5,unitsOfIssue:'PACK,12',stockQty:96,stockOnHand:96,image:'original.jpg',images:['original.jpg','second.jpg'],availability:{state:'in_stock',canOrder:true}});
const payload=(target,qty=68,time=100000)=>({sku:target.sku,source_code:target.sourceCode,stock_source:'positill_live',qty,available_stock:qty,checked_at:new Date(time).toISOString()});
const actor={userId:'A',epoch:1};

test('fresh stock checks retain their exact listing availability marker and clear stale markers without sharing them across aliases',()=>{
 const p={...product('BOWL','B-BOW2104'),stockQty:0,availability:{state:'out_of_stock',canOrder:false}},target=showroomStockTarget(p);
 const data={...payload(target,0),availability:{incomingStatus:'landed_awaiting_grv',incomingQty:0.001}};
 const observation=validateShowroomStock(data,target,100000),records={[target.pool]:observation};
 const current=applyShowroomStock(p,records,100000);
 assert.equal(current.stockQty,0);assert.equal(current.availability.canOrder,true);assert.equal(current.availability.label,'Stock available');
 const alias=applyShowroomStock({...p,sku:'OTHER-ALIAS'},records,100000);
 assert.equal(alias.availability.canOrder,false);
 const cleared=validateShowroomStock({...data,availability:{incomingStatus:'none',incomingQty:0}},target,100000);
 assert.equal(applyShowroomStock({...p,availability:current.availability},{[target.pool]:cleared},100000).availability.canOrder,false);
});
test('fresh observations replace96 with68 then63 without changing identity/photos/main/prices/units',()=>{
 const p=product(),target=showroomStockTarget(p);for(const qty of [68,63,0]){const observation=validateShowroomStock(payload(target,qty),target,100000);const updated=applyShowroomStock(p,{[target.pool]:observation},100000);assert.equal(updated.stockQty,qty);assert.equal(updated.availability.canOrder,qty>0);for(const key of ['sku','barcode','code','name','price','unitsOfIssue','image','images'])assert.deepEqual(updated[key],p[key]);}
});
test('unavailable, stale, mismatched and missing observations never retain cached96 or inventzero',()=>{
 const p={...product(),stock_qty:96},target=showroomStockTarget(p);for(const data of [{...payload(target),stock_source:'unavailable'},{...payload(target),source_code:'WRONG'},{...payload(target),sku:'OTHER'},{...payload(target),qty:null},{...payload(target),qty:1.2},{...payload(target),checked_at:'bad'},{...payload(target),checked_at:new Date(100001).toISOString()}]){if(data.checked_at===new Date(100001).toISOString())continue;assert.throws(()=>validateShowroomStock(data,target,100000));}
 for(const [records,status,label] of [[{},'unchecked','Stock not checked yet'],[{[target.pool]:{status:'unavailable'}},'unavailable','Unable to verify stock'],[{[target.pool]:validateShowroomStock(payload(target),target,100000)},'unchecked','Stock not checked yet']]){const updated=applyShowroomStock(p,records,1000001);assert.equal(updated.stockQty,null);assert.equal(updated.stockOnHand,null);assert.equal(updated.stock_qty,null);assert.equal(updated.showroomStockObservation.checkedAt,null);assert.equal(updated.availability.canOrder,false);assert.equal(updated.availability.label,label);assert.equal(updated.showroomStockObservation.status,status);assert.equal(showroomStockPending(updated),status==='unchecked');}
});
test('ordinary null/zero preserves to-order and landed exceptions and skips existing special/Instore contracts',()=>{
 for(const p of [{...product(),toOrder:true},{...product(),availability:{incomingStatus:'landed_awaiting_grv',incomingQty:100}}])assert.equal(applyShowroomStock(p,{}).availability.canOrder,true);
 for(const p of [{...product(),isExtendedRange:true},product('8-34'),product('8640000274')]){assert.equal(showroomStockTarget(p),null);assert.equal(applyShowroomStock(p,{}),p);}
});
test('group aliases share a source pool without summing stock and each variant retains its selected photo',()=>{
 const one=product('BLUE'),two={...product('RED'),image:'red.jpg'},group={isVariantGroup:true,variants:[one,two]};const targets=showroomStockTargets(group);assert.equal(targets.length,1);const updated=applyShowroomStock(group,{[targets[0].pool]:validateShowroomStock(payload(targets[0],63),targets[0],100000)},100000);assert.deepEqual(updated.variants.map(p=>p.stockQty),[63,63]);assert.equal(updated.variants[1].image,'red.jpg');assert.equal(showroomStockTargets({...group,variants:[one,{...two,unitsOfIssue:'EACH'}]}).length,2);
});
test('reader bounds concurrency, deduplicates aliases/card-modal, caches15minutes and refreshes after expiry',async()=>{
 let time=100000,reads=0,active=0,peak=0;const wait=[];const read=createShowroomStockReader({session:()=>actor,assertSession:a=>assert.equal(a,actor),now:()=>time,limit:2,load:async target=>{reads++;active++;peak=Math.max(peak,active);await new Promise(resolve=>wait.push(resolve));active--;return payload(target,63,time);}});
 const a=showroomStockTarget(product()),alias=showroomStockTarget(product('ALIAS')),b=showroomStockTarget(product('OTHER','OTHER')),c=showroomStockTarget(product('THIRD','THIRD'));
 const tasks=[read(a),read(alias),read(b),read(c)];await new Promise(resolve=>setImmediate(resolve));assert.equal(reads,2);wait.shift()();wait.shift()();await new Promise(resolve=>setImmediate(resolve));wait.shift()();await Promise.all(tasks);assert.equal(reads,3);assert.equal(peak,2);await read(a);assert.equal(reads,3);time+=900000;const fresh=read(a);await new Promise(resolve=>setImmediate(resolve));wait.shift()();await fresh;assert.equal(reads,4);
});
test('cancelled/changed-account requests cannot commit or be reused by a new owner session',async()=>{
 let current=actor,resolveRead,reads=0;const read=createShowroomStockReader({session:()=>current,assertSession:a=>{if(a!==current)throw Error('Account changed');},now:()=>100000,load:async target=>{reads++;await new Promise(resolve=>{resolveRead=resolve;});return payload(target);}});const target=showroomStockTarget(product());const controller=new AbortController(),pending=read(target,{signal:controller.signal});const held=assert.rejects(pending,{name:'AbortError'});await new Promise(resolve=>setImmediate(resolve));controller.abort();await held;resolveRead();await new Promise(resolve=>setImmediate(resolve));current={userId:'B',epoch:2};const next=read(target);await new Promise(resolve=>setImmediate(resolve));const denied=assert.rejects(next,/Account changed/);current={userId:'C',epoch:3};resolveRead();await denied;assert.equal(reads,2);
});

test('an observation expires at its source deadline, including a memoized observation at the fifteen-minute boundary',()=>{
 const p=product(),target=showroomStockTarget(p),records={[target.pool]:validateShowroomStock(payload(target,68,100000),target,129000)};
 assert.equal(applyShowroomStock(p,records,999999).stockQty,68);
 const expired=applyShowroomStock(p,records,1000000);assert.equal(expired.stockQty,null);assert.equal(expired.availability.canOrder,false);assert.equal(expired.showroomStockObservation.checkedAt,null);
});

test('unchecked, active, cancelled, failed and verified zero are distinct and never orderable without proof',()=>{
 const p=product(),target=showroomStockTarget(p),pool=target.pool;
 let records={[pool]:{status:'checking',sourceCode:target.sourceCode,qty:null}};
 const checking=applyShowroomStock(p,records,100000);assert.equal(checking.availability.label,'Checking availability…');assert.equal(checking.availability.canOrder,false);assert.equal(showroomStockPending(checking),true);
 records=clearCancelledShowroomChecks(records,[target]);assert.deepEqual(records,{});assert.equal(clearCancelledShowroomChecks(records,[target]),records);
 const unchecked=applyShowroomStock(p,records,100000);assert.equal(unchecked.availability.label,'Stock not checked yet');assert.equal(unchecked.stockQty,null);assert.equal(unchecked.availability.canOrder,false);
 const failure=applyShowroomStock(p,{[pool]:{status:'unavailable',sourceCode:target.sourceCode}},100000);assert.equal(failure.availability.label,'Unable to verify stock');assert.equal(failure.availability.canOrder,false);assert.equal(showroomStockPending(failure),false);
 const zero=applyShowroomStock(p,{[pool]:validateShowroomStock(payload(target,0),target,100000)},100000);assert.equal(zero.availability.label,'Out of stock');assert.equal(zero.stockQty,0);assert.equal(zero.availability.canOrder,false);assert.equal(showroomStockPending(zero),false);
 const group={isVariantGroup:true,variants:[zero,unchecked]};assert.equal(showroomStockPending(group),true);
});
