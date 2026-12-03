import {attachInstoreSecondaryGalleries} from '../lib/instore-secondary-galleries.mjs';
import {visibleInstoreSupplierProducts} from './_supplier-customer-visibility.js';
import {attachArchivePublicationGalleries} from '../lib/archive-publication-galleries.mjs';
import { readInstoreWebsiteContent,instoreContentSourceIdentity } from './_instore-website-content.js';
import { applyInstoreWebsiteContent,applyInstoreWebsitePlacements,instoreContentMatchesProducts } from '../lib/instore-website-content.mjs';
import { isSarongiRequestSku, sarongiRequestAvailability } from '../lib/sarongi-instore-requests.mjs';
import { mergeWebsiteOnlyIndex } from './_website-only-index.js';
import { runtimeWebsiteOnlyProvider, websiteOnlyRequestOrigin } from './_website-only-runtime.js';
import { sarongiInstoreGallery } from '../lib/sarongi-instore-gallery.mjs';
import { attachPrivateReviewGalleries } from '../lib/private-review-galleries.mjs';
import { sendInstoreResponse as baseSendInstoreResponse } from './_instore-response.js';
import {attachCatalogueColourControls} from '../lib/catalogue-colour-controls.mjs';
import {arrivedStockEnabled,overlayArrivedStock} from './_arrived-stock.js';
import {reviewedLegacyLowStockEligible} from '../lib/reviewed-legacy-low-stock.mjs';
import {attachVerifiedCat07Rows,cat07RowProof} from './_cat07-family.js';
import { createStockClient } from '../lib/stock-supabase.mjs';
import { createClient } from '@supabase/supabase-js';
import { requireApprovedCustomer } from './_auth.js';
import { customerFacingCataloguePrice } from '../lib/catalogue-price.mjs';
import { prepareInstoreDuplicateEvaluator } from '../lib/instore-duplicate-gate.mjs';
import { discoveryTiles, prepareInstoreSearch } from '../lib/instore-discovery.mjs';
import { instorePage } from '../lib/instore-page.mjs';
import { searchQueryHasStructuredIntent, SEARCH_QUERY_MAX_LENGTH } from '../lib/search-language.mjs';
import { readCompleteRows } from './_complete-rows.js';
import { normalizeIdentifier, isAlphabeticSuffixVariant } from '../src/lib/identifierNormalize.js';
import {
  catalogueSearchPatterns, catalogueSnapshotIsFresh, catalogueTtlMs, claimCatalogueRefresh,
  controlsFingerprint, validContentGeneration, readCatalogueOrderedPage, readCatalogueProducts,
  readCatalogueSearchCandidates, readCatalogueState, readCatalogueView,readCatalogueContentCandidates,
  releaseCatalogueRefresh, writeCatalogueSnapshot,
} from './_instore-catalogue.js';

export { readCompleteRows };
const matchesExactCode = (value, code) => { const id=normalizeIdentifier(value); return id===code || isAlphabeticSuffixVariant(id,code); };

const PAGE_SIZE = 24;
const MAX_PAGE = 10_000;
// Instore is intentionally a high-availability collection. Small residual
// quantities create disappointing customer journeys, so do not show an item
// until there are more than ten units available to sell.
export const MIN_INSTORE_AVAILABLE_STOCK = 10;
const PREVIEW_IMAGE_BUCKET = 'preview-instore-images';
const PREVIEW_IMAGE_URL_TTL_SECONDS = 60 * 60;
// This only caches the already-verified read model inside a warm function.
// Checkout still verifies availability independently, while repeat browsing
// avoids re-reading thousands of rows on every search or category click.
const CATALOGUE_CACHE_TTL_MS = 30_000;
const catalogueCache = new Map();
const SOURCE_LABEL = 'verified Instore image index with live stock eligibility';

async function getCachedCatalogue(key, loader) {
  const now = Date.now();
  // Generation keys are short-lived too; old versions must not accumulate.
  for(const [name,entry] of catalogueCache)if(entry.value&&entry.expiresAt<=now)catalogueCache.delete(name);
  if(catalogueCache.size>=32){for(const [name,entry]of catalogueCache){if(entry.value){catalogueCache.delete(name);break;}}}
  const cached = catalogueCache.get(key);
  if (cached?.value && cached.expiresAt > now) return cached.value;
  if (cached?.promise) return cached.promise;

  const promise = loader()
    .then((value) => {
      catalogueCache.set(key, { value, expiresAt: Date.now() + CATALOGUE_CACHE_TTL_MS });
      return value;
    })
    .catch((error) => {
      catalogueCache.delete(key);
      throw error;
    });
  catalogueCache.set(key, { promise, expiresAt: 0 });
  return promise;
}

