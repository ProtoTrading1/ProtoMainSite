import { sarongiInstoreGallery } from './sarongi-instore-gallery.mjs';
import labels from './reviewed-colour-labels.json' with { type: 'json' };
import supplierStock from './supplier-stock-list-20261124.json' with { type: 'json' };
import { reviewedPlateOptions, reviewedPlateOrderImage } from './reviewed-plate-gallery.mjs';
import {ballsCustomerOptions,withBallsColour} from './834-customer-gallery.mjs';
import {cat07CustomerOptions} from './cat07-customer-gallery.mjs';
import { isSarongiSupplier } from './sarongi-supplier-availability.mjs';
import { TURTLE_BRACELET_COLOURS } from './kbra2013-colours.mjs';

// Website availability confirmed for the reviewed Sarongi catalogue on
// 3 December 2026. This never supplies or rewrites a Positill quantity.
export function sarongiStockAvailable(product) {
  if (!product || product.imageStatus === 'hidden' || product.isVariantGroup) return false;
  return isSarongiSupplier(product);
}

const reviewedLabels = new Map(labels.map(p => [`${p.sku}:${p.sha256}`, p.label]));
const listedPhotos = new Set(supplierStock.photos.map(p => `${p.sku}:${p.sha256}`));
const listedProducts = new Set(supplierStock.productSkus);
export const SUPPLIER_STOCK_DATE = supplierStock.asOf;
export function supplierNamedOptionAvailable(sku, label) {
  if (sku === 'KBRA2013') return TURTLE_BRACELET_COLOURS.some(option => option.label === label);
  return supplierStock.namedOptions?.[sku]?.includes(label) === true;
}

export function supplierStockAvailable(product) {
  if (!product || product.imageStatus === 'hidden' || product.isVariantGroup) return false;
  if (sarongiStockAvailable(product)) return true;
  const sku = String(product.sku || product.id || '').toUpperCase();
  if (listedProducts.has(sku)) return true;
  const photos = sarongiInstoreGallery(sku, product.image);
  if (photos.length !== 1) return false;
  const hash = new URL(photos[0].image).pathname.split('/').pop().split('.')[0];
  return listedPhotos.has(`${sku}:${hash}`);
}

// Only reviewed colour/design photos are options. Multiple angles alone never
// create variants, and a changed/removed gallery cannot resurrect old photos.
export function reviewedColourOptions(product) {
  if (!product || product.isVariantGroup || product.imageStatus === 'hidden') return [];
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
      stockAvailable: sarongiStockAvailable(product) || listedPhotos.has(`${sku}:${hash}`) };
  });
}

export function withReviewedColourPhoto(product, preference) {
  if(product?.sku==='8-34')return withBallsColour(product,preference);
  const options = reviewedColourOptions(product);
  const selected = options.find(p => p.label === preference);
  if (!selected) return product;
  const isCat07=product.sku==='8640000274';
  const main=isCat07?product.cat07Family.views.find(view=>view.id===product.cat07Family.mainViewId).image.url:null;
  const images=isCat07?[main,...product.cat07Family.views.map(view=>view.image.url).filter(image=>image!==main)]:product.images;
  return { ...product, image: selected.image, localImage: selected.image, remoteImage: selected.image,
    ...(isCat07?{cat07SelectedViewId:selected.id,cat07CanonicalMain:main}:{}),
    images: [selected.image, ...images.filter(image => image !== selected.image)] };
}

// Order rows are rebuilt from authoritative website data; never trust an image
// supplied by a browser. The SKU and approved main identify the reviewed set.
export function reviewedColourOrderImage(sku, currentMain, preference) {
  const plate = reviewedPlateOrderImage(sku, currentMain, preference);
  if (plate) return plate;
  const photos = sarongiInstoreGallery(sku, currentMain);
  const product = { sku, image: currentMain, images: photos.map(p => p.image) };
  return withReviewedColourPhoto(product, preference).image;
}
