import families from './reviewed-publication-colours.json' with { type: 'json' };

// Only named photos from a verified completed publication are colour choices.
// An arbitrary multi-angle gallery must never become invented variants.
function familyFor(sku) {
  return families.find(family => family.sku === String(sku || '').toUpperCase());
}

export function reviewedPublicationColourOptions(product) {
  if (!product || product.isVariantGroup || product.imageStatus === 'hidden') return [];
  const live=product.publicationColourGallery;
  if(live&&live.sku===String(product.sku||product.id||'').toUpperCase()
    &&Array.isArray(live.imageUrls)&&Array.isArray(live.options)&&live.options.length>1
    &&Array.isArray(product.images)&&product.images.length===live.imageUrls.length
    &&new Set(product.images).size===live.imageUrls.length&&product.images.includes(live.currentImage)
    &&product.images.includes(product.image)&&product.images.every(image=>live.imageUrls.includes(image))
    &&live.options.every(option=>typeof option.label==='string'&&option.label.length<=80&&live.imageUrls.includes(option.image)
      &&Array.isArray(option.images)&&option.images.every(image=>live.imageUrls.includes(image))))return live.options.map(option=>({...option,stockAvailable:false}));
  const family = familyFor(product.sku || product.id);
  if (!family || !Array.isArray(product.images)
    || product.images.length !== family.options.length
    || new Set(product.images).size !== family.options.length
    || !family.options.some(option => option.image === product.image)
    || product.images.some(image => !family.options.some(option => option.image === image))) return [];
  return family.options.map(option => ({ ...option, stockAvailable: false }));
}

export function reviewedPublicationOrderImage(sku, currentMain, preference) {
  const family = familyFor(sku);
  if (!family || currentMain !== family.canonicalMainImage) return null;
  // Keep old lines without preferences readable; new choices use only this
  // server-owned identity-bound photo map, never a client-supplied image URL.
  return family.options.find(option => option.label.toLowerCase() === String(preference||'').trim().toLowerCase())?.image || currentMain;
}
