// TEST-ONLY, authenticated with the usual Admin account; no Test password/key input.
const TEST='https://pyrwimlmmruxtuxhdsom.supabase.co';
const SKUS=['TEST-SHOWROOM-SINGLE-20261204','TEST-SHOWROOM-COLOURS-20261204'];
const owners=['george@proto.co.za','danieljoffeinfo@gmail.com','online@proto.co.za'];
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
Deno.serve(async req=>{
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(Deno.env.get('SUPABASE_URL')!==TEST)return json({error:'Test project required'},503);
 const authorization=req.headers.get('authorization')||'';
 if(!authorization.startsWith('Bearer '))return json({error:'Staff sign-in required'},401);
 try{
  const auth=await fetch('https://kyodrsqnmihwoplkhwwf.supabase.co/auth/v1/user',{headers:{authorization,apikey:req.headers.get('x-auth-apikey')||''},redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!auth.ok)return json({error:'Invalid Admin session'},401);
  const user=await auth.json();if(!owners.includes(user.email?.toLowerCase()))return json({error:'Test owner required'},403);
  const text=await req.text();if(text.length>30000)return json({error:'Request too large'},413);const body=JSON.parse(text);
  const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const database=async(path:string,payload?:unknown)=>{const r=await fetch(TEST+'/rest/v1/'+path,{method:payload===undefined?'GET':'POST',headers:{apikey:key,authorization:'Bearer '+key,'content-type':'application/json'},...(payload===undefined?{}:{body:JSON.stringify(payload)}),signal:AbortSignal.timeout(10000),redirect:'error'});const data=await r.json();return r.ok?{data,error:null}:{data:null,error:data};};
  if(body.kind==='rows'){
   if(Object.keys(body).sort().join(',')!=='field,kind,skus,table'||body.table!=='website_stock'||!['sku','barcode'].includes(body.field)||!Array.isArray(body.skus)||body.skus.length>2||body.skus.some((s:string)=>!SKUS.includes(s)))return json({error:'Exact Test rows only'},400);
   return json(await database('website_stock?select=*&'+body.field+'=in.('+body.skus.join(',')+')'));
  }
  if(body.kind!=='rpc'||Object.keys(body).sort().join(',')!=='args,kind,name')return json({error:'Invalid Test operation'},400);
  const {name,args}=body;
  if(name==='website_showroom_listing_policy_v1'){
   const {p_action,p_body}=args;
   if(!['read','save','listHidden'].includes(p_action)||p_action==='save'&&(!SKUS.includes(p_body.sku)||p_body.actor!==user.id)||p_action==='read'&&(!Array.isArray(p_body.skus)||p_body.skus.some((s:string)=>!SKUS.includes(s))))return json({error:'Test policy held'},400);
   return json(await database('rpc/'+name,args));
  }
  if(name==='showroom_policy_test_capture_v1'){
   if(args.p_actor!==user.id)return json({error:'Actor mismatch'},403);
   return json(await database('rpc/'+name,args));
  }
  if(name==='showroom_policy_test_invariants_v1')return json(await database('rpc/'+name,{}));
  if(name==='get_website_product_availability')return json({data:[],error:null});
  if(!['website_colour_controls_v1','loader_archive_publication_galleries_v2'].includes(name))return json({error:'RPC blocked'},400);
  const b=args.p_body;if(b.destination!=='website'||!Array.isArray(b.skus)||b.skus.some((s:string)=>!SKUS.includes(s)))return json({error:'Exact Test gallery only'},400);
  const fixture=await database('rpc/showroom_policy_test_fixture_v1',{});if(fixture.error)return json(fixture);
  const data=fixture.data.filter((f:any)=>b.skus.includes(f.sku));
  if(name==='website_colour_controls_v1')return json({data:data.map((f:any)=>({sku:f.sku,currentImage:f.images[0],controls:f.images.map((image:string,i:number)=>({image,description:'Test '+f.labels[i],unavailable:f.unavailable[i],revision:1}))})),error:null});
  return json({data:data.filter((f:any)=>f.images.length>1).map((f:any)=>({sku:f.sku,currentImage:f.images[0],imageUrls:f.images,imageLabels:f.labels})),error:null});
 }catch{return json({error:'Test operation could not be confirmed'},503);}
});
