import {attachSchoolCollectionPolicy, parseSchoolCollectionPolicy} from './_school-collection-policy.js';
import {schoolCategoryForProduct} from '../src/lib/schoolCollection.js';
import {refreshCatalogueStock} from './_catalogue-stock.js';
import {showroomSourceCode} from '../lib/showroom-live-stock.mjs';

function sourceCode(product) {
  try { return showroomSourceCode(product); } catch { return null; }
}

export function parseSchoolCatalogueQuery(query = {}) {
  if (!Object.prototype.hasOwnProperty.call(query, 'collection')) return false;
  if (query.collection !== 'back-to-school' || Object.keys(query).some(key => key !== 'collection')) {
    throw Object.assign(new Error('Invalid school collection scope'), {code:'INVALID_SCHOOL_SCOPE'});
  }
  return true;
}

export function requireSchoolCataloguePolicy(rawPolicy = process.env.BACK_TO_SCHOOL_POLICY_JSON) {
  if (!parseSchoolCollectionPolicy(rawPolicy)) {
    throw Object.assign(new Error('School collection unavailable'), {code:'SCHOOL_COLLECTION_UNAVAILABLE'});
  }
}

// Scope cloned published metadata before source observation. This never writes
// or truncates the complete catalogue metadata cache used by ordinary browsing.
export async function refreshSchoolCatalogue(products, {
  rawPolicy = process.env.BACK_TO_SCHOOL_POLICY_JSON,
  prepare = async rows => rows,
  refreshStock = refreshCatalogueStock,
  finish = async rows => rows,
} = {}) {
  requireSchoolCataloguePolicy(rawPolicy);
  const scoped = attachSchoolCollectionPolicy(products, rawPolicy).filter(schoolCategoryForProduct);
  const prepared = await prepare(scoped);
  const scopedSkus = new Set(prepared.map(product => product.sku));
  const scopedSources = new Set(prepared.map(sourceCode).filter(Boolean));
  // Validation needs every published alias of each represented source pool:
  // differing pack units must still hold the whole pool. These peers add no
  // source codes, family/enrichment reads or response listings.
  const peers = products.filter(product => !scopedSkus.has(product.sku) && scopedSources.has(sourceCode(product)));
  const refreshed = await refreshStock([...prepared, ...peers]);
  const responseRows = refreshed.filter(product => scopedSkus.has(product.sku));
  return attachSchoolCollectionPolicy(await finish(responseRows), rawPolicy).filter(schoolCategoryForProduct);
}
