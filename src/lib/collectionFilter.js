import { schoolCategoryForProduct } from './schoolCollection.js';
import { CATALOGUE_STOCK_MAX_AGE } from './catalogueStockFreshness.js';
import { isFloralLiveCode } from '../../lib/floral-live-stock.mjs';

// Just Added is a discovery collection, not permission to remove products
// from the catalogue. Do not conflate unknown/expired stock with zero.
// The authenticated catalogue already carries the bounded live observations.
export function justAddedStockObserved(product, now = Date.now()) {
  if (product?.isVariantGroup) return product.variants?.some(row => justAddedStockObserved(row, now)) || false;
  const qty = product?.stockOnHand ?? product?.stockQty;
  const source = product?.stockSource;
  const stamp = typeof product?.stockCheckedAt === 'string' ? Date.parse(product.stockCheckedAt) : NaN;
  const floral = source === 'live_positill' && isFloralLiveCode(product?.barcode || product?.code || product?.sku);
  return (source === 'positill_live' || floral)
    && product?.stockUnitConfigured !== false
    && Number.isSafeInteger(qty) && qty >= 0
    && Number.isFinite(stamp) && now - stamp >= 0 && now - stamp <= CATALOGUE_STOCK_MAX_AGE;
}
function positiveArrivalStock(product, now) {
  if (product?.isVariantGroup) return product.variants?.some(row => positiveArrivalStock(row, now)) || false;
  return justAddedStockObserved(product, now) && (product.stockOnHand ?? product.stockQty) > 0;
}

export function applyCollection(products, collection, specialIds = null) {
  if (collection === 'back-to-school') {
    const ready = product => product?.isVariantGroup ? product.variants?.some(ready) : product?.schoolCollection?.ready === true;
    if (products.length && !products.some(ready)) throw new Error('School collection unavailable');
    return products.filter(schoolCategoryForProduct);
  }
  if (collection === 'hot') return [...products].sort((a, b) => b.yearlySales - a.yearlySales);
  if (collection === 'just-added') {
    const now = Date.now();
    return products.filter(product => product.isNew === true && positiveArrivalStock(product, now));
  }
  if (collection === 'specials') return products.filter((product) => specialIds && specialIds.has(product.id));
  return products;
}
