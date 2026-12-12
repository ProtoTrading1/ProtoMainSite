import { sarongiInstoreGallery } from './sarongi-instore-gallery.mjs';
import { reviewedPublicationColourOptions, reviewedPublicationOrderImage, reviewedPublicationOptionForPreference, resolveSharedGalleryMain } from './reviewed-publication-colours.mjs';
import {controlledColourOptions,selectedColourDetails} from './catalogue-colour-controls.mjs';
import labels from './reviewed-colour-labels.json' with { type: 'json' };
import supplierStock from './supplier-stock-list-20261124.json' with { type: 'json' };
import { reviewedPlateOptions, reviewedPlateOrderImage } from './reviewed-plate-gallery.mjs';
import {ballsCustomerOptions,withBallsColour} from './834-customer-gallery.mjs';
import {cat07CustomerOptions} from './cat07-customer-gallery.mjs';
import { isSarongiSupplier } from './sarongi-supplier-availability.mjs';
import {excelStockConfirmed,excelNamedColourConfirmed,verifiedPositivePositillStock} from './supplier-stock-confirmation.mjs';

// Website availability confirmed for the reviewed Sarongi catalogue on
// 3 December 2026. This never supplies or rewrites a Positill quantity.
export function sarongiStockAvailable(product) {
  if (!product || product.imageStatus === 'hidden' || product.isVariantGroup) return false;
  return excelStockConfirmed(product) || isSarongiSupplier(product) && verifiedPositivePositillStock(product);
}

const reviewedLabels = new Map(labels.map(p => [`${p.sku}:${p.sha256}`, p.label]));
const listedPhotos = new Set(supplierStock.photos.filter(p=>excelStockConfirmed(p.supplierCode)).map(p => `${p.sku}:${p.sha256}`));
export const SUPPLIER_STOCK_DATE = supplierStock.asOf;
export function supplierNamedOptionAvailable(sku, label) {
  return excelNamedColourConfirmed(sku,label);
}

export function supplierStockAvailable(product) {
  if (!product || product.imageStatus === 'hidden' || product.isVariantGroup) return false;
  return sarongiStockAvailable(product);
}

// Only reviewed colour/design photos are options. Multiple angles alone never
// create variants, and a changed/removed gallery cannot resurrect old photos.
function baseReviewedColourOptions(product) {
  if (!product || product.isVariantGroup || product.imageStatus === 'hidden') return [];
  const published = reviewedPublicationColourOptions(product);
  if (published.length) return published;
  const sku = String(product.sku || product.id || '').toUpperCase();
  if(sku==='8-34')return ballsCustomerOptions(product);
  if(sku==='8640000274')return cat07CustomerOptions(product);
  const plate = reviewedPlateOptions(product);
  if (plate.length) return plate;
  const photos = sarongiInstoreGallery(sku, product.image);
  if (photos.length < 2 || !Array.isArray(product.images) || product.images.length !== photos.length
    || new Set(product.images).size !== photos.length
    || product.images.some(image => !photos.some(p => p.image === image))) return [];
  return photos.map(photo => {
    const hash = new URL(photo.image).pathname.split('/').pop().split('.')[0];
    return { ...photo, label: reviewedLabels.get(`${sku}:${hash}`) || photo.label,
      stockAvailable: listedPhotos.has(`${sku}:${hash}`) || verifiedPositivePositillStock(product) };
  });
}

export function reviewedColourOptions(product){return controlledColourOptions(product,baseReviewedColourOptions(product));}

export function withReviewedColourPhoto(product, preference, preferenceId='') {
  const managedGallery=typeof product?.publicationColourGallery?.anchor==='string'&&Number.isInteger(product.publicationColourGallery.revision);
  if(managedGallery){
    const options=reviewedColourOptions(product);
    const selected=reviewedPublicationOptionForPreference(product,preference,preferenceId);
    if(!selected)return resolveSharedGalleryMain(product);
    return selectedColourDetails({...product,image:selected.image,localImage:selected.image,remoteImage:selected.image,
      images:[...new Set([selected.image,...options.map(option=>option.image),...(product.images||[])])],sharedGalleryMainPromoted:false},selected.label);
  }
  if(product?.sku==='8-34')return preference?selectedColourDetails(withBallsColour(product,preference),preference):withBallsColour(product,preference);
  const options = reviewedColourOptions(product);
  const selected = product?.publicationColourGallery
    ? reviewedPublicationOptionForPreference(product,preference,preferenceId)
    : options.find(p => [p.label,...(p.aliases||[])].some(label=>label.toLowerCase() === String(preference||'').trim().toLowerCase()));
  if (!selected) return product?.publicationColourGallery ? resolveSharedGalleryMain(product) : product;
  const isCat07=product.sku==='8640000274'&&!managedGallery;
  const main=isCat07?product.cat07Family.views.find(view=>view.id===product.cat07Family.mainViewId).image.url:null;
  const images=isCat07?[main,...product.cat07Family.views.map(view=>view.image.url).filter(image=>image!==main)]:product.images;
  const galleryImages=managedGallery
    ?[...new Set([...product.publicationColourGallery.options.map(option=>option.image),...(images||[])])]:images;
  return selectedColourDetails({ ...product, image: selected.image, localImage: selected.image, remoteImage: selected.image,
    ...(isCat07?{cat07SelectedViewId:selected.id,cat07CanonicalMain:main}:{}),
    images: managedGallery?galleryImages:[selected.image, ...images.filter(image => image !== selected.image)],
    ...(managedGallery?{sharedGalleryMainPromoted:false}:{}) },selected.label);
}

// Order rows are rebuilt from authoritative website data; never trust an image
// supplied by a browser. The SKU and approved main identify the reviewed set.
export function reviewedColourOrderImage(sku, currentMain, preference) {
  const published = reviewedPublicationOrderImage(sku, currentMain, preference);
  if (published) return published;
  const plate = reviewedPlateOrderImage(sku, currentMain, preference);
  if (plate) return plate;
  const photos = sarongiInstoreGallery(sku, currentMain);
  const product = { sku, image: currentMain, images: photos.map(p => p.image) };
  return withReviewedColourPhoto(product, preference).image;
}
