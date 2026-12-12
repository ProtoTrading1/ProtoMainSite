import families from './reviewed-publication-colours.json' with { type: 'json' };
import { colourControlFor } from './catalogue-colour-controls.mjs';

// Only named photos from a verified completed publication are colour choices.
// An arbitrary multi-angle gallery must never become invented variants.
function familyFor(sku) {
  return families.find(family => family.sku === String(sku || '').toUpperCase());
}
const safeManagedImage=value=>{
  if(typeof value!=='string'||value.length>4096)return false;
  try{return new URL(value).protocol==='https:';}catch{return false;}
};
const SHARED_GALLERY_EXCLUDED_SKUS=new Set(['KBRA2013','8-34','8640000274']);

export function reviewedPublicationColourOptions(product) {
  if (!product || product.isVariantGroup || product.imageStatus === 'hidden') return [];
  const live=product.publicationColourGallery;
  if(live&&live.sku===String(product.sku||product.id||'').toUpperCase()
    &&Array.isArray(live.imageUrls)&&Array.isArray(live.options)&&live.options.length>1
    &&live.options.every(option=>typeof option.label==='string'&&option.label.length<=80&&live.imageUrls.includes(option.image)
      &&Array.isArray(option.images)&&option.images.every(image=>live.imageUrls.includes(image)))){
    if(live.options.every(option=>typeof option.id==='string'&&option.id&&(!option.aliases||Array.isArray(option.aliases))))
      return live.options.map(option=>({...option,stockAvailable:false}));
    // Older deployed publication manifests use label/image/images without
    // option IDs; continue validating their exact immutable image set.
    if(Array.isArray(product.images)&&product.images.length===live.imageUrls.length
      &&new Set(product.images).size===live.imageUrls.length&&product.images.includes(live.currentImage)
      &&product.images.includes(product.image)&&product.images.every(image=>live.imageUrls.includes(image)))
      return live.options.map(option=>({...option,stockAvailable:false}));
  }
  const family = familyFor(product.sku || product.id);
  if (!family || !Array.isArray(product.images)
    || product.images.length !== family.options.length
    || new Set(product.images).size !== family.options.length
    || !family.options.some(option => option.image === product.image)
    || product.images.some(image => !family.options.some(option => option.image === image))) return [];
  return family.options.map(option => ({ ...option, stockAvailable: false }));
}

export function reviewedPublicationOptionForPreference(product, preference, preferenceId='') {
  const options=reviewedPublicationColourOptions(product);
  const id=String(preferenceId||'').trim();
  if(id)return options.find(option=>option.id===id)||null;
  const wanted=String(preference||'').trim().toLocaleLowerCase();
  return options.find(option=>[option.label,...(option.aliases||[])].some(label=>String(label).trim().toLocaleLowerCase()===wanted))||null;
}

export function hasLegacyReviewedPublicationPreference(sku, preference) {
  const wanted=String(preference||'').trim().toLocaleLowerCase();
  return Boolean(wanted&&familyFor(sku)?.options.some(option=>option.label.toLocaleLowerCase()===wanted));
}

export function resolveSharedGalleryMain(product) {
  const options=reviewedPublicationColourOptions(product);
  const gallery=product?.publicationColourGallery;
  if(!gallery||typeof gallery.anchor!=='string'||!Number.isInteger(gallery.revision))return product;
  const selected=options.find(option=>option.id===gallery.mainOptionId&&!colourControlFor(product,option.image)?.unavailable);
  const image=selected?.image||gallery.anchor;
  const optionImages=gallery.options.map(option=>option.image);
  const images=[...new Set([image,...optionImages.filter(optionImage=>optionImage!==image),...(product.images||[])])];
  return {...product,image,localImage:image,remoteImage:image,images,sharedGalleryMainPromoted:Boolean(selected)};
}

export function reviewedPublicationOrderImage(sku, currentMain, preference) {
  const family = familyFor(sku);
  if (!family || currentMain !== family.canonicalMainImage) return null;
  // Keep old lines without preferences readable; new choices use only this
  // server-owned identity-bound photo map, never a client-supplied image URL.
  return family.options.find(option => option.label.toLowerCase() === String(preference||'').trim().toLowerCase())?.image || currentMain;
}

