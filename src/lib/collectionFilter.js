import { schoolCategoryForProduct } from './schoolCollection.js';

export function applyCollection(products, collection, specialIds = null) {
  if (collection === 'back-to-school') {
    const ready = product => product?.isVariantGroup ? product.variants?.some(ready) : product?.schoolCollection?.ready === true;
    if (products.length && !products.some(ready)) throw new Error('School collection unavailable');
    return products.filter(schoolCategoryForProduct);
  }
  if (collection === 'hot') return [...products].sort((a, b) => b.yearlySales - a.yearlySales);
  if (collection === 'just-added') return products.filter((product) => product.isNew === true);
  if (collection === 'specials') return products.filter((product) => specialIds && specialIds.has(product.id));
  return products;
}
