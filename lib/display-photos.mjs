const managed=/^https:\/\/yiqsvwajozafvalwcero\.supabase\.co\/storage\/v1\/object\/public\/product-images\/[a-f0-9-]{36}-[a-zA-Z0-9_.-]+\.(jpg|jpeg|png|webp)$/;
const absolute=image=>{try{return new URL(image,'https://www.proto.co.za').href;}catch{return '';}};

// Resolve only at the point of display. Order and selection logic use the original.
export function displayPhoto(product,image,main=false){
  if(!image||product?.imageStatus==='hidden')return image;
  const rows=product?.displayPhotos;
  if(!Array.isArray(rows))return image;
  const find=key=>rows.find(row=>row.slot===key&&managed.test(row.replacement))?.replacement;
  return (main&&find('main'))||find(absolute(image))||image;
}

export async function attachDisplayPhotos(products,client,destination){
  if(!Array.isArray(products)||!products.length)return products;
  try{
    const db=typeof client==='function'?client():client;
    const query=db.rpc('catalogue_display_photos_v1',{action:'read',body:{destination}});
    const {data,error}=await (query.abortSignal?query.abortSignal(AbortSignal.timeout(2500)):query);
    if(error||!Array.isArray(data)||!data.length)return products;
    const byCode=new Map();
    for(const row of data){
      if(!row?.sku||!row.anchor||typeof row.slot!=='string'||!managed.test(row.replacement))continue;
      if(!byCode.has(row.sku))byCode.set(row.sku,[]);
      byCode.get(row.sku).push(row);
    }
    return products.map(p=>{
      if(p.imageStatus==='hidden')return p;
      const rows=byCode.get(p.sku)?.filter(r=>r.anchor===(p.images?.[0]||p.image));
      return rows?.length?{...p,displayPhotos:rows.map(({slot,replacement})=>({slot,replacement}))}:p;
    });
  }catch{return products;}
}
