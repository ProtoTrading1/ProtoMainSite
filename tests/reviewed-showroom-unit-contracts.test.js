import test from 'node:test';
import assert from 'node:assert/strict';
import {validateShowroomStockObservation,overlayShowroomLiveStock} from '../lib/showroom-live-stock.mjs';
import {validateShowroomStockBatch} from '../lib/showroom-batch-stock.mjs';
import {refreshCatalogueStock} from '../api/_catalogue-stock.js';
import {createStockHandler} from '../api/stock.js';
import {resolveStandardPrices} from '../api/send-order.js';
import {adapt} from '../api/products.js';

const fixtures=[
  {
    "sku": "8640000125-LPNK",
    "barcode": "8640000125",
    "title": "PARTY PAPER FANS | LIGHT PINK AND WHITE | 6PCS",
    "units_of_issue": "6PCS",
    "pack_description": "6PCS",
    "price": 29.5,
    "qty": 33,
    "description": "PARTY PAPER FANS 6PC"
  },
  {
    "sku": "8640000126-MIXB",
    "barcode": "8640000126",
    "title": "PARTY PAPER FANS | MIXED BRIGHT COLOURS | 6PCS",
    "units_of_issue": "6PCS",
    "pack_description": "6PCS",
    "price": 29.5,
    "qty": 44,
    "description": "PARTY PAPER FANS 6PC"
  },
  {
    "sku": "8640000127-RED",
    "barcode": "8640000127",
    "title": "PARTY PAPER FANS | RED AND WHITE | 6PCS",
    "units_of_issue": "6PCS",
    "pack_description": "6PCS",
    "price": 29.5,
    "qty": 26,
    "description": "PARTY PAPER FANS 6PC"
  },
  {
    "sku": "8640000128-LBLU",
    "barcode": "8640000128",
    "title": "PARTY PAPER FANS | LIGHT BLUE AND WHITE | 6PCS",
    "units_of_issue": "6PCS",
    "pack_description": "6PCS",
    "price": 29.5,
    "qty": 22,
    "description": "PARTY PAPER FANS 6PC"
  },
  {
    "sku": "8640000129-GRN",
    "barcode": "8640000129",
    "title": "PARTY PAPER FANS | GREEN AND WHITE | 6PCS",
    "units_of_issue": "6PCS",
    "pack_description": "6PCS",
    "price": 29.5,
    "qty": 31,
    "description": "PARTY PAPER FANS 6PC"
  },
  {
    "sku": "8640000130-YEL",
    "barcode": "8640000130",
    "title": "PARTY PAPER FANS | YELLOW AND WHITE | 6PCS",
    "units_of_issue": "6PCS",
    "pack_description": "6PCS",
    "price": 29.5,
    "qty": 20,
    "description": "PARTY PAPER FANS 6PC"
  },
  {
    "sku": "8640000131-DPNK",
    "barcode": "8640000131",
    "title": "PARTY PAPER FANS | DARK PINK AND WHITE | 6PCS",
    "units_of_issue": "6PCS",
    "pack_description": "6PCS",
    "price": 29.5,
    "qty": 36,
    "description": "PARTY PAPER FANS 6PC"
  },
  {
    "sku": "8640000132-BLK",
    "barcode": "8640000132",
    "title": "PARTY PAPER FANS | BLACK AND WHITE | 6PCS",
    "units_of_issue": "6PCS",
    "pack_description": "6PCS",
    "price": 29.5,
    "qty": 30,
    "description": "PARTY PAPER FANS 6PC"
  },
  {
    "sku": "8640000133-MIXA",
    "barcode": "8640000133",
    "title": "PARTY PAPER FANS | MIXED BRIGHT COLOURS | 6PCS",
    "units_of_issue": "6PCS",
    "pack_description": "6PCS",
    "price": 29.5,
    "qty": 26,
    "description": "PARTY PAPER FANS 6PC"
  },
  {
    "sku": "8640000134-DGRN",
    "barcode": "8640000134",
    "title": "PARTY PAPER FANS | DARK GREEN AND RED | 6PCS",
    "units_of_issue": "6PCS",
    "pack_description": "6PCS",
    "price": 29.5,
    "qty": 21,
    "description": "PARTY PAPER FANS 6PC"
  },
  {
    "sku": "ME164-32",
    "barcode": "ME164-32",
    "title": "MOTARRO FIMO BEADS | HEARTS | 10PCS",
    "units_of_issue": "10PCS",
    "pack_description": "10PCS",
    "price": 7,
    "qty": 19,
    "description": "MOTARRO HEARTS FIMO BEADS 10PC"
  },
  {
    "sku": "ME164-34",
    "barcode": "ME164-34",
    "title": "MOTARRO FIMO BEAD | FRUIT | 10PCS",
    "units_of_issue": "10PCS",
    "pack_description": "10PCS",
    "price": 7,
    "qty": 6,
    "description": "MOTARRO FRUIT FIMO BEADS 10PC"
  },
  {
    "sku": "ME164-4",
    "barcode": "ME164-4",
    "title": "MOTARRO FIMO BEADS | APPLE | ±16PCS",
    "units_of_issue": "±16PCS",
    "pack_description": "±16PCS",
    "price": 7,
    "qty": 11,
    "description": "MOTARRO APPLE FIMO BEADS +-16PC"
  },
  {
    "sku": "ME164-45",
    "barcode": "ME164-45",
    "title": "MOTARRO FIMO BEADS | LIPS | ±16PCS",
    "units_of_issue": "±16PCS",
    "pack_description": "±16PCS",
    "price": 7,
    "qty": 16,
    "description": "MOTARRO LIPS FIMO BEADS +-16PC"
  },
  {
    "sku": "ME164-46",
    "barcode": "ME164-46",
    "title": "MOTARRO  FIMO BEADS | PAW | ±16PCS",
    "units_of_issue": "±16PCS",
    "pack_description": "±16PCS",
    "price": 6.5,
    "qty": 14,
    "description": "MOTARRO PAW FIMO BEADS +-16PC"
  },
  {
    "sku": "ME164-5",
    "barcode": "ME164-5",
    "title": "MOTARRO FIMO BEADS | GRAPES | ±16PCS",
    "units_of_issue": "±16PCS",
    "pack_description": "±16PCS",
    "price": 7,
    "qty": 23,
    "description": "MOTARRO GRAPES FIMO BEADS +-16PC"
  },
  {
    "sku": "PD2",
    "barcode": "PD2",
    "title": "PAPER PLATES | WHITE | 230mm | 50PCS",
    "units_of_issue": "50PCS",
    "pack_description": "50PCS",
    "price": 39.5,
    "qty": 96,
    "description": "PAPER PLATES 50PC 230MM"
  },
  {
    "sku": "PTSA",
    "barcode": "PTSA",
    "title": "TISSUE PAPER | BRIGHT / PASTAL COLOURS | 10PCS",
    "units_of_issue": "10PCS",
    "pack_description": "10PCS",
    "price": 29.5,
    "qty": 115,
    "description": "TISSUE PAPER 10PCS BRIGHT/PASTEL"
  }
].concat([{"sku":"MU146-3","barcode":"MU146-3","title":"MOTARRO FLASH CARDS | MULTIPLICATION | 27 SHEETS","units_of_issue":"EACH","pack_description":"EACH","price":18.5,"qty":15,"description":"MOTARRO FLASH CARDS MULTIPLICATION 27-SH","sourceRaw":"27PC"},{"sku":"66-0505","barcode":"66-0505","title":"TREELINE FILE FASTENERS | SILVER | 80mm | 50 SETS","units_of_issue":"50 SETS","pack_description":"50 SETS","price":31,"qty":48,"description":"FILE FASTENER 80MM 50SETS TREELINE","sourceRaw":"50SETS"},{"sku":"708-021","barcode":"708-021","title":"WALDO TRIMMING KNIFE BLADES | 5PCS","units_of_issue":"5PCS","pack_description":"5PCS","price":10.5,"qty":10,"description":"WALDO BLADES 5PC","sourceRaw":"CARD,5"},{"sku":"CANDNEO","barcode":"CANDNEO","title":"CANDLES | NEON CANDLES |  10 CANDLES","units_of_issue":"10PCS","pack_description":"10PCS","price":9.5,"qty":28,"description":"CANDLES NEON COLOURS 10PC","sourceRaw":"CARD"},{"sku":"MF01","barcode":"MF01","title":"MICROFIBRE CLEANING CLOTH | 40×48cm | 2PCS","units_of_issue":"2PCS","pack_description":"2PCS","price":37.5,"qty":13,"description":"DISHCLOTH  MICROFIBER 2PC 40X48CM","sourceRaw":"2PCE"},{"sku":"MF08","barcode":"MF08","title":"MICROFIBRE KITCHEN TOWELS | 40 × 60cm | PACK OF 2 | DESIGNS MAY VARY","units_of_issue":"2PCS","pack_description":"2PCS","price":41,"qty":19,"description":"DISHCLOTH MICROFIBER 2PCE","sourceRaw":"2PCE"},{"sku":"XD2","barcode":"XD2","title":"CHRISTMAS CRACKERS | SMALL | 6PCS","units_of_issue":"6PCS","pack_description":"6PCS","price":45,"qty":38,"description":"XMAS CRACKERS 6PC SMALL","sourceRaw":"BOX,6"}]);
const raw=(f,overrides={})=>({CODE:f.barcode,ONHAND:f.qty,BOOKED:0,UNITS:f.sourceRaw||'PKT',DESCR:f.description,...overrides});
const published=f=>({sku:f.sku,barcode:f.barcode,title:f.title, price:f.price,units_of_issue:f.units_of_issue,pack_description:f.pack_description,min_order_qty:1,stock_qty:0,available_stock:0,to_order:false,image_url_one:'https://images.example.test/unchanged.jpg'});
const proof=f=>new Map([[f.barcode,validateShowroomStockObservation(f.barcode,raw(f))]]);
function db(values){return {from(table){assert.equal(table,'website_stock');const q={select(){return q;},or(){return q;},eq(){return q;},ilike(){return q;},limit(){return Promise.resolve({data:values});},in(key,ids){return Promise.resolve({data:values.filter(row=>ids.includes(row[key]))});}};return q;},async rpc(){return {data:[]};}};}
test('all 25 reviewed listings return actual selling-unit quantities without changing label, price or image',()=>{
 for (const f of fixtures) {
  const original=adapt(published(f),[]),before=structuredClone(original);
  const [actual]=overlayShowroomLiveStock([original],proof(f));
  assert.equal(actual.stockOnHand,f.qty,f.sku);
  assert.equal(actual.stockSource,'positill_live');
  assert.equal(actual.availability.canOrder,true);
  for(const field of ['sku','barcode','unitsOfIssue','sellingUnit','packDescription','price','image','images'])assert.deepEqual(actual[field],before[field],f.sku+field);
  assert.deepEqual(original,before);
 }
});
test('real stock handler, batch discovery and checkout agree for every reviewed listing',async()=>{
 const stamp=Date.now(),codes=fixtures.map(f=>f.barcode),report={ok:true,schemaVersion:'proto.sql-report.v1',report:{id:'stock.website_balances'},params:{skus:codes},rows:fixtures.map(f=>raw(f)),rowCount:fixtures.length,meta:{source:'POSWINSQL',readOnly:true,backendCompatible:true,requestedCount:codes.length,rowCapReached:false,missingCodes:[],generatedAt:new Date(stamp).toISOString()}};
 const records=validateShowroomStockBatch(report,codes,{now:stamp});
 const products=fixtures.map(f=>adapt(published(f),[]));
 const refreshed=await refreshCatalogueStock(products,{readStock:async()=>records});
 assert.deepEqual(refreshed.map(p=>p.stockOnHand),fixtures.map(f=>f.qty));
 for (const f of fixtures) {
  const row=published(f),res={setHeader(){},status(n){this.code=n;return this;},json(value){this.value=value;return this;}};
  await createStockHandler({authenticate:async()=>({}),approve:async()=>true,getClient:()=>db([row]),readStock:async()=>proof(f)})({method:'GET',query:{sku:f.barcode,website_sku:f.sku}},res);
  assert.equal(res.code,200,f.sku);assert.equal(res.value.qty,f.qty,f.sku);assert.equal(res.value.stock_source,'positill_live');
  const [line]=await resolveStandardPrices([{qty:1,product:{sku:f.sku,code:f.barcode,checkoutSnapshot:{unitPrice:products.find(p=>p.sku===f.sku).price,stockQty:f.qty}}}],{index:db([row]),readStock:async()=>proof(f)});
  assert.equal(line.product.stockOnHand,f.qty,f.sku);assert.equal(line.product.unitsOfIssue,products.find(p=>p.sku===f.sku).unitsOfIssue);assert.equal(line.product.price,products.find(p=>p.sku===f.sku).price);
 }
});
test('ordinary unknown packets and pins without piece-count proof remain unavailable; exact contract fails closed',()=>{
 const f=fixtures[0],p=adapt(published(f),[]);
 for(const row of [raw(f,{DESCR:'DIFFERENT DESCRIPTION 10PC'}),raw(f,{DESCR:null}),raw(f,{UNITS:'EACH'}),raw(f,{UNITS:'PKT,12'})]){
  const observed=validateShowroomStockObservation(f.barcode,row);
  assert.equal(overlayShowroomLiveStock([p],new Map([[f.barcode,observed]]))[0].stockOnHand,null);
 }
 for(const change of [{sku:'NEW-ALIAS'},{unitsOfIssue:'11PCS'},{unitsOfIssue:'EACH'},{unitsOfIssue:'-10PCS'}, {stockUnitConfigured:false}]){
  assert.equal(overlayShowroomLiveStock([{...p,...change}],proof(f))[0].stockOnHand,null);
 }
 const unknown={sku:'OTHER',barcode:'OTHER',unitsOfIssue:'10PCS'};
 const otherObservation=validateShowroomStockObservation('OTHER',{CODE:'OTHER',ONHAND:19,BOOKED:0,UNITS:f.sourceRaw||'PKT',DESCR:f.description});
 assert.equal(overlayShowroomLiveStock([unknown],new Map([['OTHER',otherObservation]]))[0].stockOnHand,null);
 const pin={sku:'8610100412N',barcode:'8610100412N',unitsOfIssue:'±800PCS'};
 assert.equal(overlayShowroomLiveStock([pin],new Map([[pin.sku,validateShowroomStockObservation(pin.sku,{CODE:pin.sku,ONHAND:19,BOOKED:0,UNITS:'PKT',DESCR:'EYE PINS 35mm +-100g'})]]))[0].stockOnHand,null);
});
test('reviewed packet must still have a fresh balance; zero and booked stock stay correct',()=>{
 const f=fixtures[0],p=adapt(published(f),[]);
 for(const [onhand,booked,expected] of [[19,8,11],[19,19,0],[2,8,0]]) {
  const current=validateShowroomStockObservation(f.barcode,raw(f,{ONHAND:onhand,BOOKED:booked}));
  const [result]=overlayShowroomLiveStock([p],new Map([[f.barcode,current]]));
  assert.equal(result.stockOnHand,expected);assert.equal(result.availability.canOrder,expected>0);
 }
 assert.equal(overlayShowroomLiveStock([p],new Map())[0].stockOnHand,null);
 const stale=validateShowroomStockObservation(f.barcode,raw(f),{now:Date.now()-31000});
 assert.equal(overlayShowroomLiveStock([p],new Map([[f.barcode,stale]]))[0].stockOnHand,null);
});