export function excludeMainCatalogueProducts(products, catalogueRows) {
  const evaluate = prepareInstoreDuplicateEvaluator({
    status: 'success', complete: true, variantsIncluded: true, rows: catalogueRows,
  });
  return (products || []).filter((product) => {
    const outcome = evaluate(product, [product.sku, product.code, product.barcode]);
    if (outcome.decision === 'hold') throw new Error('Catalogue duplicate review required');
    return outcome.decision === 'eligible';
  });
}

function normalizeQuery(value) {
  // Keep decimal punctuation until shared intent parsing has converted units.
  // Removing it here turned 0.5m into 05m and made equivalent measurements
  // disagree between the main catalogue and Instore search.
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, SEARCH_QUERY_MAX_LENGTH);
}

function normalizePage(value) {
  const page = Number.parseInt(String(value || '1'), 10);
  return Number.isFinite(page) ? Math.max(1, Math.min(MAX_PAGE, page)) : 1;
}

// This is the feed eligibility rule: only reviewed Nutstore images attached to
// an active, priced item with positive currently-synced available stock.
// Zero or unknown stock is excluded; it never turns into an "arriving soon" card.
export function buildExtendedRangeProducts(rows, rawQuery = '', { includeStaged = false, pricesAreInclusive = false, ignoreStockEligibility = false } = {}) {
  const query = normalizeQuery(rawQuery);
  const search = prepareInstoreSearch(query);
  const seen = new Set();
  return (rows || []).flatMap((row) => {
    const sku = String(row?.sku || '').trim().toUpperCase();
    // A reviewer can hide a misleading source photo without taking the SKU
    // off sale.  The product keeps its normal availability and checkout
    // identity; the client renders a clear neutral image state instead.
    const imageHidden = row?.image_control_status === 'hidden';
    // Listing controls are an explicit operational removal. Unlike an image
    // control they remove the SKU from discovery and ordering until restored.
    const listingHidden = row?.listing_control_status === 'hidden';
    const imageUrl = imageHidden ? '' : String(row?.image_url || '').trim();
    const availableStock = row?.available_stock === null || row?.available_stock === undefined || row?.available_stock === '' ? NaN : Number(row.available_stock);
    const customerVisibleStock = Number.isFinite(availableStock) ? Math.floor(availableStock) : null;
    // Legacy imports may also have minimum_stock = 1. Require Archive provenance.
    const archiveStockOverride = row?.minimum_stock === 1 && /^archive-publication-v1:[a-f0-9]{64}$/.test(row?.image_source_key || '');
    const stockEligible = archiveStockOverride || reviewedLegacyLowStockEligible(row)
      ? customerVisibleStock >= 1 : customerVisibleStock > MIN_INSTORE_AVAILABLE_STOCK;
    const family=sku==='8640000274'?cat07RowProof(row):null;
    const rawPrice = Number(row?.price);
    const price = pricesAreInclusive
      ? (Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 0)
      : customerFacingCataloguePrice(row?.price);
    if (!sku || seen.has(sku) || listingHidden
      || !['search_only', ...(includeStaged ? ['hidden'] : [])].includes(row?.visibility_status)
      || row?.image_review_status !== 'verified'
      || (row?.visibility_status === 'hidden'
        ? (!includeStaged || row?.is_active !== false)
        : row?.is_active !== true)
      || (!imageHidden && !imageUrl.startsWith('https://'))
      || (sku==='8640000274'?!family||customerVisibleStock<1:!ignoreStockEligibility&&!isSarongiRequestSku(sku)&&!stockEligible)
      || price <= 0) return [];
    const gallery = imageHidden ? [] : sarongiInstoreGallery(sku, imageUrl);
    const product = {
      id: sku, sku, code: sku, barcode: String(row?.barcode || '').trim(),
      instoreSourceIdentity:instoreContentSourceIdentity(row),
      ...(String(row?.supplier_name || '').trim().toUpperCase() === 'SARONGI' ? {supplierAvailabilitySource:'sarongi'} : {}),
      name: String(row?.title || '').trim() || sku,
      title: String(row?.title || '').trim() || sku,
      description: String(row?.original_description || '').trim(),
      originalDescription: String(row?.original_description || '').trim(),
      price, image: imageUrl, images: gallery.length ? gallery.map(p=>p.image) : imageUrl ? [imageUrl] : [], imageStatus: imageHidden ? 'hidden' : 'visible',
      stockQty: customerVisibleStock, stockOnHand: customerVisibleStock, inStock: true,
      minQty: 1, category: String(row?.category || '').trim(), categoryLabel: String(row?.category || '').trim(),
      isExtendedRange: true, imageSource: String(row?.image_source || 'nutstore'),
      availability: isSarongiRequestSku(sku) ? sarongiRequestAvailability(sku, {state:customerVisibleStock>0?'in_stock':'out_of_stock',label:customerVisibleStock>0?'In stock':'Out of stock',canOrder:customerVisibleStock>0},customerVisibleStock) : { state: 'in_stock', label: 'In stock', canOrder: true },
      ...(family?{cat07Family:family.receipt,images:imageHidden?[]:family.receipt.views.map(view=>view.image.url),unitsOfIssue:'EACH'}:{}),
    };
    if (!search.matches(product)) return [];
    seen.add(sku);
    return [product];
  });
}

