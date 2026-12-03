import test from 'node:test';
import assert from 'node:assert/strict';
import views from '../lib/834-reviewed-views.json' with {type:'json'};
import {withBallsColour,ballsCustomerOptions} from '../lib/834-customer-gallery.mjs';
import {ballsManifestHash,resolveBallsOrder} from '../lib/834-order.mjs';
import {addBasketLine} from '../lib/basket-lines.mjs';

function fixture(){
 const receipt={status:'complete',protocol:'proto.834-public-family.v1',receiptId:'00000000-0000-4000-8000-000000000834',sku:'8-34',barcode:'8-34',destination:'website',mainViewId:'gold',views:structuredClone(views),manifestHash:''};
 receipt.manifestHash=ballsManifestHash(receipt);
 const product={id:'8-34',sku:'8-34',code:'8-34',barcode:'8-34',name:'CHRISTMAS BAUBLES | 6cm | GOLD',title:'CHRISTMAS BAUBLES | 6cm | GOLD',originalDescription:'CHRISTMAS BAUBLES | 6cm | GOLD',price:36,unitsOfIssue:'10PC',stockQty:14,stockOnHand:14,image:views[0].image.url,images:views.map(v=>v.image.url),ballsFamily:receipt};
 const row={sku:'8-34',barcode:'8-34',image_url_one:views[0].image.url,units_of_issue:'10PC',to_order:false};
 const source={authority:'live-exact-code-observation',canonicalCode:'8-34',units:'10PC',priceInclVat:36,onHand:14,booked:0,available:14,observedAt:new Date().toISOString()};
 return {product,receipt,row,source};
}
test('all six chosen colours update title, description and image together without changing stock identity',()=>{
 const {product}=fixture(),before=structuredClone(product);
 let selected=product;
 for(const view of [...views,...views.slice().reverse()]){
   selected=withBallsColour(selected,view.label);
   const name='CHRISTMAS BAUBLES | 6cm | '+view.label.toUpperCase();
   for(const field of ['name','title','description','originalDescription'])assert.equal(selected[field],name);
   assert.equal(selected.image,view.image.url);
   assert.equal(ballsCustomerOptions(selected).length,6);
   assert.equal(selected.ballsCanonicalMain,views[0].image.url);
   for(const field of ['id','sku','code','barcode','price','unitsOfIssue','stockQty','stockOnHand'])assert.equal(selected[field],product[field]);
 }
 assert.deepEqual(product,before);
 assert.equal(withBallsColour(product,'Unreviewed'),product);
 assert.equal(withBallsColour({...product,ballsFamily:{...product.ballsFamily,status:'pending'}},'Blue').name,product.name);
});
test('each colour reaches an added basket line with its matching name, photo and preference',()=>{
 const {product}=fixture();let basket=[];
 for(const view of views){
  basket=addBasketLine(basket,{product:withBallsColour(product,view.label),qty:1,preference:view.label},{quantityCapForProduct:p=>p.stockQty}).items;
 }
 assert.equal(basket.length,6);
 for(const [i,line] of basket.entries()){
  assert.equal(line.product.name,'CHRISTMAS BAUBLES | 6cm | '+views[i].label.toUpperCase());
  assert.equal(line.product.image,views[i].image.url);
  assert.equal(line.preference,views[i].label);
  assert.equal(line.product.sku,'8-34');
 }
});
test('authoritative order rebuild corrects forged or stale Gold names for every colour and retains the shared cap',()=>{
 const f=fixture(),items=views.map(v=>({qty:1,preference:v.label,product:{sku:'8-34',name:'GOLD',price:0.01,image:'https://wrong.invalid/gold.jpg'}}));
 const result=resolveBallsOrder(items,f);
 for(const [i,line]of result.items.entries()){
  assert.equal(line.product.name,'CHRISTMAS BAUBLES | 6cm | '+views[i].label.toUpperCase());
  assert.equal(line.product.image,views[i].image.url);
  assert.equal(line.preference,views[i].label);
  assert.equal(line.product.price,36);
  assert.equal(line.product.sku,'8-34');
 }
 assert.equal(result.totalQuantity,6);
 assert.equal(result.sharedAvailable,14);
 assert.throws(()=>resolveBallsOrder(items.map(i=>({...i,qty:3})),f),/14 tubes/);
});
