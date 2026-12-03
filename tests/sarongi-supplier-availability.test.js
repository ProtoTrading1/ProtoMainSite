import test from 'node:test';
import assert from 'node:assert/strict';
import {isSarongiSupplier,attachSarongiAvailability} from '../lib/sarongi-supplier-availability.mjs';
import {withSarongiAvailability} from '../api/_sarongi-supplier-availability.js';
import {sarongiStockAvailable} from '../lib/reviewed-colour-options.mjs';

test('future supplier items are available by exact supplier identity, never by a name or SKU prefix',()=>{
  for(const supplier_name of ['SARONGI',' Sarongi '])assert.equal(sarongiStockAvailable({sku:'FUTURE-NEW',supplier_name,stockQty:0}),true);
  for(const product of [{sku:'KNEW0000'},{sku:'NEW',name:'Sarongi bracelet'},{sku:'NEW',supplier_name:'NOT SARONGI'},{sku:'NEW',supplier:'SARONGI OTHER'}])assert.equal(isSarongiSupplier(product),false);
});
test('Showroom products, including variants, inherit only the exact verified source-index supplier identity',()=>{
  const input=[{sku:'NEW',stockQty:-8,price:13,unitsOfIssue:'6PC',isArchived:false},{sku:'OTHER',stockQty:0},{sku:'GROUP',variants:[{sku:'NEW',stockQty:-8},{sku:'OTHER'}]}];
  const before=structuredClone(input);
  const result=attachSarongiAvailability(input,[{sku:'NEW',supplier_name:'SARONGI'},{sku:'OTHER',supplier_name:'OTHER'}]);
  assert.deepEqual(input,before);
  assert.equal(sarongiStockAvailable(result[0]),true);
  assert.equal(sarongiStockAvailable(result[1]),false);
  assert.equal(sarongiStockAvailable(result[2].variants[0]),true);
  assert.equal(sarongiStockAvailable(result[2].variants[1]),false);
  assert.deepEqual({...result[0],supplierAvailabilitySource:undefined},{...before[0],supplierAvailabilitySource:undefined});
});
test('source lookup is read-only and a failed supplier read preserves the catalogue and known-code fallback',async()=>{
  const operations=[];
  const query={select(...args){operations.push(['select',...args]);return this;},eq(...args){operations.push(['eq',...args]);return this;},order(){return this;},range(){return {data:[{sku:'FUTURE',supplier_name:'SARONGI'}],count:1};}};
  const client={from(table){assert.equal(table,'extended_range_items');return query;}};
  const products=[{sku:'FUTURE',stockQty:0}];
  assert.equal(sarongiStockAvailable((await withSarongiAvailability(products,client))[0]),true);
  assert.deepEqual(operations,[['select','sku, supplier_name',{count:'exact'}],['eq','supplier_name','SARONGI']]);
  const fallback=await withSarongiAvailability([{sku:'KBRA2013',stockQty:0},{sku:'OTHER'}],{from(){throw Error('offline');}});
  assert.equal(sarongiStockAvailable(fallback[0]),true);
  assert.equal(sarongiStockAvailable(fallback[1]),false);
});