async function readInstoreImageControls(client) {
  const { data, error } = await client
    .from('instore_image_controls')
    .select('sku, status');
  if (error) throw new Error(`Instore image controls unavailable: ${error.message || 'query failed'}`);
  return new Map((data || []).map((row) => [String(row?.sku || '').trim().toUpperCase(), String(row?.status || '').trim()]));
}

async function readInstoreListingControls(client) {
  const { data, error } = await client
    .from('instore_listing_controls')
    .select('sku, status');
  if (error) throw new Error(`Instore listing controls unavailable: ${error.message || 'query failed'}`);
  return new Map((data || []).map((row) => [String(row?.sku || '').trim().toUpperCase(), String(row?.status || '').trim()]));
}

export async function readPrivateReviewGalleries(client, {timeoutMs = 1500} = {}) {
  if (process.env.PROTO_INSTORE_PRIVATE_REVIEW_GALLERY_ENABLED !== '1') return [];
  const controller = new AbortController();
  let timer;
  try {
    const read = async () => {
      const rows = await readCompleteRows(() => client.from('private_review_instore_galleries').select('sku, image_urls', {count: 'exact'}).abortSignal(controller.signal));
      if (!rows.length) return [];
      const skus = [...new Set(rows.map(row => String(row?.sku || '').trim()).filter(Boolean))];
      if (!skus.length) return [];
      const current = await readCompleteRows(() => client.from('extended_range_items').select('sku, image_url', {count: 'exact'}).in('sku', skus).abortSignal(controller.signal));
      const mainBySku = new Map(current.map(row => [String(row.sku).trim().toUpperCase(), row.image_url]));
      return rows.map(row => ({...row, current_image: mainBySku.get(String(row.sku).trim().toUpperCase())}));
    };
    return await Promise.race([read(), new Promise(resolve => {timer = setTimeout(() => {controller.abort();resolve([]);}, timeoutMs);})]);
  } catch (error) {
    console.error('Instore gallery unavailable:', error?.message || 'query failed');
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export function applyInstoreImageControls(rows, controls, listingControls = new Map()) {
  return (rows || []).map((row) => ({
    ...row,
    image_control_status: controls?.get(String(row?.sku || '').trim().toUpperCase()) || 'visible',
    listing_control_status: listingControls?.get(String(row?.sku || '').trim().toUpperCase()) || 'visible',
  }));
}

// The complete live read: the Positill-backed source index, the main
// catalogue duplicate index and the Instore controls, resolved into the
// products a customer may see. This is the authoritative build; the stored
// read model below is only ever a copy of its result.
export async function loadLiveInstoreCatalogue(client, { includeStaged = false, websiteOnlyRows = [], websiteOnlyProvider = null, exactSku = '', supplierReadStock } = {}) {
  // The existing catalogue and new read-only source are independent. Starting
  // both together avoids adding the bridge latency to every cold catalogue.
  const websiteRead=(async()=>{
    let rows=websiteOnlyRows;
    if (websiteOnlyProvider) {
      try { rows=(await websiteOnlyProvider(exactSku ? {baseSku:exactSku} : undefined)).rows; }
      catch (error) { console.error('Website-only products unavailable:', error?.message || 'source error'); rows=[]; }
    }
    if (exactSku) rows=rows.filter(row=>matchesExactCode(row.sku,exactSku));
    return rows.length ? overlayArrivedStock(rows,{client}) : rows;
  })();
  const existingRead=(async()=>{
  const [rangeRows, catalogue, imageControls, listingControls] = await Promise.all([
    readCompleteRows(() => {
      let rangeQuery=client.from('extended_range_items')
      .select('sku, supplier_name, image_source, image_source_key, barcode, title, original_description, price, available_stock, minimum_stock, category, image_url, image_review_status, visibility_status, is_active', { count: 'exact' })
      .in('visibility_status', includeStaged ? ['search_only', 'hidden'] : ['search_only'])
      .eq('image_review_status', 'verified')
      .in('is_active', includeStaged ? [true, false] : [true])
      .gt('price', 0);
      return rangeQuery.like('image_url', 'https://%');
    }, { allowChangingCount: includeStaged }),
    readCompleteRows(() => client.from('website_stock').select('sku, barcode', { count: 'exact' })),
    readInstoreImageControls(client),
    readInstoreListingControls(client),
  ]);
  const selectedRows=exactSku ? rangeRows.filter(row=>[row.sku,row.barcode].some(value=>matchesExactCode(value,exactSku))) : rangeRows;
  const observedRows=await overlayArrivedStock(selectedRows,{client});
  return {observedRows,catalogue,imageControls,listingControls};
  })();
  const [existing,websiteRows]=await Promise.all([existingRead,websiteRead]);
  const {observedRows,catalogue,imageControls,listingControls}=existing;
  const verifiedRows=await attachVerifiedCat07Rows(mergeWebsiteOnlyIndex(observedRows,websiteRows),{client});
  const eligible = buildExtendedRangeProducts(applyInstoreImageControls(verifiedRows, imageControls, listingControls), '', { includeStaged });
  return { products: await visibleInstoreSupplierProducts(excludeMainCatalogueProducts(eligible, catalogue),supplierReadStock?{readStock:supplierReadStock}:{}), imageControls, listingControls };
}

export async function storeInstoreCatalogue(client, { products, tiles, imageControls, listingControls, contentGeneration }) {
  try {
    await writeCatalogueSnapshot(client, { products, tiles, imageControls, listingControls, contentGeneration });
  } catch (error) {
    // A cache that cannot be written must not fail a request that already has
    // the correct products in hand.
    console.error('instore catalogue snapshot not stored:', error?.message || error);
    await releaseCatalogueRefresh(client, error?.message || 'snapshot not stored');
  }
}

// Returns { body } when the stored read model can answer the request
// completely. Otherwise body is null and staleBeforeMs says how old a snapshot
// the live read that follows may leave in place: a snapshot built under
// superseded Instore controls is rebuilt at once rather than waited out.
export async function serveStoredCatalogue(client, { query, category, page, from, includeCatalogue, contentSnapshot }) {
  const ttlMs = catalogueTtlMs();
  const contentGeneration=contentSnapshot?.generation;
  if(contentSnapshot&&!validContentGeneration(contentGeneration))return {body:null,staleBeforeMs:0};
  if (ttlMs <= 0) return { body: null, staleBeforeMs: ttlMs };
  const searchPatterns = catalogueSearchPatterns(query);
  const structuredOnly = !searchPatterns.length && searchQueryHasStructuredIntent(query);

  // A landing or category page is the whole answer in one database round trip.
  // Anything else — a search, or the full-collection payload — needs the reads
  // below, and so does a database that has not had migration 072 applied.
  if (!searchPatterns.length && !structuredOnly && !includeCatalogue) {
    try {
      const view = await readCatalogueView(client, { category, from, pageSize: PAGE_SIZE, contentGeneration });
      if (catalogueSnapshotIsFresh(view.state, view.fingerprint, ttlMs)) {
        if(!instoreContentMatchesProducts(view.products,contentSnapshot))return {body:null,staleBeforeMs:0};
        return {
          body: {
            count: Math.min(PAGE_SIZE, Math.max(0, view.total - from)), page, pageSize: PAGE_SIZE,
            total: view.total, tiles: view.state.tiles, products: applyInstoreWebsiteContent(view.products,contentSnapshot), catalogue: undefined,
          },
          staleBeforeMs: ttlMs,
        };
      }
      const supersededByControls = String(view.state.controls_fingerprint || '') !== view.fingerprint;
      return { body: null, staleBeforeMs: supersededByControls ? 0 : ttlMs };
    } catch (error) {
      console.error('instore catalogue view unusable:', error?.message || error);
    }
  }

  let state;
  let fingerprint;
  try {
    // The control tables are tiny and are read on every request, so hiding an
    // Instore image or listing takes effect immediately rather than waiting
    // for the stored collection to be rebuilt.
    const [stateRow, imageControls, listingControls] = await Promise.all([
      readCatalogueState(client),
      readInstoreImageControls(client),
      readInstoreListingControls(client),
    ]);
    state = stateRow;
    fingerprint = controlsFingerprint(imageControls, listingControls, contentGeneration);
  } catch (error) {
    console.error('instore catalogue snapshot unreadable:', error?.message || error);
    return { body: null, staleBeforeMs: ttlMs };
  }
  if (!catalogueSnapshotIsFresh(state, fingerprint, ttlMs)) {
    const supersededByControls = String(state?.controls_fingerprint || '') !== fingerprint;
    return { body: null, staleBeforeMs: supersededByControls ? 0 : ttlMs };
  }

  try {
    const catalogue = includeCatalogue || structuredOnly
      ? applyInstoreWebsiteContent(await readCatalogueProducts(client),contentSnapshot)
      : undefined;
    if(catalogue&&!instoreContentMatchesProducts(catalogue,contentSnapshot))return {body:null,staleBeforeMs:0};
    let result;
    if (searchPatterns.length) {
      const [canonicalCandidates,editedCandidates]=await Promise.all([
        readCatalogueSearchCandidates(client, { query, category }),
        contentSnapshot?.overrides?.length?readCatalogueContentCandidates(client,contentSnapshot.overrides.map(row=>row.sku)):[],
      ]);
      const unique=new Map([...canonicalCandidates,...editedCandidates].map(product=>[product.sku,product]));
      if(!instoreContentMatchesProducts([...unique.values()],contentSnapshot))return {body:null,staleBeforeMs:0};
      const candidates=applyInstoreWebsiteContent([...unique.values()].sort((a,b)=>a.sku.localeCompare(b.sku)),contentSnapshot);
      // The same page definition the live read uses. The database has only
      // narrowed the collection to the stored token matches first.
      const view = instorePage(candidates, { query, category, page, pageSize: PAGE_SIZE });
      result = { products: view.products, total: view.total };
    } else if (structuredOnly) {
      const view = instorePage(catalogue, { query, category, page, pageSize: PAGE_SIZE });
      result = { products: view.products, total: view.total };
    } else {
      result = await readCatalogueOrderedPage(client, { category, from, pageSize: PAGE_SIZE });
      if(!instoreContentMatchesProducts(result.products,contentSnapshot))return {body:null,staleBeforeMs:0};
      result={...result,products:applyInstoreWebsiteContent(result.products,contentSnapshot)};
    }
    const { products, total } = result;
    return {
      body: {
        count: Math.min(PAGE_SIZE, Math.max(0, total - from)), page, pageSize: PAGE_SIZE,
        total, tiles: state.tiles, products, catalogue: includeCatalogue ? catalogue : undefined,
      },
      staleBeforeMs: ttlMs,
    };
  } catch (error) {
    console.error('instore catalogue snapshot unusable:', error?.message || error);
    return { body: null, staleBeforeMs: ttlMs };
  }
}

export function stockClient() {
  return createStockClient({ legacyServiceRole: true });
}

// A preview has its own catalogue run and its own Supabase project.  Keep this
// separate from stockClient(): preview browsing must never silently read the
// production catalogue when a preview setting is missing or misconfigured.
export function previewCatalogueClient() {
  const url = String(process.env.INSTORE_PREVIEW_SUPABASE_URL || '').trim();
  const key = String(process.env.INSTORE_PREVIEW_SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const runId = String(process.env.INSTORE_PREVIEW_RUN_ID || '').trim();
  if (!url || !key || !runId) throw new Error('Isolated Instore preview is not configured');
  return { runId, client: createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } }) };
}

