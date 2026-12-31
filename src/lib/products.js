import {createSchoolCatalogueCache} from './schoolCatalogueCache.js';
import {scrubCachedShowroomStock} from './catalogueStockFreshness.js';
import { fuzzyFilter } from './fuzzySearch';
import { filterSchoolCollection, schoolCategoryForProduct } from './schoolCollection.js';
import { applyCollection, justAddedStockObserved } from './collectionFilter.js';
import { sortNewArrivals } from './newArrivalOrder.js';
import { isIdentifierQuery, numericSkuMatchRank, numericSkuPrefix, literalSkuCandidate, matchesLiteralSku } from './identifierNormalize';
import {
  getActiveTaxonomy,
  productCountKey,
  resolveNavPathForProducts,
} from './taxonomy';
import {
  inferMotarroPathFromRow,
  isMotarroBrowsePath,
  isMotarroProduct,
  motarroPathMatchesFilter,
} from './mottaroCategory';
import { expandBarcodeSiblings, groupProductsByBarcode, spotlightChristmasPenCode } from './productGroups';
import { getFeaturedProducts, invalidateFeaturedCache } from './featuredProducts';
import { applySkuOrder, lookupSortOrder } from './taxonomy';
import { preloadProductImages, shouldPrefetchData } from './imageUrl';
import { displayPhoto } from '../../lib/display-photos.mjs';
import { colourControlFor } from '../../lib/catalogue-colour-controls.mjs';
import { authenticatedGetJson } from './authHeaders';

export const DEFAULT_SORT = 'featured';
const FEATURED_PRODUCTS_BATCH_SIZE = 80;

export const CATALOG_SORT_OPTIONS = [
  'featured',
  'best-selling',
  'newest',
  'price-low',
  'price-high',
  'name-asc',
  'name-desc',
];

// Promise singleton — prevents parallel fetches when multiple components mount at once
let _loadPromise = null;
let _cache = null;
let _sortOrdersPromise = null;
let _sortOrdersCache = null;
let _sortOrdersCachedAt = 0;
const SORT_ORDERS_TTL = 15_000;
const _identifierRequests = new Map();
const _browseRequests = new Map();
let _categoryCountsMemo = new WeakMap();
let _persistentCachePromise = null;
let _refreshPromise = null;
let _lastLiveRefreshAt = 0;
let _catalogueFetchPending = null;
let _catalogueGeneration = 0;

// ─── localStorage cache — instant repeat loads; refreshed in background ───────
// Bump both persistent-cache versions whenever a release changes the catalogue
// contract. This prevents an older price/unit payload becoming the first paint
// after a customer reloads onto the new application bundle.
const LS_KEY = 'proto_catalog_v15';
const LEGACY_LS_KEYS = ['proto_catalog_v10', 'proto_catalog_v11', 'proto_catalog_v12', 'proto_catalog_v13', 'proto_catalog_v14'];
const IDB_NAME = 'proto-catalogue';
const IDB_STORE = 'catalogue';
const IDB_VERSION = 6;
const IDB_KEY = 'approved-customer-v6';
// Bounds how stale the FIRST paint can be on a repeat visit; the background
// revalidate corrects it within moments. 24h so the common case — a customer
// logging back in the next morning — still paints the catalogue instantly
// instead of staring at a spinner while 6MB re-downloads. Logout clears the
// cache (Root.handleLogout -> invalidateProductCache).
const LS_TTL = 24 * 60 * 60 * 1000;
const CATALOG_REFRESH_MIN_MS = 30_000;

const _refreshListeners = new Set();

function emitCatalogRefresh() {
  for (const fn of _refreshListeners) {
    try { fn(); } catch { /* ignore */ }
  }
}

export function subscribeCatalogRefresh(fn) {
  _refreshListeners.add(fn);
  return () => _refreshListeners.delete(fn);
}

// Featured has its own loading path. Use the authorised catalogue already
// in memory to prepare only the first two rows of the next collection.
function preloadArrivalImages(products) {
  if (!products?.length || !shouldPrefetchData()) return;
  const arrivals = sortNewArrivals(applyCollection(products, 'just-added'));
  const cards = groupProductsByBarcode(arrivals).slice(0, 6);
  const urls = cards.map(product => {
    const image = product.localImage || product.image;
    if (!image || product.imageStatus === 'hidden' || colourControlFor(product, image)?.unavailable) return '';
    return displayPhoto(product, image, !product.sharedGalleryMainPromoted);
  });
  preloadProductImages(urls, { limit: 6, priority: 'low' });
}

/** Start catalogue fetch early (e.g. on login) so data is ready before App mounts. */
export function prefetchCatalog() {
  void getAllCached().then(preloadArrivalImages).catch(() => {});
  // Category pages need the merchandising order as well as the product rows.
  // Start that independent request during portal boot instead of making the
  // customer's first department click wait for it.
  void getSortOrders();
  // The home grid is Featured — resolve it now so the first screen after
  // login paints without a loading pass.
  void fetchFeaturedCatalogProducts().catch(() => {});
  // Instore Products loads on the same boot, so opening it is not the moment
  // it gets downloaded. Its stored copy is read immediately — that costs
  // nothing and is what makes opening the section instant — while the download
  // waits for the main catalogue payload, because the storefront's own products
  // must never queue behind the extended range.
  void import('./extendedRange').then((module) => module.hydrateInstoreCatalogue()).catch(() => {});
  void getAllCached()
    .catch(() => null)
    .then(() => import('./extendedRange'))
    .then((module) => module.prefetchInstoreCatalogue())
    .catch(() => {});
}

