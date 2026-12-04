// NEVER MERGE: protected, exact Preview + Test database only. No email or real order capture.
import {createClient} from '@supabase/supabase-js';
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
 try{
  // The normal Authorization header can be consumed by deployment protection.
  // Verify the forwarded session against the exact Admin Auth project instead.
  const session=String(req.headers['x-proto-admin-session']||'');
  const publicKey=String(req.headers['x-proto-auth-public-key']||'');
  if(!session.startsWith('Bearer ')||!publicKey)return res.status(401).json({error:'Verified Test Admin connection required'});
  const {data:{user},error:authError}=await createClient('https://kyodrsqnmihwoplkhwwf.supabase.co',publicKey,{auth:{persistSession:false,autoRefreshToken:false}}).auth.getUser(session.slice(7));
  if(authError||!user)return res.status(401).json({error:'Test Admin session could not be verified'});
  if(!['george@proto.co.za','danieljoffeinfo@gmail.com','online@proto.co.za'].includes(user.email?.toLowerCase()))return res.status(403).json({error:'Test owner required'});
  const db=showroomTestGateway(session,publicKey);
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