// Preview images stay in a private bucket. The browser receives a short-lived
// signed URL only for objects belonging to the configured isolated run.
export async function signPreviewImages(client, runId, rows) {
  const prefix = `runs/${runId}/`;
  const paths = [...new Set((rows || [])
    .map((row) => String(row?.image_object_path || '').trim())
    .filter((objectPath) => objectPath.startsWith(prefix)))];
  if (!paths.length) return [];

  const signed = new Map();
  for (let start = 0; start < paths.length; start += 100) {
    const { data, error } = await client.storage.from(PREVIEW_IMAGE_BUCKET)
      .createSignedUrls(paths.slice(start, start + 100), PREVIEW_IMAGE_URL_TTL_SECONDS);
    if (error) throw new Error('Isolated Instore preview images could not be signed');
    for (const item of data || []) {
      if (item?.path && item?.signedUrl) signed.set(item.path, item.signedUrl);
    }
  }
  return (rows || []).map((row) => ({
    ...row,
    image_url: signed.get(String(row?.image_object_path || '').trim()) || '',
  }));
}

// PostgREST returns at most 1,000 rows unless we explicitly page through the
// result. An Instore preview must not quietly look complete when only its first
// database page was read.
export async function readCompletePreviewRows(client, runId) {
  return readCompleteRows(() => client.from('preview_instore_items')
    .select('sku, barcode, title, price_incl_vat, available_stock, department, image_object_path', { count: 'exact' })
    .eq('run_id', runId)
    .not('image_object_path', 'is', null));
}

