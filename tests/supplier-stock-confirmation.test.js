import test from 'node:test';
import assert from 'node:assert/strict';
import manifest from '../lib/supplier-confirmed-stock.json' with {type:'json'};
import {excelStockConfirmed,excelOrPositillAvailable,verifiedPositivePositillStock} from '../lib/supplier-stock-confirmation.mjs';
import {validateInstoreBridgeStock} from '../api/stock.js';
import {withPositillObservation,hasVerifiedInstoreUnit} from '../lib/positill-selling-unit.mjs';
import {instoreQuantityLimit,sarongiRequestAvailability} from '../lib/sarongi-instore-requests.mjs';
import {addBasketLine} from '../lib/basket-lines.mjs';
import {readFile} from 'node:fs/promises';
import {isToOrderProduct,isLandedStockAvailable,normaliseStockQty} from '../lib/order-stock-guard.mjs';

test('all 617 positive Excel entries match their complete code without dropping colour or size suffixes',()=>{
  assert.equal(manifest.positiveCodes.length,617);
  assert.ok(manifest.positiveCodes.every(code=>typeof code==='string'&&code));
  for(const code of manifest.positiveCodes)assert.equal(excelStockConfirmed(code),true,code);
  assert.ok(manifest.positiveCodes.includes('B-BOW-2104'));
  assert.equal(Object.hasOwn(manifest,'rows'),false,'No supplier quantities or prices are shipped to customers');
  for(const sku of ['B-BOW2104','b-bow-2104'])assert.equal(excelStockConfirmed(sku),true);
  for(const sku of ['B-BOW210','B-BOW2104FAKE','B BOW2104','OTHER'])assert.equal(excelStockConfirmed(sku),false,sku);
});
test('Excel confirmation wins over zero Positill; an unlisted product requires a positive balance',()=>{
  for(const qty of [null,0,-3,5])assert.equal(excelOrPositillAvailable('B-BOW2104',qty),true);
  assert.equal(excelStockConfirmed('KANK3101'),false);
  for(const qty of [null,undefined,'',0,-3])assert.equal(excelOrPositillAvailable('KANK3101',qty),false);
  for(const qty of [1,14])assert.equal(excelOrPositillAvailable('KANK3101',qty),true);
  const stale=sarongiRequestAvailability('KANK3101',{state:'in_stock',label:'In stock',canOrder:true},0);
  assert.equal(stale.canOrder,false);assert.equal(stale.state,'out_of_stock');assert.equal(stale.label,'Out of stock');
  assert.equal(sarongiRequestAvailability('KANK3101',stale,3).canOrder,true);
  assert.equal(verifiedPositivePositillStock({stockQty:4,supplier:'SARONGI'}),false);
  assert.equal(verifiedPositivePositillStock({stockQty:4,stockSource:'positill_live',stockCheckedAt:new Date(100000).toISOString()},100000),true);
  assert.equal(verifiedPositivePositillStock({stockQty:4,stockSource:'positill_live',stockCheckedAt:new Date(100000).toISOString()},140000),false);
});
test('B-BOW2104 live zero stays zero, verifies EACH and adds through the real basket reducer at the unchanged website price',()=>{
  const source=Object.freeze({CODE:'B-BOW2104',ONHAND:0,BOOKED:0,UNITS:'EACH',DESCR:'COCONUT BOWL POWA SHELL 11CM',PRICE_A:43.04});
  const current=validateInstoreBridgeStock('B-BOW2104',source);
  assert.equal(current.qty,0);assert.equal(current.availability.canOrder,true);assert.equal(current.availability.label,'Stock available');
  const product=withPositillObservation({sku:'B-BOW2104',id:'B-BOW2104',isExtendedRange:true,price:49.5,image:'unchanged-bowl.jpg'},current);
  assert.equal(hasVerifiedInstoreUnit(product),true);assert.equal(product.unitsOfIssue,'EACH');assert.equal(product.stockQty,0);
  const prior=[{product:{sku:'EXISTING',price:3},qty:2}];const before=structuredClone(prior);
  const result=addBasketLine(prior,{product,qty:1},{quantityCapForProduct:instoreQuantityLimit});
  assert.deepEqual(prior,before);assert.equal(result.addedQty,1);assert.equal(result.items[1].product.price,49.5);assert.equal(result.items[1].product.stockQty,0);
  const unavailable=validateInstoreBridgeStock('KANK3101',{...source,CODE:'KANK3101'});
  assert.equal(unavailable.availability.canOrder,false);
});

test('the actual App quantity policy permits Excel-confirmed zero stock in either customer surface without relaxing ordinary zero stock',async()=>{
  const source=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
  const start=source.indexOf('function productStockQtyForCart('),end=source.indexOf('function normalizeCartQtyInput(',start);
  assert.ok(start>0&&end>start);
  const policy=new Function('excelStockConfirmed','isToOrderProduct','isLandedStockAvailable','instoreQuantityLimit','normaliseStockQty','CART_QTY_UNLIMITED',source.slice(start,end)+';return cartQtyCapForProduct;')(excelStockConfirmed,isToOrderProduct,isLandedStockAvailable,instoreQuantityLimit,normaliseStockQty,9999);
  for(const isExtendedRange of [false,true])assert.ok(policy({sku:'B-BOW2104',stockQty:0,isExtendedRange})>=1);
  assert.equal(policy({sku:'OTHER',stockQty:0}),0);
  assert.equal(policy({sku:'OTHER',stockQty:3}),3);
});
