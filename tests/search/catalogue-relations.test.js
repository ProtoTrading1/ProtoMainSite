import test from 'node:test';
import assert from 'node:assert/strict';
import { pairings, pairingAnchors } from '../../src/lib/searchPairings.js';
import { createProfile } from '../../src/lib/pairingProfile.js';

const row = (sku,name,extra={}) => ({sku,name,stockQty:5,...extra});
const mug = row('M1','Blue travel mug',{categoryPath:['Home','Travel mugs']});
const results = (items, seed=mug) => pairings(seed.sku,[seed],items).map(p=>p.sku);
test('exact short codes isolate purchase history and main colour holds apply to suggestions',()=>{
  const exact = row('1021','Travel mug');
  const other = row('10211','Pencil');
  assert.deepEqual(pairingAnchors('1021',[other,exact]),[exact]);
  assert.deepEqual(pairingAnchors('102',[other,exact]),[other,exact]);
  const controls = [{image:'/red.jpg',unavailable:true}];
  assert.deepEqual(results([row('R','Travel mug lid',{image:'/red.jpg',colourControls:controls}),
    row('B','Travel mug lid',{image:'/blue.jpg',colourControls:controls})]),['B']);
});
test('new product types use precise category and title evidence, not colour, units or brand',()=>{
  const lid = row('L','Replacement lid',{categoryPath:mug.categoryPath});
  assert.deepEqual(results([row('Z','Blue pen'),row('T','Silver coffee mugs'),lid]),['L','T']);
  assert.deepEqual(results([row('Z','MOTARRO BLUE STAPLER 12MM')],row('K','MOTARRO BLUE RULER 12MM')),[]);
  assert.deepEqual(results([row('Z','Gold jewellery case',{categoryLabel:'Jewellery'})],row('K','Gold phone case',{categoryLabel:'Electronics'})),[]);
  assert.deepEqual(results([row('Z','Spoon',{categoryPath:['Home','General']})],row('K','Lamp',{categoryPath:['Home','General']})),[]);
});
test('generic forms alone cannot introduce unrelated goods',()=>{
  const gift = row('G','GIFT BAG FEATHER PRINT W/GLIT');
  const leather = row('L','Leather bag');
  assert.deepEqual(results([gift,row('L2','Leather shoulder bags')],leather),['L2']);
  assert.deepEqual(results([leather],gift),[]);
  assert.deepEqual(results([row('P','Pencil case')],row('C','Phone case')),[]);
  assert.deepEqual(results([row('U','Travel mug lid',{colourUnavailable:true})]),[]);
});
test('specific descriptions rank compatible candidates, only within eligible matches',()=>{
  const plain = row('A','Mug holder');
  const better = row('B','Mug lid',{description:'For travel mugs'});
  assert.deepEqual(results([plain,better]),['B','A']);
  assert.deepEqual(results([row('C','Blue scissors',{description:'For travel mugs'})]),[]);
});
test('reject unavailable, aliases, group children, missing hits and repeats',()=>{
  const seed = {...mug,barcode:'A',variants:[{sku:'CHILD'}]};
  const rows = ['M1','A','CHILD'].map(k=>row(k,'Mug handle'));
  for(const flag of [{stockQty:0},{hidden:true},{unavailable:true},{is_active:false},{imageStatus:'hidden'},
    {availability:{canOrder:false}},{listing_control:{status:'hidden'}},{stockUnitConfigured:false}])
    rows.push(row('X','Travel mug lid',flag));
  assert.deepEqual(results(rows,seed),[]);
  assert.deepEqual(pairings('M1',[],[mug]),[]);
  assert.deepEqual(results([row('1','Mug handle'),row('2','Mug handle')]),['1']);
});
test('repeat purchase combinations are account-specific and ignore mixed bulk orders',async()=>{
  const order = (id,items) => ({customer_id:id,status:'completed',items:items.map(productId=>({productId,qty:1}))});
  const p=createProfile('a',null,async()=>[order('a',['M1','F']),order('a',['M1','F']),order('b',['M1','B']),
    order('a',['M1','B']),...Array(2).fill(order('a',['M1','X','1','2','3','4','5','6','7']))]);
  const rows=[row('F','Coffee filters'),row('B','Duvet'),row('X','Pillow')];
  const scores=await p.scores();
  assert.deepEqual(pairings('M1',[mug],rows,false,scores,rows,p.together([mug])).map(x=>x.sku),['F']);
  assert.deepEqual(results(rows),[]);
});
test('unseen product deep in an 8000-row catalogue, no global sort or stock writes',()=>{
  const items=Array.from({length:7999},(_,i)=>row(String(i),'Folders '+i));
  items.push(row('8000','Mug lid'));
  Object.freeze(items);
  assert.deepEqual(results(items),['8000']);
  assert.equal(items[0].sku,'0');
});
test('expired stock is only a probe and the candidate set stays bounded',()=>{
  const rows=Array.from({length:12},(_,i)=>row(String(i),'Mug lid '+i,{stockQty:null,stockSource:'unavailable'}));
  assert.equal(pairings('M1',[mug],rows,true).length,3);
  assert.deepEqual(results(rows),[]);
});