export function buildPreviewProducts(rows, rawQuery = '') {
  return buildExtendedRangeProducts((rows || []).map((row) => ({
    sku: row.sku,
    barcode: row.barcode,
    title: row.title,
    original_description: row.title,
    // The isolated run stores the already rounded VAT-inclusive customer price.
    price: row.price_incl_vat,
    available_stock: row.available_stock,
    category: row.department,
    image_url: row.image_url,
    image_review_status: 'verified',
    visibility_status: 'search_only',
    is_active: true,
    image_source: 'isolated-preview',
  })), rawQuery, { pricesAreInclusive: true });
}

export function isIsolatedPreviewRequest(req) {
  const host = String(req.headers.host || '').split(':')[0];
  // The customer-facing preview flag and the API flag describe the same
  // isolated mode. Accept either one so a protected branch-scoped preview
  // cannot render the read-only experience while silently falling through to
  // the production-backed catalogue. The Vercel environment and hostname
  // checks below keep this impossible on the production domain.
  const isolatedPreviewEnabled = process.env.INSTORE_PREVIEW_ENABLED === 'true'
    || process.env.VITE_INSTORE_PREVIEW_READ_ONLY === 'true';
  return process.env.VERCEL_ENV === 'preview'
    && isolatedPreviewEnabled
    && /\.vercel\.app$/i.test(host);
}

