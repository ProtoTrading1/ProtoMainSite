const absolute=value=>{try{return new URL(value,'https://www.proto.co.za').href;}catch{return '';}};
export function colourControlFor(product,image){return product?.colourControls?.find(control=>absolute(control.image)===absolute(image));}
export function controlledColourOptions(product,options){return options.map(option=>{const control=colourControlFor(product,option.image);return control?{...option,description:control.description,unavailable:control.unavailable}:option;});}
export function selectedColourDetails(product,label){
 const control=colourControlFor(product,product?.localImage||product?.image);
 return {...product,colourDescription:control?.description||`${product.name||''} — ${label}`,colourUnavailable:control?.unavailable===true,selectedColourLabel:label};
}
export async function attachCatalogueColourControls(products,client,destination,{allowSelected=false,includeSingle=false,strict=false,timeoutMs=2000}={}){
 if(!Array.isArray(products)||!products.length)return products;
 const candidates=products.filter(p=>p.imageStatus!=='hidden'&&typeof p.sku==='string'&&(includeSingle||p.images?.length>1||p.sku==='KBRA2013'));
 if(!candidates.length)return products;
 const skus=[...new Set(candidates.map(p=>p.sku))],found=new Map(),deadline=Date.now()+timeoutMs;
 try{
  const reader=typeof client==='function'?client():client;
  for(let start=0;start<skus.length;start+=200){
   const cohort=skus.slice(start,start+200),remaining=deadline-Date.now();if(remaining<=0)throw Error('Colour settings timeout');
   const controller=new AbortController();let timer,result;
   try{const query=reader.rpc('website_colour_controls_v1',{p_action:'read',p_body:{destination,skus:cohort}});
    result=await Promise.race([typeof query?.abortSignal==='function'?query.abortSignal(controller.signal):query,new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Colour settings timeout'));},remaining);})]);
   }finally{clearTimeout(timer);controller.abort();}
   const {data,error}=result;
   if(error||!Array.isArray(data)||data.length>cohort.length)throw Error('Colour settings unavailable');
   for(const row of data){
    if(row?.currentImage==null&&Array.isArray(row?.controls)&&!row.controls.length)continue;
    if(!cohort.includes(row?.sku)||found.has(row.sku)||typeof row.currentImage!=='string'||!Array.isArray(row.controls)||row.controls.length>200
     ||row.controls.some(control=>typeof control.image!=='string'||typeof control.description!=='string'||control.description.length>500||typeof control.unavailable!=='boolean'||!Number.isInteger(control.revision)||control.revision<1))throw Error('Colour settings invalid');
    found.set(row.sku,row);
   }
  }
 }catch(cause){if(strict){const e=Error('Colour availability could not be verified. Your basket is safe; please retry.',{cause});e.status=503;throw e;}return products;}
 return products.map(product=>{const row=found.get(product.sku);return row&&(allowSelected||row.currentImage===(product.images?.[0]||product.image))?{...product,colourControls:row.controls,colourControlMain:row.currentImage}:product;});
}
