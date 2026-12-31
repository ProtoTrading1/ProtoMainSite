import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCollection, justAddedStockObserved } from '../src/lib/collectionFilter.js';
import { sortNewArrivals } from '../src/lib/newArrivalOrder.js';

test('new arrivals appear newest first without changing the source', () => {
  const products = [{ id: 'older', createdAt: '2026-10-20T10:00:00Z' }, { id: 'newer', createdAt: '2026-11-16T10:00:00Z' }];
  assert.deepEqual(sortNewArrivals(products).map((p) => p.id), ['newer', 'older']);
  assert.equal(products[0].id, 'older');
});

test('new arrivals and curated specials remain separate collections', () => {
  const stamp = new Date().toISOString();
  const fresh = { stockSource: 'positill_live', stockCheckedAt: stamp, stockQty: 5, stockUnitConfigured: true };
  const arrivals = [
    { id: '8626000807', isNew: true, ...fresh },
    { id: '8626000808', isNew: true, ...fresh },
    { id: '8626000809', isNew: true, ...fresh },
    { id: 'deal', isNew: false },
  ];
  assert.deepEqual(applyCollection(arrivals, 'just-added').map((p) => p.id), ['8626000807', '8626000808', '8626000809']);
  assert.deepEqual(applyCollection(arrivals, 'specials', new Set(['deal'])).map((p) => p.id), ['deal']);
  assert.deepEqual(applyCollection(arrivals, 'specials', new Set()), []);
  assert.equal(applyCollection(arrivals, 'all'), arrivals);
});

test('Just Added admits only fresh positive arrivals, without changing catalogue visibility', t => {
  const now = 1800000000000;
  t.mock.method(Date, 'now', () => now);
  const row = (id, props = {}) => ({id, sku:id, isNew: true, stockQty: 15, stockOnHand: 15, stockSource: 'positill_live', stockCheckedAt: new Date(now).toISOString(), stockUnitConfigured: true, ...props});
  const stocked=[row('MU146-3'),row('ME402-45',{stockQty:8,stockOnHand:8}),row('ME402-41',{stockQty:10,stockOnHand:10})];
  const zero=row('ZERO',{stockQty:0,stockOnHand:0,toOrder:true,keepLiveWhenOos:true});
  const negative=row('NEGATIVE',{stockQty:-5,stockOnHand:-5});
  const missing=row('UNKNOWN',{stockQty:null,stockOnHand:null,stockSource:'unavailable',stockCheckedAt:null});
  const stale=row('OLD',{stockCheckedAt:new Date(now-30001).toISOString()});
  const badUnit=row('UNIT',{stockUnitConfigured:false});
  const future=row('FUTURE',{stockCheckedAt:new Date(now+1).toISOString()});
  const unproved=row('UNPROVED',{stockSource:undefined});
  const notNew=row('ORDINARY',{isNew:false});
  const incoming=row('INCOMING',{stockQty:null,stockOnHand:null,stockSource:'unavailable',availability:{incomingStatus:'landed_awaiting_grv',canOrder:true}});
  const floral=row('8626000794',{stockSource:'live_positill'});
  const wrongFloral=row('OTHER',{stockSource:'live_positill'});
  const all=[...stocked,zero,negative,missing,stale,badUnit,future,unproved,notNew,incoming,floral,wrongFloral];
  const before=structuredClone(all);
  assert.deepEqual(applyCollection(all,'just-added'),[...stocked,floral]);
  assert.equal(justAddedStockObserved(zero,now),true);
  assert.equal(justAddedStockObserved(missing,now),false);
  assert.equal(justAddedStockObserved(stale,now),false);
  assert.equal(applyCollection(all,'all'),all);
  assert.deepEqual(all,before);
  assert.deepEqual(applyCollection([zero],'just-added'),[]);
  assert.deepEqual(applyCollection([row('ZERO',{stockQty:5,stockOnHand:5})],'just-added').map(p=>p.id),['ZERO']);
});
