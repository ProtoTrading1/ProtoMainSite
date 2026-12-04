// NEVER MERGE: protected, exact Preview + Test database only. No email or real order capture.
import {requireAuth} from './_auth.js';
import {isShowroomTest} from '../lib/showroom-test-mode.mjs';
import {showroomTestGateway} from '../lib/showroom-test-gateway.mjs';
import {readShowroomPolicies} from '../lib/showroom-listing-policy.mjs';
import {resolveAuthoritativePrices} from './send-order.js';
import {validateShowroomStockObservation} from '../lib/showroom-live-stock.mjs';
const SKUS=['TEST-SHOWROOM-SINGLE-20261204','TEST-SHOWROOM-COLOURS-20261204'];
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(!isShowroomTest(process.env))return res.status(404).json({error:'Not found'});
 if(!['GET','POST'].includes(req.method))return res.status(405).end();
 const user=await requireAuth(req,res);if(!user)return;
 if(!['george@proto.co.za','danieljoffeinfo@gmail.com','online@proto.co.za'].includes(user.email?.toLowerCase()))return res.status(403).json({error:'Test owner required'});
 try{
  const db=showroomTestGateway(req.headers.authorization,process.env.VITE_SUPABASE_ANON_KEY);
  const {data:rows,error}=await db.from('website_stock').select('*').in('sku',SKUS);if(error||rows.length!==2)throw Error('Test fixture missing');
  if(req.method==='GET'){
   const {data:invariants,error:invariantError}=await db.rpc('showroom_policy_test_invariants_v1',{});if(invariantError)throw invariantError;
   return res.status(200).json({testOnly:true,invariants,products:await readShowroomPolicies(rows.map(r=>({sku:r.sku,name:r.title,price:Number(r.price),stockQty:Number(r.available_stock),image:r.image_url_one,images:[r.image_url_one,r.image_url_two].filter(Boolean)})),db)});
  }
  const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
  if(!body||Object.keys(body).sort().join(',')!=='items,operationId'||!/^[a-f0-9-]{36}$/.test(body.operationId)||!Array.isArray(body.items)||body.items.length<1||body.items.length>3||body.items.some(i=>!SKUS.includes(i?.product?.sku)||i.product.isExtendedRange))return res.status(400).json({error:'Exact Test products only'});
  const readStock=async codes=>new Map(codes.map(code=>{const r=rows.find(x=>x.barcode===code);if(!r)throw Error('Test source missing');return [code,validateShowroomStockObservation(code,{CODE:code,UNITS:r.units_of_issue,ONHAND:Number(r.available_stock),BOOKED:0})];}));
  const resolved=await resolveAuthoritativePrices(body.items,{index:db,classify:async()=>new Set(),readStock});
  const {data:receipt,error:captureError}=await db.rpc('showroom_policy_test_capture_v1',{p_operation:body.operationId,p_actor:user.id,p_items:resolved});if(captureError)throw captureError;
  return res.status(200).json({testOnly:true,receipt,items:resolved,emailSent:false});
 }catch(error){return res.status(error.status||503).json({error:error.message});}
}