export function reviewedPublicationImages(sku,currentMain) {
  const family=familyFor(sku);
  return family&&family.canonicalMainImage===currentMain?family.options.map(option=>option.image):null;
}

// Read the Admin-managed shared-SKU gallery without changing Website Stock.
// This data is additive presentation metadata; the anchor is the immutable
// published main image and null mainOptionId restores it.
export async function attachCatalogueSharedGalleries(products, client, destination, { strict=false, timeoutMs=2000 }={}) {
  if (!Array.isArray(products) || !products.length) return products;
  const candidates=products.filter(p=>p?.imageStatus!=='hidden'&&!p?.isVariantGroup&&!p?.groupId
    &&!SHARED_GALLERY_EXCLUDED_SKUS.has(String(p?.sku||'').toUpperCase())&&typeof p?.sku==='string'
    &&(Array.isArray(p.images)&&p.images.length>1||familyFor(p.sku)||typeof p.sharedGalleryAnchor==='string'));
  if (!candidates.length) return products;
  const skus=[...new Set(candidates.map(p=>p.sku))],found=new Map(),deadline=Date.now()+timeoutMs;
  try {
    const reader=typeof client==='function'?client():client;
    for(let start=0;start<skus.length;start+=200){
      const cohort=skus.slice(start,start+200),remaining=deadline-Date.now();
      if(remaining<=0)throw Error('Shared gallery timeout');
      const controller=new AbortController();let timer,result;
      try {
        const query=reader.rpc('catalogue_shared_gallery_v1',{action:'read',body:{destination,skus:cohort}});
        result=await Promise.race([typeof query?.abortSignal==='function'?query.abortSignal(controller.signal):query,
          new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Shared gallery timeout'));},remaining);})]);
      } finally { clearTimeout(timer);controller.abort(); }
      const {data,error}=result;
      if(error||!Array.isArray(data)||data.length>cohort.length)throw Error('Shared gallery unavailable');
      for(const row of data){
        if(!cohort.includes(row?.sku)||found.has(row.sku)||!safeManagedImage(row.anchor)
          ||!Number.isInteger(row.revision)||row.revision<1||!Array.isArray(row.options)||row.options.length<2||row.options.length>200
          ||!(row.mainOptionId===null||typeof row.mainOptionId==='string'))throw Error('Shared gallery invalid');
        const ids=new Set(),images=new Set();
        for(const option of row.options){
          if(typeof option?.id!=='string'||!option.id||ids.has(option.id)||typeof option.label!=='string'||!option.label.trim()||option.label.length>80
            ||!safeManagedImage(option.image)||images.has(option.image)
            ||(option.aliases!==undefined&&(!Array.isArray(option.aliases)||option.aliases.length>200||option.aliases.some(alias=>typeof alias!=='string'||alias.length>80))))
            throw Error('Shared gallery option invalid');
          ids.add(option.id);images.add(option.image);
        }
        if(row.mainOptionId!==null&&!ids.has(row.mainOptionId))throw Error('Shared gallery main option invalid');
        found.set(row.sku,row);
      }
    }
  } catch(cause) {
    if(strict)throw Error('Colour options could not be verified. Please retry.',{cause});
    return products;
  }
  return products.map(product=>{
    const row=found.get(product.sku);
    if(!row)return product;
    const expectedAnchor=product.sharedGalleryAnchor||product.images?.[0]||product.image;
    if(typeof expectedAnchor!=='string'||row.anchor!==expectedAnchor){
      if(strict)throw Error('Shared gallery anchor changed');
      return product;
    }
    const optionImages=row.options.map(option=>option.image);
    const main=row.options.find(option=>option.id===row.mainOptionId);
    const anchor=String(row.anchor);
    return {...product,publicationColourGallery:{sku:row.sku,revision:row.revision,anchor,mainOptionId:row.mainOptionId,
      currentImage:main?.image||anchor,imageUrls:[...new Set([anchor,...optionImages])],
      options:row.options.map(option=>({...option,images:[option.image],stockAvailable:false}))}};
  });
}
