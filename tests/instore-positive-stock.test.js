import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExtendedRangeProducts } from '../api/extended-range.js';
import { readFreshInstoreStock } from '../api/stock.js';
import { resolveInstoreOrderLine } from '../api/send-order.js';

const codes=['8610402060','8610410208N','8640000291','8640000292','8640000293','8640000294','8640000295','8640000296','8640000297','8640000298'];
const base=sku=>({sku,barcode:sku,title:'Synthetic pack fixture',price:29.5,available_stock:1,image_source:'nutstore',
  image_url:'https://images.example.test/fixture.jpg',image_review_status:'verified',visibility_status:'search_only',is_active:true});

test('all ten reported codes are discoverable at 1, 8, 9 and 10 available selling units',()=>{
  for(const qty of [1,8,9,10]){
    const products=buildExtendedRangeProducts(codes.map(code=>({...base(code),available_stock:qty})));
    assert.equal(products.length,10);assert.ok(products.every(p=>p.stockQty===qty&&p.availability.canOrder));
  }
  for(const available_stock of [0,-1,null,undefined,'',NaN,0.5]) assert.deepEqual(buildExtendedRangeProducts([{...base(codes[0]),available_stock}]),[]);
  for(const fields of [{price:0},{image_review_status:'pending'},{is_active:false},{listing_control_status:'hidden'}]) assert.deepEqual(buildExtendedRangeProducts([{...base(codes[0]),...fields}]),[]);
});

test('low-stock discovery, fresh stock/unit checks and the existing order resolver agree',async()=>{
  for(const qty of [1,8,9,10]){
    const sku=codes[0],indexRow={...base(sku),available_stock:qty};
    const bridgeRow={CODE:sku,DESCR:indexRow.title,UNITS:'PKT,10',PRICE_A:25.65,ONHAND:qty+2,BOOKED:2};
    const db={from(table){const q={select(){return q;},eq(){return q;},in(){return q;},limit(){return q;},then(resolve){return Promise.resolve({data:table==='extended_range_items'?[indexRow]:[],error:null}).then(resolve);}};return q;},rpc:async()=>({data:[],error:null})};
    let reads=0;
    const current=await readFreshInstoreStock(sku,{indexClient:db,bridgeEnv:{STOCK_SQL_BRIDGE_URL:'https://bridge.example.test',STOCK_SQL_BRIDGE_KEY:'synthetic-test-only'},fetchBridge:async()=>{reads++;return Response.json({row:bridgeRow});}});
    assert.equal(reads,1);assert.equal(current.qty,qty);assert.equal(current.unitsOfIssue,'PACK 10');assert.equal(current.availability.canOrder,true);
    const line=resolveInstoreOrderLine({qty:1,product:{sku,isExtendedRange:true,price:0.01}},{indexRow,bridgeRow});
    assert.equal(line.product.price,29.5);assert.equal(line.product.unitsOfIssue,'PACK 10');
  }
});