function saveToLocalCache(data) {
  try { localStorage.setItem(LS_KEY, JSON.stringify({ data, ts: Date.now() })); } catch { /* cache is optional */ }
}
function clearLegacyLocalCaches() {
  try {
    for (const key of LEGACY_LS_KEYS) localStorage.removeItem(key);
  } catch { /* cache is optional */ }
}
function loadFromLocalCache() {
  try {
    clearLegacyLocalCaches();
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const { data, ts } = JSON.parse(raw);
    return (Date.now() - ts < LS_TTL) ? scrubCachedShowroomStock(data) : null;
  } catch { return null; }
}

function openCatalogueDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      } else {
        // A schema/version release must not resurrect the previous catalogue
        // snapshot from IndexedDB after the localStorage cache was invalidated.
        request.transaction.objectStore(IDB_STORE).clear();
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

async function saveToIndexedCache(data) {
  const db = await openCatalogueDb();
  if (!db) return;
  await new Promise((resolve) => {
    const transaction = db.transaction(IDB_STORE, 'readwrite');
    transaction.objectStore(IDB_STORE).put({ data, ts: Date.now() }, IDB_KEY);
    transaction.oncomplete = resolve;
    transaction.onerror = resolve;
    transaction.onabort = resolve;
  });
  db.close();
}

async function loadFromIndexedCache() {
  const db = await openCatalogueDb();
  if (!db) return null;
  const entry = await new Promise((resolve) => {
    const request = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(IDB_KEY);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => resolve(null);
  });
  db.close();
  if (!entry || Date.now() - Number(entry.ts || 0) >= LS_TTL) return null;
  return Array.isArray(entry.data) ? scrubCachedShowroomStock(entry.data) : null;
}

async function loadFromPersistentCache() {
  const local = loadFromLocalCache();
  if (local?.length) return local;
  return loadFromIndexedCache();
}

async function clearIndexedCache() {
  const db = await openCatalogueDb();
  if (!db) return;
  await new Promise((resolve) => {
    const transaction = db.transaction(IDB_STORE, 'readwrite');
    transaction.objectStore(IDB_STORE).delete(IDB_KEY);
    transaction.oncomplete = resolve;
    transaction.onerror = resolve;
    transaction.onabort = resolve;
  });
  db.close();
}

async function fetchJsonWithTimeout(url, timeoutMs = 4500, { cache, authenticated = false } = {}) {
  if (authenticated) {
    const { response, data } = await authenticatedGetJson(url, { cache, timeoutMs });
    if (!response.ok) throw new Error(`${url} ${response.status}`);
    return data;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      credentials: 'same-origin',
      ...(cache ? { cache } : {}),
    });
    if (!response.ok) throw new Error(`${url} ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// Customer catalogue: authenticated live API only. A stale local cache may
// speed up an approved customer's repeat visit, but no public static catalogue
// is shipped because it would expose trade pricing outside the login gate.
function startCatalogFetch() {
  if (_catalogueFetchPending) return _catalogueFetchPending;
  const generation = _catalogueGeneration;
  let networkFresh = false;
  // 'no-cache' (not 'no-store'): always revalidate with the server, but send
  // If-None-Match so an unchanged catalogue answers 304 with no body and no
  // server-side rebuild. Prices/stock stay authoritative; the 6 MB payload is
  // only transferred when the catalogue has actually changed.
  // Full-catalogue cold scans and their JSON body can exceed 12 seconds.
  // Keep a bounded 45-second budget; exact-code/department reads stay short.
  const request = fetchJsonWithTimeout('/api/products', 45000, { cache: 'no-cache', authenticated: true })
    .then((products) => {
      if (generation !== _catalogueGeneration) throw new Error('Catalogue request cancelled');
      _lastLiveRefreshAt = Date.now();
      const current = scrubCachedShowroomStock(products);
      networkFresh = true;
      return current;
    })
    .catch(() => {
      if (generation !== _catalogueGeneration) throw new Error('Catalogue request cancelled');
      const local = loadFromLocalCache();
      if (local) {
        // The user's explicit retry already attempted the network. Keep a
        // stale fallback settled as unavailable when its render is retried.
        return local;
      }
      throw new Error('Catalogue unavailable');
    })
    .then((products) => {
      if (generation !== _catalogueGeneration) throw new Error('Catalogue request cancelled');
      const hadPrior = !!_cache;
      _cache = scrubCachedShowroomStock(products);
      saveToLocalCache(products);
      void saveToIndexedCache(products);
      // Cached metadata is a fallback, not a completed live refresh. Emitting
      // here on failure would make school subscribers retry in a render loop.
      if (hadPrior && networkFresh) {
        _browseRequests.clear();
        _featuredResolved = null;
        emitCatalogRefresh();
      }
      return _cache;
    })
    .catch((err) => {
      if (generation === _catalogueGeneration) _loadPromise = null;
      throw err;
    }).finally(() => {
      if (_catalogueFetchPending === request) _catalogueFetchPending = null;
    });
  _catalogueFetchPending = request;
  return request;
}

const schoolCatalogue = createSchoolCatalogueCache({
  fetchRows: () => fetchJsonWithTimeout('/api/products?collection=back-to-school', 45000, { cache: 'no-store', authenticated: true }),
  scrub: scrubCachedShowroomStock,
  isEligible: schoolCategoryForProduct,
});
const getSchoolCollectionProducts = () => schoolCatalogue.read();
export const refreshSchoolCollection = () => schoolCatalogue.read({ force: true });

function getAllCached() {
  if (_cache) {
    _cache = scrubCachedShowroomStock(_cache);
    if (!_loadPromise) {
      _loadPromise = startCatalogFetch();
      // A cached read remains usable if its optional background refresh fails.
      void _loadPromise.catch(() => {});
    }
    return Promise.resolve(_cache);
  }

  if (!_persistentCachePromise) {
    const generation = _catalogueGeneration;
    _persistentCachePromise = loadFromPersistentCache().then((stale) => {
      if (generation !== _catalogueGeneration) throw new Error('Catalogue request cancelled');
      if (stale?.length && !_cache) _cache = stale;
      if (!_loadPromise) _loadPromise = startCatalogFetch();
      return _cache ? Promise.resolve(_cache) : _loadPromise;
    }).catch((error) => {
      if (generation === _catalogueGeneration) _persistentCachePromise = null;
      throw error;
    });
  }
  return _persistentCachePromise;
}

export function invalidateProductCache() {
  schoolCatalogue.invalidate();
  _catalogueGeneration += 1;
  _catalogueFetchPending = null;
  _cache = null;
  _featuredResolved = null;
  _featuredLoad = null;
  _loadPromise = null;
  _sortOrdersCache = null;
  _sortOrdersCachedAt = 0;
  _sortOrdersPromise = null;
  _identifierRequests.clear();
  _browseRequests.clear();
  _categoryCountsMemo = new WeakMap();
  _persistentCachePromise = null;
  _refreshPromise = null;
  _lastLiveRefreshAt = 0;
  invalidateFeaturedCache();
  try { localStorage.removeItem(LS_KEY); } catch { /* cache is optional */ }
  clearLegacyLocalCaches();
  void clearIndexedCache();
}

/**
 * Silently revalidate the approved-customer catalogue when a browser becomes
 * active again. Calls are coalesced and throttled: unchanged catalogues use the
 * API ETag path, while changed prices/stock/units replace every client cache and
 * notify the currently visible grid without touching basket state.
 */
export function refreshProductCache({ maxAgeMs = CATALOG_REFRESH_MIN_MS } = {}) {
  if (_refreshPromise) return _refreshPromise;
  if (_lastLiveRefreshAt && Date.now() - _lastLiveRefreshAt < maxAgeMs) {
    return Promise.resolve(scrubCachedShowroomStock(_cache));
  }

  const request = startCatalogFetch().finally(() => {
    if (_refreshPromise === request) _refreshPromise = null;
  });
  _refreshPromise = request;
  return request;
}

// Just Added is stock-filtered. Refresh the existing authenticated batch on
// entry if its observation window has expired; page and count requests share
// one in-flight refresh and its normal 30-second throttle. Never perform
// one SQL request per product or use old balances as availability.
async function getJustAddedProducts() {
  const rows = await refreshProductCache();
  const candidates = rows.filter(row => row.isNew === true);
  if (candidates.length && !candidates.some(row => justAddedStockObserved(row))) {
    throw new Error('Just Added stock could not be verified');
  }
  return rows;
}

async function getSortOrders() {
  if (_sortOrdersCache && Date.now() - _sortOrdersCachedAt < SORT_ORDERS_TTL) return _sortOrdersCache;
  _sortOrdersCache = null;
  if (!_sortOrdersPromise) {
    _sortOrdersPromise = fetchJsonWithTimeout('/api/sort-orders', 8000, { cache: 'no-store' })
      .then((store) => {
        const orders = store?.orders || {};
        _sortOrdersCache = orders['collection:just-added']?.unavailable ? null : orders;
        _sortOrdersCachedAt = Date.now();
        _sortOrdersPromise = null;
        return orders;
      })
      .catch(() => {
        _sortOrdersPromise = null;
        return {};
      });
  }
  return _sortOrdersPromise;
}

function productSkuKey(product) {
  return String(product.sku || product.code || product.websiteSku || '').toUpperCase();
}

function chunkArray(items, size) {
  if (!Array.isArray(items) || !items.length) return [];
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Resolve products by SKU (the client's `product.id`), in batches.
 *
 * Reorder used to look items up in the CURRENT catalogue page — 60 products,
 * narrowed further by whatever category/search/in-stock filter was active — so
 * a 160-line reorder silently dropped everything that happened not to be on
 * screen. Anything the catalogue no longer carries is reported back to the
 * caller as `missing` instead of vanishing.
 *
 * Returns a Map keyed by upper-cased SKU.
 */
export async function fetchProductsBySkus(skus) {
  const wanted = [...new Set(
    (Array.isArray(skus) ? skus : [])
      .map((sku) => String(sku || '').trim().toUpperCase())
      .filter(Boolean),
  )];
  if (!wanted.length) return new Map();

  const bySku = new Map();
  const addAll = (products) => {
    for (const product of scrubCachedShowroomStock(products)) {
      const key = productSkuKey(product);
      if (key && !bySku.has(key)) bySku.set(key, product);
    }
  };

  try {
    const batches = chunkArray(wanted, FEATURED_PRODUCTS_BATCH_SIZE);
    // Batches are independent; one failing must not lose the others, so a
    // partial result is better than an all-or-nothing throw.
    const responses = await Promise.allSettled(
      batches.map((batch) => fetchJsonWithTimeout(
        `/api/products?skus=${encodeURIComponent(batch.join(','))}`,
        15000,
        { cache: 'no-store', authenticated: true },
      )),
    );
    for (const settled of responses) {
      if (settled.status === 'fulfilled' && Array.isArray(settled.value)) addAll(settled.value);
    }
  } catch {
    // fall through to the cached-catalogue path below
  }

  // Anything still unresolved may simply have been missed by a failed batch —
  // try the cached full catalogue before declaring it unavailable.
  if (bySku.size < wanted.length) {
    try {
      const all = await getAllCached();
      addAll(all.filter((product) => wanted.includes(productSkuKey(product))));
    } catch { /* leave the remainder reported as missing */ }
  }

  return bySku;
}

// Featured (the home grid) resolved over the network on EVERY visit to the
// home page — including the reload triggered by the background catalogue
// revalidate — so returning to the main page always went through a loading
// pass. Cache the resolved list in memory and serve it instantly, refreshing
// in the background once it is older than a minute.
let _featuredResolved = null; // { key, products, at }
let _featuredRefreshing = false;
let _featuredLoad = null; // { key, promise }
const FEATURED_RESOLVED_REFRESH_MS = 30_000;

async function fetchFeaturedCatalogProducts() {
  const featuredSkus = await getFeaturedProducts();
  if (!featuredSkus.length) return [];

  const key = featuredSkus.join(',');
  if (_featuredResolved && _featuredResolved.key === key) {
    if (Date.now() - _featuredResolved.at > FEATURED_RESOLVED_REFRESH_MS && !_featuredRefreshing) {
      _featuredRefreshing = true;
      void resolveFeaturedCatalogProducts(featuredSkus, key)
        .then(() => emitCatalogRefresh())
        .catch(() => {})
        .finally(() => { _featuredRefreshing = false; });
    }
    return scrubCachedShowroomStock(_featuredResolved.products);
  }
  if (_featuredLoad?.key === key) return _featuredLoad.promise;

  const promise = resolveFeaturedCatalogProducts(featuredSkus, key)
    .finally(() => {
      if (_featuredLoad?.promise === promise) _featuredLoad = null;
    });
  _featuredLoad = { key, promise };
  return promise;
}

async function resolveFeaturedCatalogProducts(featuredSkus, key) {
  try {
    const batches = chunkArray(featuredSkus, FEATURED_PRODUCTS_BATCH_SIZE);
    const responses = await Promise.all(
      batches.map((batch) => fetchJsonWithTimeout(
        `/api/products?skus=${encodeURIComponent(batch.join(','))}`,
        10000,
        { cache: 'no-store', authenticated: true },
      )),
    );

    const bySku = new Map();
    for (const product of scrubCachedShowroomStock(responses.flat())) {
      const key = productSkuKey(product);
      if (key && !bySku.has(key)) bySku.set(key, product);
    }

    const resolved = featuredSkus
      .map((sku) => bySku.get(String(sku || '').toUpperCase()))
      .filter(Boolean);
    _featuredResolved = { key, products: resolved, at: Date.now() };
    return resolved;
  } catch {
    // Fall back to cached full catalogue when the fast SKU request path fails.
    const allProducts = await getAllCached();
    const bySku = new Map(allProducts.map((product) => [productSkuKey(product), product]));
    const resolved = featuredSkus
      .map((sku) => bySku.get(String(sku || '').toUpperCase()))
      .filter(Boolean);
    _featuredResolved = { key, products: resolved, at: Date.now() };
    return resolved;
  }
}


export async function fetchDistinctCategories() {
  const all = await getAllCached();
  return [...new Set(all.map((p) => p.categoryLabel).filter(Boolean))].sort();
}

// ─── Filtering / sorting helpers ──────────────────────────────────────────────

/**
 * Explicit admin "To order" flag: product is orderable even at zero stock.
 * This is DISTINCT from keep_live_when_oos (which only keeps a zero-stock
 * product visible/shown as out-of-stock). Only a "to order" product can be
 * bought when out of stock.
 */
export function isOrderableWhenOutOfStock(product) {
  if (!product) return false;
  return product.toOrder === true
    || product.to_order === true
    || product.orderableWhenOutOfStock === true
    || product.orderable_when_out_of_stock === true;
}

function productStockQty(product) {
  const qtyRaw = product.stockOnHand ?? product.stockQty ?? product.available_stock ?? product.stock_qty;
  if (qtyRaw === undefined || qtyRaw === null) return null;
  return Number(qtyRaw) || 0;
}

/**
 * Whether a single product row is available to buy (pre-grouping).
 * Positive stock is immediately orderable. Zero and negative stock require an
 * explicit "To order" promise; keep_live_when_oos controls visibility only.
 */
export function isProductAvailable(product) {
  if (!product) return false;
  const qty = productStockQty(product);
  if (qty !== null && qty > 0) return true;
  if (isOrderableWhenOutOfStock(product)) return true;
  if (qty !== null && qty <= 0) return false;
  if (product.inStock === false) return false;
  return true;
}

function applyInStockFilter(products, inStockOnly) {
  products = scrubCachedShowroomStock(products);
  if (!inStockOnly) return products;
  return products.filter(isProductAvailable);
}

function productPaths(product) {
  if (product.categoryPaths?.length) return product.categoryPaths;
  if (product.categoryPath?.length) return [product.categoryPath];
  return [];
}

function productRowForMotarro(product) {
  return {
    title: product.title || product.name || '',
    category: product.categoryLabel || '',
    subcategory_one: product.subcategoryLabels?.[0] ?? null,
    subcategory_two: product.subcategoryLabels?.[1] ?? null,
    subcategory_three: product.subcategoryLabels?.[2] ?? null,
    subcategory_four: product.subcategoryLabels?.[3] ?? null,
    mottaro_path: product.mottaroPath ?? product.mottaro_path ?? null,
  };
}

function productMatchesNavPath(product, tree, navPath) {
  if (!Array.isArray(navPath) || !navPath.length) return true;

  if (isMotarroBrowsePath(navPath)) {
    // An extra placement in a Motarro folder (e.g. one staff created in Admin)
    // carries exact node ids, so any product placed there belongs here too.
    if (productPaths(product).some((cp) =>
      cp.length >= navPath.length && navPath.every((seg, i) => cp[i] === seg))) return true;
    if (!isMotarroProduct(product)) return false;
    const mottaroPath = product.alternateCategoryPath?.length
      ? product.alternateCategoryPath
      : inferMotarroPathFromRow(productRowForMotarro(product), tree);
    return motarroPathMatchesFilter(mottaroPath, navPath);
  }

  const resolved = resolveNavPathForProducts(navPath, tree);
  if (!resolved.length) return true;
  // The nav path must be a PREFIX of the product path: the product has to be
  // filed at least as deep as the browsed node and match every segment. Using
  // Math.min here let a shallow product (e.g. filed only at a department or an
  // L1 subcategory) leak into every leaf beneath it — that broke the live
  // reflection (leaves showed products the admin never put there). Admin
  // filters with exact per-level SQL, so this matches it.
  return productPaths(product).some((cp) =>
    cp.length >= resolved.length && resolved.every((seg, i) => cp[i] === seg));
}

function applyPathFilter(products, categoryPath) {
  if (!Array.isArray(categoryPath) || !categoryPath.length) return products;
  const tree = getActiveTaxonomy();
  if (tree.length) {
    return products.filter((p) => productMatchesNavPath(p, tree, categoryPath));
  }
  const resolved = resolveNavPathForProducts(categoryPath, tree);
  if (!resolved.length) return products;
  return products.filter((p) => productPaths(p).some((cp) =>
    cp.length >= resolved.length && resolved.every((seg, i) => cp[i] === seg)));
}

function compareByPrice(a, b, descending = false) {
  const pa = Number(a.price) || 0;
  const pb = Number(b.price) || 0;
  if (pa === 0 && pb === 0) return 0;
  if (pa === 0) return 1;
  if (pb === 0) return -1;
  return descending ? pb - pa : pa - pb;
}

export function normalizeCatalogSort(sort) {
  return CATALOG_SORT_OPTIONS.includes(sort) ? sort : DEFAULT_SORT;
}

function compareByName(a, b, descending = false) {
  const na = String(a.name || a.title || '').trim();
  const nb = String(b.name || b.title || '').trim();
  const cmp = na.localeCompare(nb, undefined, { sensitivity: 'base' });
  return descending ? -cmp : cmp;
}

/** Sort catalogue rows. During search, featured/best-selling preserve fuzzy relevance order. */
export function sortCatalogProducts(products, sort = DEFAULT_SORT, { hasSearch = false } = {}) {
  const mode = normalizeCatalogSort(sort);
  const arr = [...products];

  if (hasSearch && (mode === 'featured' || mode === 'best-selling')) return arr;

  if (mode === 'featured') {
    arr.sort((a, b) => {
      const diff = (Number(b.yearlySales) || 0) - (Number(a.yearlySales) || 0);
      if (diff !== 0) return diff;
      return compareByName(a, b, false);
    });
    return arr;
  }

  if (mode === 'price-low') {
    arr.sort((a, b) => compareByPrice(a, b, false));
    return arr;
  }
  if (mode === 'price-high') {
    arr.sort((a, b) => compareByPrice(a, b, true));
    return arr;
  }
  if (mode === 'newest') {
    arr.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    return arr;
  }
  if (mode === 'name-asc') {
    arr.sort((a, b) => compareByName(a, b, false));
    return arr;
  }
  if (mode === 'name-desc') {
    arr.sort((a, b) => compareByName(a, b, true));
    return arr;
  }

  arr.sort((a, b) => {
    const diff = (Number(b.yearlySales) || 0) - (Number(a.yearlySales) || 0);
    if (diff !== 0) return diff;
    return compareByName(a, b, false);
  });
  return arr;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export async function fetchProducts() {
  return getAllCached();
}

export async function fetchIdentifierProducts(query) {
  const identifier = String(query || '').trim();
  if (!isIdentifierQuery(identifier)) return [];

  // Header suggestions and the main result grid request the same identifier at
  // almost the same moment. Share that authenticated no-store request rather
  // than making the API perform the lookup twice. The entry is deliberately
  // short-lived: this is request coalescing, not a stock/catalogue cache.
  const key = identifier.toUpperCase();
  if (_identifierRequests.has(key)) return _identifierRequests.get(key).then(scrubCachedShowroomStock);

  const request = fetchJsonWithTimeout(
    `/api/products?identifier=${encodeURIComponent(identifier)}`,
    4500,
    { cache: 'no-store', authenticated: true },
  )
    .then((products) => scrubCachedShowroomStock(products))
    .catch(() => [])
    .finally(() => {
      globalThis.setTimeout(() => {
        if (_identifierRequests.get(key) === request) _identifierRequests.delete(key);
      }, 1000);
    });
  _identifierRequests.set(key, request);
  return request;
}

// An exact, punctuation-preserving lookup for legacy SKUs which look like
// measurements or contain spaces/commas. The server validates this value too.
async function fetchLiteralSkuProducts(sku) {
  try {
    const result = await fetchJsonWithTimeout(
      `/api/products?exactSku=${encodeURIComponent(sku)}`, 4500,
      { cache: 'no-store', authenticated: true },
    );
    return Array.isArray(result) ? scrubCachedShowroomStock(result.filter(product => matchesLiteralSku(product, sku))) : [];
  } catch {
    return [];
  }
}

// Read both sources together so a recent exact publication can appear before
// the next catalogue refresh. Only exact hits and their own groups supersede
// cached rows. The caller still applies collection, category and stock gates.
export async function withFreshNumericMatches(query, loadPool) {
  const prefix = numericSkuPrefix(query);
  if (!prefix) return loadPool();
  const [pool, live, exact] = await Promise.all([
    loadPool(),
    fetchJsonWithTimeout(`/api/products?skuPrefix=${prefix}`, 15000,
      { cache: 'no-store', authenticated: true }).catch(() => null),
    prefix.length >= 6 ? fetchIdentifierProducts('SKU: ' + prefix) : Promise.resolve([]),
  ]);
  if (!Array.isArray(live) && !exact.length) return pool;
  // Include every current prefix hit, even when no exact SKU equals the
  // prefix. Keep the caller's collection and visibility filters in force.
  const candidates = [...exact, ...(Array.isArray(live) ? live : [])]
    .filter(product => numericSkuMatchRank(product, prefix) > 0);
  const fresh = scrubCachedShowroomStock([...new Map(candidates.map(p => [productSkuKey(p), p])).values()]);
  const replaced = new Set(fresh.map(productSkuKey));
  return [...fresh, ...pool.filter(p => !replaced.has(productSkuKey(p)))];
}

// Use the same fresh exact-code path in typeahead and the results page.
export async function withFreshSearchMatches(query, loadPool) {
  const literal = literalSkuCandidate(query);
  if (!literal) {
    const pool = await withFreshNumericMatches(query, loadPool);
    if (!String(query || '').trim() || numericSkuPrefix(query) || isIdentifierQuery(query)
      || fuzzyFilter(pool, query, { progressive: true }).length) return pool;
    // A persisted catalogue may predate a new listing. Revalidate on a miss,
    // while keeping search responsive if the network is slow. The existing
    // refresh notification updates the grid when the background read finishes.
    let timer;
    const fresh = await Promise.race([
      refreshProductCache().catch(() => null),
      new Promise(resolve => { timer = globalThis.setTimeout(() => resolve(null), 2500); }),
    ]);
    globalThis.clearTimeout(timer);
    return Array.isArray(fresh) ? fresh : pool;
  }
  const [pool, fresh] = await Promise.all([loadPool(), fetchLiteralSkuProducts(literal)]);
  if (!fresh.length) return pool;
  const replaced = new Set(fresh.map(productSkuKey));
  return [...fresh, ...pool.filter(p => !replaced.has(productSkuKey(p)))];
}

async function fetchBrowseProducts(categoryPath) {
  const key = categoryPath.join('/');
  const cached = _browseRequests.get(key);
  if (cached) return cached.then(scrubCachedShowroomStock);

  const request = fetchJsonWithTimeout(
    `/api/products?browsePath=${encodeURIComponent(key)}`,
    8000,
    { cache: 'default', authenticated: true },
  )
    .then((products) => scrubCachedShowroomStock(products))
    .catch(async () => {
      const all = await getAllCached();
      return applyPathFilter(all, categoryPath);
    }).catch((error) => {
      if (_browseRequests.get(key) === request) _browseRequests.delete(key);
      throw error;
    });
  _browseRequests.set(key, request);
  return request;
}

export async function fetchProductPage({
  page = 1,
  pageSize = 60,
  searchQuery = '',
  categoryPath = [],
  collection = 'all',
  schoolCategory = 'all',
  schoolBookType = 'all',
  schoolAvailability = 'available',
  sort = DEFAULT_SORT,
  specialIds = null,
  inStockOnly = false,
} = {}) {
  const normalizedSort = normalizeCatalogSort(sort);
  const hasSearch = Boolean(searchQuery.trim());
  const prefix = numericSkuPrefix(searchQuery);
  const isHomeFeatured = normalizedSort === 'featured'
    && categoryPath.length === 0
    && collection === 'all'
    && !hasSearch;

  if (isHomeFeatured) {
    let products = await fetchFeaturedCatalogProducts();
    // The featured list can contain just one member of this family. Fetch the
    // verified siblings so that member still opens as the same grouped card.
    const featuredPen = products.find((product) => product.groupId === 'christmas-pens-8622000156');
    if (featuredPen) {
      const siblings = await fetchIdentifierProducts(productSkuKey(featuredPen));
      const family = siblings.filter((product) => product.groupId === 'christmas-pens-8622000156');
      if (family.length > 1) products = expandBarcodeSiblings(family, products);
    }
    products = applyInStockFilter(products, inStockOnly);
    products = groupProductsByBarcode(products);

    const total = products.length;
    const from = (page - 1) * pageSize;
    return {
      products: products.slice(from, from + pageSize),
      total,
      page,
      pageSize,
      hasMore: total > from + pageSize,
    };
  }

  // A stock code or barcode is an operational lookup, not a catalogue browse.
  // Resolve it before loading the full product dataset, then fall back to the
  // local relevance index only when the code cannot be found.
  const literalSku = literalSkuCandidate(searchQuery);
  if (hasSearch && !prefix && collection !== 'back-to-school' && (literalSku || isIdentifierQuery(searchQuery))) {
    const matches = literalSku ? await fetchLiteralSkuProducts(literalSku) : await fetchIdentifierProducts(searchQuery);
    if (matches.length) {
      let products = matches;
      const needsGroupExpansion = matches.some((product) => String(product?.groupId || '').trim());
      if (needsGroupExpansion) {
        // Exact code searches for admin-managed groups must not expand against
        // yesterday's IndexedDB/localStorage catalogue. Otherwise the card can
        // correctly say "multiple variants" while the option selector only has
        // the single exact row that seeded the search.
        const pool = await refreshProductCache({ maxAgeMs: 0 }).catch(() =>
          getAllCached().catch(() => products));
        products = expandBarcodeSiblings(pool, products);
      }
      if (['just-added', 'back-to-school'].includes(collection)) products = applyCollection(products, collection);
      products = applyInStockFilter(products, inStockOnly);
      products = groupProductsByBarcode(products, searchQuery);
      products = spotlightChristmasPenCode(products, searchQuery);
      if (collection === 'back-to-school') products = filterSchoolCollection(products, { category: schoolCategory, bookType: schoolBookType, availability: schoolAvailability, prioritizeMotarro: normalizedSort === 'featured' });
      const total = products.length;
      const from = (page - 1) * pageSize;
      return {
        products: products.slice(from, from + pageSize), total, page, pageSize,
        hasMore: total > from + pageSize,
      };
    }
  }

  const isCategoryBrowse = categoryPath.length && !hasSearch && collection === 'all';
  // The direct endpoint wins only while the complete catalogue is still
  // arriving. Once the in-memory/IndexedDB snapshot is ready, changing to
  // another department is a local filter and must not return to the network.
  const canFilterCategoryLocally = isCategoryBrowse && Array.isArray(_cache) && _cache.length > 0;
  let products = isCategoryBrowse
    ? canFilterCategoryLocally
      ? applyPathFilter(scrubCachedShowroomStock(_cache), categoryPath)
      : await fetchBrowseProducts(categoryPath)
    : collection === 'back-to-school' ? await getSchoolCollectionProducts() : await withFreshSearchMatches(searchQuery, collection === 'just-added' ? getJustAddedProducts : getAllCached);
  const pool = products;
  products = applyCollection(products, collection, specialIds);
  // The fast browse endpoint already returns this branch only. The local
  // fallback and non-category paths still use the shared client filter.
  if ((!hasSearch || prefix) && !isCategoryBrowse) {
    products = applyPathFilter(products, categoryPath);
  }
  if (hasSearch) {
    const matched = fuzzyFilter(products, searchQuery, { progressive: true });
    if (prefix) {
      const exact = matched.filter(p => numericSkuMatchRank(p, prefix) >= 2);
      const family = exact.length ? expandBarcodeSiblings(products, exact, searchQuery) : [];
      products = [...new Set([...matched, ...family])];
    } else {
      products = expandBarcodeSiblings(pool, matched, searchQuery);
    }
  }
  if (['just-added', 'back-to-school'].includes(collection)) products = applyCollection(products, collection);

  if (normalizedSort === 'featured' && collection === 'just-added' && !hasSearch) {
    products = sortNewArrivals(products);
  } else if (normalizedSort === 'featured' && categoryPath.length && !hasSearch) {
    const sortOrders = await getSortOrders();
    const skuOrder = lookupSortOrder(sortOrders, categoryPath, getActiveTaxonomy());
    products = skuOrder?.length ? applySkuOrder(products, skuOrder) : sortCatalogProducts(products, 'best-selling');
  } else {
    products = sortCatalogProducts(products, normalizedSort, { hasSearch });
  }

  products = applyInStockFilter(products, inStockOnly);
  products = groupProductsByBarcode(products, searchQuery);
  products = spotlightChristmasPenCode(products, searchQuery);
  if (collection === 'back-to-school') products = filterSchoolCollection(products, { category: schoolCategory, bookType: schoolBookType, availability: schoolAvailability, prioritizeMotarro: normalizedSort === 'featured' });

  if (prefix && ['featured', 'best-selling'].includes(normalizedSort)) {
    // A group's designated representative can differ from its exact-code member.
    const rank = (product) => Math.max(numericSkuMatchRank(product, prefix),
      ...(product.variants || []).map((variant) => numericSkuMatchRank(variant, prefix)));
    products.sort((left, right) => rank(right) - rank(left));
  }
  const total = products.length;
  const from = (page - 1) * pageSize;
  return {
    products: products.slice(from, from + pageSize),
    total,
    page,
    pageSize,
    hasMore: total > from + pageSize,
  };
}

function collectTaxonomyNavPaths(nodes, prefix = [], out = []) {
  for (const node of nodes || []) {
    const path = [...prefix, node.id];
    out.push(path);
    if (node.children?.length) collectTaxonomyNavPaths(node.children, path, out);
  }
  return out;
}

export async function fetchCategoryCounts({ collection = 'all', inStockOnly = false, schoolCategory = 'all', schoolBookType = 'all', schoolAvailability = 'available' } = {}) {
  let products = collection === 'back-to-school' ? await getSchoolCollectionProducts() : collection === 'just-added' ? await getJustAddedProducts() : await getAllCached();
  const tree = getActiveTaxonomy();
  let byTree = _categoryCountsMemo.get(products);
  if (!byTree) {
    byTree = new WeakMap();
    _categoryCountsMemo.set(products, byTree);
  }
  let byScope = byTree.get(tree);
  if (!byScope) {
    byScope = new Map();
    byTree.set(tree, byScope);
  }
  const scopeKey = `${collection}|${inStockOnly ? '1' : '0'}|${schoolCategory}|${schoolBookType}|${schoolAvailability}`;
  const memoized = byScope.get(scopeKey);
  if (memoized) return memoized;

  products = applyCollection(products, collection);
  products = applyInStockFilter(products, inStockOnly);
  products = groupProductsByBarcode(products);
  if (collection === 'back-to-school') products = filterSchoolCollection(products, { category: schoolCategory, bookType: schoolBookType, availability: schoolAvailability });
  const counts = { '': products.length };

  // Count in one pass over products and their path prefixes. The old shape
  // filtered every product once for every taxonomy node (products × nodes),
  // which became the main-thread pause customers felt when opening menus.
  const navEntries = collectTaxonomyNavPaths(tree).map((navPath) => ({
    navPath,
    legacyKey: navPath.join('/'),
    resolvedKey: productCountKey(navPath, tree),
  }));
  const standardByResolvedPath = new Map(
    navEntries
      .filter(({ navPath }) => !isMotarroBrowsePath(navPath))
      .map((entry) => [entry.resolvedKey, entry]),
  );
  const mottaroByNavPath = new Map(
    navEntries
      .filter(({ navPath }) => isMotarroBrowsePath(navPath))
      .map((entry) => [entry.legacyKey, entry]),
  );
  const entryCounts = new Map();

  for (const product of products) {
    const matchedEntries = new Set();
    for (const productPath of productPaths(product)) {
      for (let depth = 1; depth <= productPath.length; depth += 1) {
        const entry = standardByResolvedPath.get(productPath.slice(0, depth).join('/'));
        if (entry) matchedEntries.add(entry);
      }
      // Extra placements inside Motarro count there too, so a folder holding
      // only placed products is not hidden as empty. Set → never double counted.
      if (productPath[0] === 'mottaro') {
        for (let depth = 1; depth <= productPath.length; depth += 1) {
          const entry = mottaroByNavPath.get(productPath.slice(0, depth).join('/'));
          if (entry) matchedEntries.add(entry);
        }
      }
    }

    if (isMotarroProduct(product)) {
      const mottaroPath = product.alternateCategoryPath?.length
        ? product.alternateCategoryPath
        : inferMotarroPathFromRow(productRowForMotarro(product), tree);
      for (let depth = 1; depth <= mottaroPath.length; depth += 1) {
        const entry = mottaroByNavPath.get(mottaroPath.slice(0, depth).join('/'));
        if (entry) matchedEntries.add(entry);
      }
    }

    for (const entry of matchedEntries) {
      entryCounts.set(entry, (entryCounts.get(entry) || 0) + 1);
    }
  }

  for (const entry of navEntries) {
    const count = entryCounts.get(entry) || 0;
    if (count <= 0) continue;
    counts[entry.resolvedKey] = count;
    if (entry.legacyKey && entry.legacyKey !== entry.resolvedKey) {
      counts[entry.legacyKey] = count;
    }
  }

  byScope.set(scopeKey, counts);
  return counts;
}