test('MU146-3 exact retail box contract; the other 27PC codes remain held and adjacent EACH products agree',()=>{
  const f=fixtures.find(item=>item.sku==='MU146-3');
  const p=adapt(published(f),[]), observation=proof(f);
  const [result]=overlayShowroomLiveStock([p],observation);
  assert.equal(result.stockOnHand,15); assert.equal(result.unitsOfIssue,'EACH'); assert.equal(result.price,18.5);
  for(const patch of [{sku:'MU146-2'}, {unitsOfIssue:'27PC',stockUnitConfigured:false}, {unitsOfIssue:'BOX 27'}]){
    assert.equal(overlayShowroomLiveStock([{...p,...patch}],observation)[0].stockOnHand,null);
  }
  for(const row of [raw(f,{DESCR:'OTHER FLASH CARDS 27PC'}),raw(f,{UNITS:'27PCS'}),raw(f,{UNITS:'27'}),raw(f,{UNITS:'PKT'})]){
    if(row.UNITS==='27') { assert.throws(()=>validateShowroomStockObservation(f.barcode,row)); continue; }
    assert.equal(overlayShowroomLiveStock([p],new Map([[f.barcode,validateShowroomStockObservation(f.barcode,row)]]))[0].stockOnHand,null);
  }
  const controls=[{sku:'ME402-45',qty:8,description:'MOTARRO SEA LIFE DIY BEADS +-50G'},{sku:'ME402-41',qty:10,description:'MOTARRO DIAMOND DIY CRYSTAL BEADS +-50G'}];
  const products=controls.map(c=>adapt(published({...c,barcode:c.sku,title:c.description,price:11,units_of_issue:'EACH',pack_description:'EACH'}),[]));
  const records=new Map(controls.map(c=>[c.sku,validateShowroomStockObservation(c.sku,{CODE:c.sku,ONHAND:c.qty,BOOKED:0,UNITS:'EACH',DESCR:c.description})]));
  assert.deepEqual(overlayShowroomLiveStock(products,records).map(x=>x.stockOnHand),[8,10]);
});