export function createExtendedRangeHandler({authorize=requireApprovedCustomer,getClient=stockClient,websiteOnlyProvider=null}={}) {
return async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const access = await authorize(req, res);
  if (!access) return;
  try {
    const page = normalizePage(req.query?.page);
    if (isIsolatedPreviewRequest(req)) {
      const { client, runId } = previewCatalogueClient();
      const { data: run, error: runError } = await client.from('preview_instore_runs')
        .select('id, status').eq('id', runId).maybeSingle();
      if (runError || run?.status !== 'ready') throw new Error('Isolated Instore preview is not ready');
      const rows = await readCompletePreviewRows(client, runId);
      // Eligibility and discovery never expose the placeholder; it only lets
      // the existing product mapper validate image-backed rows before we sign
      // the small subset that this response actually displays.
      const allEligible = buildPreviewProducts(rows.map((row) => ({
        ...row,
        image_url: `https://preview.invalid/${encodeURIComponent(row.sku)}`,
      })));
      const query = normalizeQuery(req.query?.q);
      const category = String(req.query?.category || '').trim();
      const filtered = instorePage(allEligible, { query, category, page, pageSize: PAGE_SIZE });
      const from = filtered.from;
      const rowBySku = new Map(rows.map((row) => [String(row.sku || '').trim().toUpperCase(), row]));
      // Tile representatives come from the same positive-stock, priced
      // catalogue as the grid. Each is a current stock image, so it must pass
      // through the same short-lived signed-image path as a product card.
      const tileCandidates = discoveryTiles(allEligible);
      const tileRowsToSign = tileCandidates
        .filter((tile) => !String(tile.image || '').startsWith('/'))
        .map((tile) => rowBySku.get(tile.sku)).filter(Boolean);
      const [signedTiles, signedProducts] = await Promise.all([
        signPreviewImages(client, runId, tileRowsToSign),
        signPreviewImages(client, runId, filtered.products.map((product) => rowBySku.get(product.sku)).filter(Boolean)),
      ]);
      const tileImageBySku = new Map(signedTiles.map((row) => [String(row.sku || '').trim().toUpperCase(), row.image_url]));
      const tiles = tileCandidates.map(({ sku, image, ...tile }) => ({
        ...tile,
        image: tileImageBySku.get(sku) || image || '',
      }));
      const products = buildPreviewProducts(signedProducts);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Vary', 'Authorization');
      return res.status(200).json({
        source: 'isolated Instore preview catalogue',
        count: Math.min(PAGE_SIZE, Math.max(0, filtered.total - from)), page, pageSize: PAGE_SIZE,
        total: filtered.total, tiles, products,
      });
    }
    const includeStaged = false;
    const client = getClient();
    const sendInstoreResponse=async(response,body,maintenance,options)=>{
      const products=Array.isArray(body.products)?body.products:[],catalogue=Array.isArray(body.catalogue)?body.catalogue:[];
      const enriched=await attachCatalogueColourControls([...products,...catalogue],client,'instore');
      return baseSendInstoreResponse(response,{...body,...(body.products?{products:enriched.slice(0,products.length)}:{}),...(body.catalogue?{catalogue:enriched.slice(products.length)}:{})},maintenance,options);
    };
    const generationOnly=req.query?.content==='generation';
    const contentSnapshot=await readInstoreWebsiteContent(client,generationOnly?[]:null);
    if(generationOnly)return sendInstoreResponse(res,{contentGeneration:contentSnapshot.generation});
    const query = normalizeQuery(req.query?.q);
    const category = String(req.query?.category || '').trim();
    const includeCatalogue = req.query?.catalogue === '1';
    const from = (page - 1) * PAGE_SIZE;

    // An exact-code fallback checks only matching arrival records, but still
    // applies the full catalogue duplicate and listing-control gates.
    if (req.query?.exact === '1' && /^\d{10}$/.test(query)) {
      const origin=websiteOnlyProvider ? websiteOnlyRequestOrigin(req) : null;
      const provider=websiteOnlyProvider ? (options)=>websiteOnlyProvider({...options,origin}) : null;
      const live=await loadLiveInstoreCatalogue(client,{websiteOnlyProvider:provider,exactSku:query.toUpperCase()});
      const products=applyInstoreWebsiteContent(await attachInstoreSecondaryGalleries(await attachArchivePublicationGalleries(attachPrivateReviewGalleries(live.products,await readPrivateReviewGalleries(client)),client,'instore'),client,{generation:contentSnapshot.generation}),contentSnapshot);
      const view=instorePage(products,{query,category,page,pageSize:PAGE_SIZE});
      return sendInstoreResponse(res,{source:SOURCE_LABEL,contentGeneration:contentSnapshot.generation,count:view.products.length,page,pageSize:PAGE_SIZE,total:view.total,tiles:[],products:view.products});
    }

    // The stored read model answers browsing from one small page instead of
    // rebuilding the whole collection. It is only used while it is fresh and
    // was built under the Instore controls currently in force; otherwise the
    // live read below runs exactly as it always has.
    const useArrivals=arrivedStockEnabled();
    // The durable snapshot predates the arrival ledger. Keep it untouched and
    // use only the existing bounded 30-second memory cache in arrival mode.
    const stored = (useArrivals||websiteOnlyProvider)?{body:null,staleBeforeMs:0}:await serveStoredCatalogue(client, { query, category, page, from, includeCatalogue,contentSnapshot });
    if (stored.body) {
      const galleries = await readPrivateReviewGalleries(client);
      const productCount=stored.body.products.length,hasCatalogue=Array.isArray(stored.body.catalogue);
      const combined=[...stored.body.products,...(hasCatalogue?stored.body.catalogue:[])];
      // One authoritative gallery observation supplies both response arrays.
      const enriched=await attachInstoreSecondaryGalleries(await attachArchivePublicationGalleries(attachPrivateReviewGalleries(combined,galleries),client,'instore'),client,{generation:contentSnapshot.generation});
      const body={...stored.body,products:enriched.slice(0,productCount)};
      if(hasCatalogue)body.catalogue=enriched.slice(productCount);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Vary', 'Authorization');
      return sendInstoreResponse(res,{ source: SOURCE_LABEL,contentGeneration:contentSnapshot.generation, ...body });
    }

    // One caller rebuilds the stored collection; the rest just serve. Claiming
    // before the read means the snapshot is written from source rows that were
    // read now, not from a warm in-process copy of an earlier request's rows.
    const generationKnown=validContentGeneration(contentSnapshot.generation);
    const claimed = (useArrivals||websiteOnlyProvider||!generationKnown)?false:await claimCatalogueRefresh(client, { staleBeforeMs: stored.staleBeforeMs });
    const websiteOnlyOrigin=websiteOnlyProvider?websiteOnlyRequestOrigin(req):null;
    const providerForRequest=websiteOnlyProvider?()=>websiteOnlyProvider({origin:websiteOnlyOrigin}):null;
    const load=()=>loadLiveInstoreCatalogue(client,{includeStaged,websiteOnlyProvider:providerForRequest});
    const namespace=websiteOnlyProvider?'website-only:'+websiteOnlyOrigin:useArrivals?'arrivals-production':includeStaged?'preview':'production';
    // Bind both successful values and pending builds to the generation observed
    // before source reads. A delayed old build can never fill a new edit's key.
    let live = claimed
      ? await load().catch(async error=>{await releaseCatalogueRefresh(client,error?.message||'live catalogue read failed');throw error;})
      : generationKnown ? await getCachedCatalogue(JSON.stringify([namespace,contentSnapshot.generation]),load) : await load();
    if(!instoreContentMatchesProducts(live.products,contentSnapshot))live=await loadLiveInstoreCatalogue(client,{includeStaged,websiteOnlyProvider:providerForRequest});
    let allEligible = live.products;
    if(useArrivals||websiteOnlyProvider){
      // Explicit image/listing removals still take effect immediately, even
      // when quantities were observed in the bounded memory cache.
      const [imageControls,listingControls]=await Promise.all([readInstoreImageControls(client),readInstoreListingControls(client)]);
      allEligible=allEligible.filter(product=>listingControls.get(product.sku)!=='hidden').map(product=>imageControls.get(product.sku)==='hidden'?{...product,image:'',images:[],imageStatus:'hidden'}:product);
    }
    allEligible = await attachInstoreSecondaryGalleries(await attachArchivePublicationGalleries(attachPrivateReviewGalleries(allEligible, await readPrivateReviewGalleries(client)),client,'instore'),client,{generation:contentSnapshot.generation});
    allEligible = applyInstoreWebsiteContent(allEligible,contentSnapshot);
    const view = instorePage(allEligible, { query, category, page, pageSize: PAGE_SIZE });
    const tiles = discoveryTiles(allEligible);
    return sendInstoreResponse(res, {
      source: SOURCE_LABEL,contentGeneration:contentSnapshot.generation,
      count: Math.min(PAGE_SIZE, Math.max(0, view.total - from)), page, pageSize: PAGE_SIZE,
      total: view.total, tiles, products: view.products,
      // The first authenticated response includes the same already-verified
      // data used by this handler. The browser can then search and browse it
      // instantly without bypassing the stock, price, image, or duplicate gate.
      catalogue: includeCatalogue ? allEligible : undefined,
    }, claimed ? () => storeInstoreCatalogue(client, { ...live, products:applyInstoreWebsitePlacements(live.products,contentSnapshot), contentGeneration:contentSnapshot.generation, tiles:discoveryTiles(applyInstoreWebsitePlacements(live.products,contentSnapshot)) }) : null);
  } catch (error) {
    console.error('extended range api error:', error?.message || error);
    return res.status(503).json({ error: 'Instore Products is temporarily unavailable.' });
  }
}
}

export default createExtendedRangeHandler({websiteOnlyProvider:runtimeWebsiteOnlyProvider});

