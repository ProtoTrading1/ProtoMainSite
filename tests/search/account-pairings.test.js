import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile } from '../../src/lib/pairingProfile.js';
import { pairings } from '../../src/lib/searchPairings.js';

const item = (sku, name) => ({ sku, name, stockQty: 5 });
const hits = [item('B','Ceramic beads')];
const rings = [item('R1','Gold jump rings'), item('R2','Silver jump rings')];
const pick = async (profile, rows = rings) =>
  pairings('beads', hits, rows, false, await profile.scores())[0]?.sku;
const orders = async () => [
  {customer_id:'a',status:'completed',items:[{code:'R2',qty:1}]},
  {customer_id:'b',status:'cancelled',items:[{code:'R2',qty:1}]},
];
test('same query, different accounts, cancelled and foreign orders ignored', async () => {
  const a = createProfile('a',null,orders);
  const b = createProfile('b',null,orders);
  assert.equal(await pick(a),'R2');
  assert.equal(await pick(b),'R1');
  for (const patch of [{stockQty:0},{hidden:true},{availability:{canOrder:false}},{is_active:false}])
    assert.equal(await pick(a,[rings[0],{...rings[1],...patch}]),'R1');
  assert.equal(createProfile(null,null,orders),null);
});
test('search and view affinity stays with the account, expires and stores no search text',async () => {
  let time = 1;
  const m = new Map();
  const storage = {getItem:k=>m.get(k), setItem:(k,v)=>m.set(k,v)};
  const account = id => createProfile(id,storage,async()=>[],()=>time);
  const a = account('a');
  a.search('private text',[rings[1]]);
  assert.equal(await pick(account('a')),'R2');
  assert.equal(await pick(account('b')),'R1');
  assert.ok(!JSON.stringify([...m]).includes('private text'));
  a.view(rings[0]);
  assert.equal(await pick(a),'R1');
  time += 31*86400000;
  assert.equal((await account('a').scores()).size,0);
});
test('viewed finish can introduce an unseen accessory without changing catalogue order',async()=>{
  const p = createProfile('a',null,async()=>{ throw Error('offline'); });
  const charm = item('C','Silver charm');
  p.view(charm);
  const rows = Object.freeze([...rings,charm]);
  assert.equal(await pick(p,rows),'R2');
  assert.equal(rows[0].sku,'R1');
  assert.equal(pairings('beads',hits,rings,false,await p.scores(),rows)[0].sku,'R2');
  assert.deepEqual(pairings('beads',[],rows,false,await p.scores()),[]);
});
test('retry after order failure and prefer website productId over barcode',async()=>{
  let calls=0;
  const p=createProfile('a',null,async()=>{
    if (++calls===1) throw Error('transient');
    return [{customer_id:'a',status:'payment received',items:[{productId:'R2',code:'R1',qty:1}]}];
  });
  assert.equal(await pick(p),'R1');
  assert.equal(await pick(p),'R2');
  assert.equal(calls,2);
});
