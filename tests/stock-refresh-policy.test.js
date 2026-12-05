import test from 'node:test';
import assert from 'node:assert/strict';
import {AUTOMATIC_STOCK_REFRESH_MS,createStockRefreshGate} from '../src/lib/stockRefreshPolicy.js';

test('automatic stock checks share a fifteen-minute deadline across repeated tab events',()=>{
 let time=100000;
 const admit=createStockRefreshGate({now:()=>time});
 assert.equal(AUTOMATIC_STOCK_REFRESH_MS,900000);
 assert.equal(admit(),true);
 for(const elapsed of [1,5000,30000,300000,899999]){time=100000+elapsed;assert.equal(admit(),false);}
 time=100000+900000;assert.equal(admit(),true);
 assert.equal(admit(),false);
});
test('catalogue mount does not duplicate initial loading and a manual check restarts its clock',()=>{
 let time=100000;const admit=createStockRefreshGate({now:()=>time,initialAt:time});
 assert.equal(admit(),false);time+=5000;
 assert.equal(admit({force:true}),true);
 time+=899999;assert.equal(admit(),false);time++;assert.equal(admit(),true);
});
