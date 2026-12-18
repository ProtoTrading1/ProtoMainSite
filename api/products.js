import { attachSchoolCollectionPolicy } from './_school-collection-policy.js';
import {parseSchoolCatalogueQuery, requireSchoolCataloguePolicy, refreshSchoolCatalogue} from './_school-catalogue.js';
import { isNewShowroomArrival } from '../lib/showroom-new-arrivals.mjs';
import {attachBallsProducts} from './_834-family.js';
import {stockUnitComparisonKey} from '../lib/stock-unit-comparison.mjs';
import {refreshCatalogueStock} from './_catalogue-stock.js';
import {ballsIdentifier} from '../lib/834-customer-gallery.mjs';
import { reviewedFrameStockImages } from '../lib/sarongi-instore-gallery.mjs';
import { withSarongiAvailability as baseSarongiAvailability } from './_sarongi-supplier-availability.js';
import {readShowroomPolicies} from '../lib/showroom-listing-policy.mjs';
import {attachCatalogueColourControls} from '../lib/catalogue-colour-controls.mjs';
import {attachCatalogueSharedGalleries} from '../lib/reviewed-publication-colours.mjs';
import { applyFloralLiveStock, FLORAL_REFRESH_MS } from '../lib/floral-live-stock.mjs';
import {attachArchivePublicationGalleries} from '../lib/archive-publication-galleries.mjs';
import {attachInstoreMoveGalleries, instoreMoveGalleriesEnabled} from '../lib/instore-move-galleries.mjs';
import { createCatalogueBuildCache } from './_catalogue-build.js';
import { createStockClient } from '../lib/stock-supabase.mjs';
import { isIdentifierQuery, normalizeIdentifier, literalSkuCandidate, numericSkuPattern } from '../src/lib/identifierNormalize.js';
import { readFileSync } from 'fs';
import { join } from 'path';
import { readSiteConfigJson } from './_site-config.js';
import { injectMotarroIntoTree, enrichMotarroCategoryFields, isMotarroBrowsePath, isMotarroProduct } from './_mottaro-category.js';
import { graftMottaroFolders, loadMottaroFolders } from './_mottaro-folders.js';
import { loadPlacementMapIfEnabled, skusMatchingBrowsePath } from './_placements.js';
import { mergeCategoryPaths } from '../lib/placements.mjs';
import { loadGroupInfoMapIfEnabled } from './_groups.js';
import { withTasselGroup } from '../lib/tassel-colour-group.mjs';
import { withClayGroup } from '../lib/clay-colour-group.mjs';
import { withChristmasPenGroup } from './_christmas-pen-group.js';
import { withServietteColourGroup, servietteBaseGroupId } from './_serviette-colour-group.js';
import { requireApprovedCustomer } from './_auth.js';
import { isSafeStorefrontProduct } from '../lib/catalogue-safety.mjs';
import { normalizeUnitsOfIssue, sellingUnitDetails } from '../lib/selling-unit.mjs';
import { customerFacingCataloguePrice } from '../lib/catalogue-price.mjs';
import {
  availabilityForRow,
  loadIncomingAvailabilityMap,
  loadIncomingAvailabilityVersion,
} from './_product-availability.js';

const PAGE_SIZE = 1000;
import {attachDisplayPhotos} from '../lib/display-photos.mjs';
const withSarongiAvailability=async(products,client)=>attachDisplayPhotos(await readShowroomPolicies(await attachCatalogueSharedGalleries(await attachCatalogueColourControls(await baseSarongiAvailability(products,client),()=>createStockClient({legacyServiceRole:true}),'website'),()=>createStockClient({legacyServiceRole:true}),'website'),()=>createStockClient({legacyServiceRole:true})),()=>createStockClient({legacyServiceRole:true}),'website');
const TAXONOMY_FILE = 'taxonomy/categories.json';
const BUNDLED_PATH = join(process.cwd(), 'src/data/categories.json');
const MOVE_GALLERIES_ENABLED = instoreMoveGalleriesEnabled(process.env);
const MOVE_GALLERY_CACHE_TAG = MOVE_GALLERIES_ENABLED ? '-moves-v1' : '';
const attachPreservedMoveGalleries = products => MOVE_GALLERIES_ENABLED
  ? attachInstoreMoveGalleries(products, () => createStockClient({legacyServiceRole:true})) : products;
const STOCK_SELECT = [
  'sku', 'barcode', 'title', 'original_description', 'price',
  'image_url_one', 'image_url_two', 'image_url_three', 'image_url_four',
  'stock_qty', 'available_stock', 'keep_live_when_oos', 'to_order', 'created_at',
  'units_of_issue', 'pack_description', 'min_order_qty',
  'is_new_arrival', ...(MOVE_GALLERIES_ENABLED ? ['moved_from'] : []),
  'category', 'subcategory_one', 'subcategory_two', 'subcategory_three', 'subcategory_four', 'subcategory_extra',
  'mottaro_path',
].join(', ');

// subcategory_extra is a JSON array of labels for taxonomy depth beyond
// subcategory_four (admin's api/_taxonomy-utils.js writes it the same way).
function parseSubcategoryExtra(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ── Catalogue version + warm-instance memo ────────────────────────────────
// Building the full catalogue is expensive (paginated scan of website_stock +
// a sales lookup). It is identical for every approved customer, so we key it on
// a cheap version stamp: the newest updated_at plus the row count. Every writer
// bumps updated_at — admin edits and the ERP price/stock sync both set
// `updated_at = now()` (migrations 016 / 031) — and archive/create changes the
// count, so the stamp moves whenever the catalogue actually changes.
//
// A warm lambda reuses this metadata instead of re-scanning every request.
// Current stock is read separately before every customer response; the
// metadata stamp cannot validate a previously returned stock snapshot.
const catalogueBuild = createCatalogueBuildCache();
// Safety net: even if a writer ever forgets to bump updated_at, never serve a
// memoized payload for longer than this.

// The stamp's time bucket exists because the payload is ALSO built from inputs
// (taxonomy JSON, feature flags, product_placements, product_groups,
// yearly_sales) that website_stock's updated_at does not cover — without it,
// changing one of those must eventually rebuild the metadata too. Ten minutes
// bounds those secondary changes; Positill stock never uses this cache age.
const CATALOG_MAX_STALE_MS = 10 * 60_000;

async function loadCatalogVersion(supabase) {
  const [stockResult, incomingVersion] = await Promise.all([
    supabase
      .from('website_stock')
      .select('updated_at', { count: 'exact' })
      .order('updated_at', { ascending: false, nullsFirst: false })
      .limit(1),
    loadIncomingAvailabilityVersion(supabase),
  ]);
  if (stockResult.error) throw stockResult.error;
  const newest = stockResult.data?.[0]?.updated_at || '0';
  const incomingNewest = incomingVersion.newest;
  const incomingCount = incomingVersion.count;
  const bucket = Math.floor(Date.now() / CATALOG_MAX_STALE_MS);
  return {
    stamp: `${newest}|${stockResult.count ?? 0}|${incomingNewest}|${incomingCount}|${bucket}`,
    newest,
    count: stockResult.count ?? 0,
  };
}

async function fetchAllRows(supabase, table, selectCols = '*', filter = null, maxRows = Infinity) {
  const rows = [];
  let from = 0;
  while (true) {
    const to = Math.min(from + PAGE_SIZE - 1, maxRows - 1);
    let q = supabase.from(table).select(selectCols).range(from, to);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...(data || []));
    if ((data || []).length < PAGE_SIZE || rows.length >= maxRows) break;
    from += PAGE_SIZE;
  }
  return rows;
}

function loadBundledTaxonomy() {
  try {
    return JSON.parse(readFileSync(BUNDLED_PATH, 'utf8'));
  } catch {
    return [];
  }
}

const MOTTARO_HIDDEN_FILE = 'taxonomy/mottaro-hidden.json';

async function loadHiddenMottaroIds() {
  try {
    const stored = await readSiteConfigJson(MOTTARO_HIDDEN_FILE, null);
    if (Array.isArray(stored?.ids)) return stored.ids.filter((x) => typeof x === 'string' && x);
    if (Array.isArray(stored)) return stored.filter((x) => typeof x === 'string' && x);
  } catch { /* none hidden */ }
  return [];
}

async function loadTaxonomyTree() {
  const [hidden, staffFolders] = await Promise.all([loadHiddenMottaroIds(), loadMottaroFolders()]);
  // Staff-created Motarro folders are grafted under their exact parent, the
  // same way Admin builds its tree (shared lib/mottaro-folders.mjs).
  const withMotarro = (categories) => graftMottaroFolders(injectMotarroIntoTree(categories, hidden), staffFolders, hidden);
  try {
    const stored = await readSiteConfigJson(TAXONOMY_FILE, null);
    let categories = null;
    if (Array.isArray(stored)) categories = stored;
    else if (stored?.categories && Array.isArray(stored.categories)) categories = stored.categories;
    if (categories?.length) return withMotarro(categories);
  } catch {
    // fall through to bundled
  }
  return withMotarro(loadBundledTaxonomy());
}

// Must match labelToSlug in src/lib/taxonomy.js and scripts/lib/master.mjs.
function labelToSlug(label) {
  if (label === null || label === undefined) return '';
  return String(label).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

async function loadSalesByBarcode(supabase, skuFilter = null) {
  try {
    const rows = await fetchAllRows(
      supabase,
      'products',
      'sku, yearly_sales',
      skuFilter?.length ? (q) => q.in('sku', skuFilter) : null,
    );
    const map = new Map();
    for (const row of rows) {
      const key = String(row.sku || '').trim().toUpperCase();
      if (!key) continue;
      const sales = Number(row.yearly_sales) || 0;
      map.set(key, Math.max(map.get(key) || 0, sales));
    }
    return map;
  } catch (err) {
    console.warn('products api: yearly_sales unavailable:', err.message);
    return new Map();
  }
}

// One `skus=` request is bounded so a caller cannot turn this into an
// unbounded IN(...) against the stock database. Legitimate callers (reorder,
// featured) already batch at 80.
const MAX_SKUS_PER_REQUEST = 200;

function parseSkuQuery(raw) {
  const value = Array.isArray(raw) ? raw.join(',') : String(raw || '');
  const list = value
    .split(',')
    .map((sku) => sku.trim())
    .filter(Boolean);
  if (!list.length) return null;
  return [...new Set(list)].slice(0, MAX_SKUS_PER_REQUEST);
}

function parseIdentifierQuery(raw) {
  if (!isIdentifierQuery(raw)) return null;
  const value = ballsIdentifier(String(raw))?'834':normalizeIdentifier(raw);
  if (!value || (value.length < 4 && !/^\d{3}$/.test(value)) || value.length > 64) return null;
  // Normalization and this final allowlist keep the interpolated PostgREST
  // filter strict while accepting the same labelled/separated code forms as
  // the browser.
  if (!/^[A-Z0-9]+$/.test(value)) return null;
  return value;
}

function parseBrowsePath(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  const path = value.split('/').map((segment) => segment.trim()).filter(Boolean);
  if (!path.length || path.length > 8) return null;
  if (path.some((segment) => !/^[a-z0-9_-]+$/i.test(segment))) return null;
  return path;
}

function resolveBrowseLabels(tree, path) {
  const labels = [];
  let nodes = tree || [];
  for (const segment of path || []) {
    const node = nodes.find((candidate) => candidate.id === segment);
    if (!node) return null;
    labels.push(node.label);
    nodes = node.children || [];
  }
  return labels;
}

function primaryBrowseFilter(labels) {
  const columns = ['category', 'subcategory_one', 'subcategory_two', 'subcategory_three', 'subcategory_four'];
  return (query) => labels.reduce(
    (next, label, index) => (columns[index] ? next.eq(columns[index], label) : next),
    query,
  );
}

function motarroTitleFilter(query) {
  return query.or('title.ilike.%motarro%,title.ilike.%mottaro%,title.ilike.%monttaro%');
}

function productMatchesBrowsePath(product, browsePath, labels) {
  const candidates = product.categoryPaths?.length
    ? product.categoryPaths
    : product.categoryPath?.length ? [product.categoryPath] : [];
  const resolvedPath = labels.map(labelToSlug);
  return candidates.some((candidate) => {
    if (candidate.length < browsePath.length) return false;
    return browsePath.every((segment, index) =>
      candidate[index] === segment || candidate[index] === resolvedPath[index]);
  });
}

function applyIdentifierFilter(query, identifier) {
  if (!identifier) return query;
  // Exact SKU/barcode wins. Prefix matching makes scanner fragments and a
  // partially typed supplier code useful without turning this into text search.
  return query.or(
    `sku.eq.${identifier},barcode.eq.${identifier},sku.ilike.${identifier}%,barcode.ilike.${identifier}%`,
  ).order('sku', { ascending: true });
}

export async function fetchIdentifierRows(supabase, identifier, rawIdentifier = identifier) {
  // Exact SKU/barcode is the overwhelmingly common operational lookup. Give it
  // an index-friendly query first; only pay for prefix matching when no exact
  // row exists. The previous OR mixed eq + ilike in one query, which forced
  // exact scans through the slower prefix plan too.
  // A supplier model may omit only the final numeric-suffix hyphen. Query
  // those two spellings case-insensitively, retaining collisions for ranking.
  if(identifier==='834'||ballsIdentifier(String(rawIdentifier)))return fetchAllRows(supabase,'website_stock',STOCK_SELECT,q=>q.eq('sku','8-34'),10);
  const suffix = /^([A-Z]{2,}\d{2,})(\d)$/.exec(identifier);
  const barcodeFilter = /^\d+$/.test(identifier) ? `barcode.eq.${identifier}` : `barcode.ilike.${identifier}`;
  const exactFilter = suffix
    ? `sku.ilike.${identifier},sku.ilike.${suffix[1]}-${suffix[2]},${barcodeFilter}`
    : `sku.ilike.${identifier},${barcodeFilter}`;
  const exact = await fetchAllRows(
    supabase,
    'website_stock',
    STOCK_SELECT,
    (q) => q
      .or(exactFilter)
      .order('sku', { ascending: true }),
    10,
  );
  // The storefront combines exact numeric hits with its own paginated SKU
  // prefixes. A labelled numeric lookup must never return digit neighbours.
  if (/^\d+$/.test(identifier) && /^sku:/i.test(String(rawIdentifier).trim())) return exact;
  if (exact.length) {
    const literal = String(rawIdentifier).trim().toUpperCase();
    return exact.sort((a, b) => Number(String(b.sku).toUpperCase() === literal)
      - Number(String(a.sku).toUpperCase() === literal));
  }
  return fetchAllRows(
    supabase,
    'website_stock',
    STOCK_SELECT,
    (q) => applyIdentifierFilter(q, identifier),
    10,
  );
}

function normalizeSkuKey(sku) {
  return String(sku || '').trim().toUpperCase();
}

export async function expandIdentifierAdminGroupRows(supabase, rows, groupInfo, identifier) {
  if (!groupInfo || !Array.isArray(rows) || !rows.length) return rows;

  const matchedSkus = rows.map((row) => normalizeSkuKey(row.sku)).filter(Boolean);
  const groupIds = new Set(
    matchedSkus
      .map((sku) => groupInfo.get(sku)?.groupId)
      .filter(Boolean),
  );
  const servietteGroupId = servietteBaseGroupId(identifier, groupInfo);
  if (servietteGroupId) groupIds.add(servietteGroupId);
  if (!groupIds.size) return rows;

  const memberSkus = [];
  for (const [sku, info] of groupInfo.entries()) {
    if (groupIds.has(info?.groupId)) memberSkus.push(sku);
  }
  if (!memberSkus.length) return rows;

  const existingSkus = new Set(matchedSkus);
  const missingSkus = memberSkus.filter((sku) => !existingSkus.has(sku));
  const missingBatches = [];
  for (let i = 0; i < missingSkus.length; i += MAX_SKUS_PER_REQUEST) {
    missingBatches.push(missingSkus.slice(i, i + MAX_SKUS_PER_REQUEST));
  }

  const fetchedRows = missingBatches.length
    ? (await Promise.all(missingBatches.map((batch) =>
      fetchAllRows(supabase, 'website_stock', STOCK_SELECT, (query) => query.in('sku', batch))))).flat()
    : [];

  const rowsBySku = new Map();
  for (const row of [...rows, ...fetchedRows]) {
    const sku = normalizeSkuKey(row.sku);
    if (sku && !rowsBySku.has(sku)) rowsBySku.set(sku, row);
  }

  const ordered = [];
  const seen = new Set();
  for (const sku of memberSkus) {
    const row = rowsBySku.get(sku);
    if (!row || seen.has(sku)) continue;
    ordered.push(row);
    seen.add(sku);
  }
  for (const row of rows) {
    const sku = normalizeSkuKey(row.sku);
    if (sku && seen.has(sku)) continue;
    ordered.push(row);
    if (sku) seen.add(sku);
  }
  return ordered;
}

/**
 * Adapt a stock row for the storefront.
 *
 * `placementPaths` are the product's ADDITIONAL category locations. When there
 * are none the returned object is byte-identical to before, so the payload is
 * unchanged while the feature is off.
 */
export function adapt(row, tree, salesByBarcode = new Map(), placementPaths = null, groupInfo = null, incoming = null) {
  const images = reviewedFrameStockImages(row);
  const subLabels = [
    row.subcategory_one, row.subcategory_two, row.subcategory_three, row.subcategory_four,
    ...parseSubcategoryExtra(row.subcategory_extra),
  ].filter(Boolean);
  const deptSlug = labelToSlug(row.category);
  const categoryPath = deptSlug ? [deptSlug, ...subLabels.map(labelToSlug)] : [];
  const unitsOfIssue = normalizeUnitsOfIssue(row.units_of_issue || 'EACH');
  const sellingUnit = sellingUnitDetails(unitsOfIssue);
  const base = {
    id: row.sku,
    code: row.barcode,
    barcode: row.barcode,
    websiteSku: row.sku,
    sku: row.sku,
    parentSku: row.barcode || null,
    // Variant grouping (migration 052) — null unless catalogGrouping is on AND
    // this sku is a group member. Client-side variantGroupKey collapses on it.
    ...(groupInfo ? {
      groupId: groupInfo.groupId,
      groupPrimarySku: groupInfo.groupPrimarySku,
      variantLabel: groupInfo.variantLabel,
      groupTitle: groupInfo.groupTitle,
    } : {}),
    name: row.title,
    title: row.title,
    description: row.original_description || '',
    originalDescription: row.original_description || '',
    packDescription: String(row.pack_description || '').trim(),
    unitsOfIssue,
    stockUnitConfigured: typeof row.units_of_issue === 'string' && row.units_of_issue.trim() !== '' && stockUnitComparisonKey(row.units_of_issue) !== null,
    price: customerFacingCataloguePrice(row.price),
    images,
    ...(MOVE_GALLERIES_ENABLED && row.moved_from === 'instore' ? {hasPreservedInstoreGallery:true} : {}),
    image: images[0] || '',
    secondaryImage: images[1] || '',
    stockQty: Number(row.stock_qty) || 0,
    stockOnHand: Number(row.available_stock ?? row.stock_qty) || 0,
    colour: '',
    category: deptSlug,
    categoryLabel: row.category,
    categoryPath,
    subcategoryLabels: subLabels,
    tags: [],
    badges: [],
    // Honour the admin's "Add to New Arrivals" flag so the storefront's New
    // Stock collection reflects what the admin curated (source of truth).
    isNew: isNewShowroomArrival(row),
    isSpecial: false,
    isArchived: false,
    sortOrder: 0,
    minQty: Math.max(1, Math.min(9999, Math.floor(Number(row.min_order_qty) || 1))),
    casePack: sellingUnit.label,
    sellingUnit,
    marginCue: '',
    leadTime: '',
    tradeNote: '',
    inStock: (Number(row.available_stock ?? row.stock_qty) || 0) > 0,
    keepLiveWhenOos: !!row.keep_live_when_oos,
    // "To order" is what makes a zero-stock product ORDERABLE (with a lead-time
    // disclaimer). keep_live_when_oos only keeps it VISIBLE (shown out-of-stock).
    toOrder: !!row.to_order,
    orderableWhenOutOfStock: !!row.to_order,
    availability: availabilityForRow(row, incoming),
    yearlySales: salesByBarcode.get(String(row.barcode || '').trim().toUpperCase()) || 0,
    createdAt: row.created_at,
    supplier: '',
  };
  const enriched = enrichMotarroCategoryFields(base, row, tree, categoryPath);
  const extras = Array.isArray(placementPaths) ? placementPaths : [];
  if (!extras.length) return enriched;

  // productMatchesNavPath already tests every entry in categoryPaths, so
  // appending placements is all the storefront needs to list the product under
  // each one. Merge rather than replace: Mottaro owns a second path here too.
  return {
    ...enriched,
    categoryPaths: mergeCategoryPaths(categoryPath, [...(enriched.categoryPaths || []), ...extras]),
    placementPaths: extras,
  };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const access = await requireApprovedCustomer(req, res);
  if (!access) return;

  try {
    const schoolCollection = parseSchoolCatalogueQuery(req.query || {});
    if (schoolCollection) requireSchoolCataloguePolicy();
    const exactSku = req.query?.exactSku === undefined ? null : literalSkuCandidate(req.query.exactSku);
    if (req.query?.exactSku !== undefined && !exactSku) return res.status(200).json([]);
    const skuPrefix = req.query?.skuPrefix === undefined ? null : String(req.query.skuPrefix);
    if (req.query?.skuPrefix !== undefined && !/^\d{3,9}$/.test(skuPrefix)) return res.status(200).json([]);
    const requestedSkus = exactSku ? [exactSku] : parseSkuQuery(req.query?.skus);
    const rawIdentifier = requestedSkus ? null : req.query?.identifier;
    const identifier = requestedSkus ? null : parseIdentifierQuery(rawIdentifier);
    // A malformed identifier request must fail closed. Falling through here
    // used to return the entire protected catalogue to an exact-code caller.
    if (!requestedSkus && rawIdentifier !== undefined && !identifier) return res.status(200).json([]);
    const browsePath = requestedSkus || identifier ? null : parseBrowsePath(req.query?.browsePath);
    const supabase = createStockClient();
    const schoolResponse = products => refreshSchoolCatalogue(products, {
      prepare: async rows => attachBallsProducts(await applyFloralLiveStock(rows), {client:()=>createStockClient({legacyServiceRole:true})}),
      finish: rows => withSarongiAvailability(rows, supabase),
    });

    // This response is per-customer authorized, so it must never be stored by a
    // SHARED cache (Vercel's CDN keys on URL, not on the Authorization header —
    // an s-maxage here could hand the protected catalogue to an unauthenticated
    // request). Private + revalidate keeps it in the user's own browser cache
    // only. Stock is now observed separately on every authorized request, so
    // a metadata ETag cannot authorize304 or a persistent stock snapshot.
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Vary', 'Authorization');

    // A department click should not wait for the entire protected catalogue.
    // Resolve only that branch from website_stock, plus products explicitly
    // placed into it. This keeps first-order navigation fast while preserving
    // the same live taxonomy and multi-placement rules as the full catalogue.
    if (browsePath) {
      const [tree, placements, existingGroupInfo] = await Promise.all([
        loadTaxonomyTree(),
        loadPlacementMapIfEnabled(supabase),
        loadGroupInfoMapIfEnabled(supabase),
      ]);
      const groupInfo = withClayGroup(withTasselGroup(withServietteColourGroup(withChristmasPenGroup(existingGroupInfo))));
      const labels = resolveBrowseLabels(tree, browsePath);
      if (!labels) return res.status(200).json([]);

      const placedSkus = [...skusMatchingBrowsePath(placements, browsePath)];
      const placedBatches = [];
      for (let i = 0; i < placedSkus.length; i += MAX_SKUS_PER_REQUEST) {
        placedBatches.push(placedSkus.slice(i, i + MAX_SKUS_PER_REQUEST));
      }

      // Motarro is a brand tree, not a category column: no product's own
      // category says "Motarro", so the primary filter would find nothing.
      // Fetch Motarro-titled rows instead; productMatchesBrowsePath then keeps
      // only those whose Motarro path (or extra placement) is under this folder.
      const motarroBrowse = isMotarroBrowsePath(browsePath);
      const [primaryRows, ...placedRows] = await Promise.all([
        fetchAllRows(supabase, 'website_stock', STOCK_SELECT, motarroBrowse ? motarroTitleFilter : primaryBrowseFilter(labels))
          .then((found) => (motarroBrowse ? found.filter(isMotarroProduct) : found)),
        ...placedBatches.map((batch) =>
          fetchAllRows(supabase, 'website_stock', STOCK_SELECT, (query) => query.in('sku', batch))),
      ]);
      const rowMap = new Map();
      for (const row of [primaryRows, ...placedRows].flat()) {
        const key = String(row.sku || '').trim();
        if (key && !rowMap.has(key)) rowMap.set(key, row);
      }
      const rows = [...rowMap.values()];
      const [salesByBarcode, incomingBySku] = await Promise.all([
        loadSalesByBarcode(supabase, rows.map((row) => row.sku).filter(Boolean)),
        loadIncomingAvailabilityMap(supabase, rows.map((row) => row.sku).filter(Boolean)),
      ]);
      const products = rows
        .filter(isSafeStorefrontProduct)
        .map((row) => adapt(
          row,
          tree,
          salesByBarcode,
          placements ? (placements.get(row.sku) || []) : null,
          groupInfo ? (groupInfo.get(row.sku) || null) : null,
          incomingBySku.get(row.sku) || null,
        ))
        .filter((product) => productMatchesBrowsePath(product, browsePath, labels));

      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Type', 'application/json');
      return res.status(200).json(attachSchoolCollectionPolicy(await withSarongiAvailability(await refreshCatalogueStock(await attachBallsProducts(await applyFloralLiveStock(await attachPreservedMoveGalleries(await attachArchivePublicationGalleries(products,()=>createStockClient({legacyServiceRole:true}),'website'))),{client:()=>createStockClient({legacyServiceRole:true})})), supabase)));
    }

    // Full-catalogue request: the expensive path, and the one worth versioning.
    const isFullCatalog = !requestedSkus?.length && !identifier && !skuPrefix;
    let version = null;
    if (isFullCatalog) {
      // Defensive: the version stamp is an OPTIMISATION. If it can't be read we
      // must still serve the catalogue — degrade to the previous always-rebuild
      // behaviour rather than failing the request.
      try {
        version = await loadCatalogVersion(supabase);
      } catch (err) {
        console.warn('products api: catalogue version unavailable, serving uncached:', err?.message || err);
        version = null;
      }
    }
    if (isFullCatalog && version) {
      const baseEtag = `W/"cat-${version.stamp}-christmas-pens-serviettes-galleries-floral-live-tassel-clay-variants-v6${MOVE_GALLERY_CACHE_TAG}"`;
      const etag = `W/"cat-${version.stamp}-christmas-pens-serviettes-galleries-floral-live-tassel-clay-variants-v6${MOVE_GALLERY_CACHE_TAG}-${Math.floor(Date.now() / FLORAL_REFRESH_MS)}"`;
      res.setHeader('ETag', etag);
      // Freshness signal: how old the newest catalogue row is, so staleness
      // (e.g. a stalled ERP sync) is observable rather than silent.
      if (version.newest && version.newest !== '0') {
        res.setHeader('X-Catalog-As-Of', String(version.newest));
        const ageMs = Date.now() - new Date(version.newest).getTime();
        if (Number.isFinite(ageMs) && ageMs > 6 * 60 * 60 * 1000) {
          console.warn(`products api: catalogue stale — newest updated_at is ${Math.round(ageMs / 60000)} min old (ERP sync may be down)`);
        }
      }

      // Website metadata can stay memoized, but its version does not prove
      // current Positill balances. Never answer304 before observing stock.
      const cached = catalogueBuild.peek(baseEtag);
      if (cached) {
        res.setHeader('Content-Type', 'application/json');
        if (schoolCollection) return res.status(200).json(await schoolResponse(cached));
        return res.status(200).json(attachSchoolCollectionPolicy(await withSarongiAvailability(await refreshCatalogueStock(await attachBallsProducts(await applyFloralLiveStock(cached),{client:()=>createStockClient({legacyServiceRole:true})})), supabase)));
      }
    }

    const buildProducts = async () => {
      const [initialRows, tree, initialSalesByBarcode, placements, existingGroupInfo, incomingBySku] = await Promise.all([
        skuPrefix
          ? Promise.all([
            fetchAllRows(supabase, 'website_stock', STOCK_SELECT,
              q => q.filter('sku', 'match', numericSkuPattern(skuPrefix)).order('sku', { ascending: true })),
            fetchAllRows(supabase, 'website_stock', STOCK_SELECT,
              q => q.filter('barcode', 'match', numericSkuPattern(skuPrefix, true)).order('sku', { ascending: true })),
          ]).then(batches => [...new Map(batches.flat().map(row => [row.sku, row])).values()])
          : identifier
          ? fetchIdentifierRows(supabase, identifier, rawIdentifier)
          : fetchAllRows(
            supabase,
            'website_stock',
            STOCK_SELECT,
            requestedSkus?.length ? (q) => q.in('sku', requestedSkus) : null,
          ),
        loadTaxonomyTree(),
        // A direct code lookup should stay direct: only fetch sales for the
        // returned codes instead of scanning the entire sales catalogue.
        loadSalesByBarcode(supabase, requestedSkus || (identifier ? [identifier] : skuPrefix ? [skuPrefix] : null)),
        // null when the feature is off — no extra query, payload unchanged.
        loadPlacementMapIfEnabled(supabase),
        loadGroupInfoMapIfEnabled(supabase),
        loadIncomingAvailabilityMap(supabase),
      ]);
      const groupInfo = withClayGroup(withTasselGroup(withServietteColourGroup(withChristmasPenGroup(existingGroupInfo))));
      let rows = initialRows;
      let salesByBarcode = initialSalesByBarcode;
      if (identifier && groupInfo) {
        rows = await expandIdentifierAdminGroupRows(supabase, rows, groupInfo, identifier);
        if (rows.length !== initialRows.length) {
          salesByBarcode = await loadSalesByBarcode(supabase, rows.map((row) => row.sku).filter(Boolean));
        }
      }
      const products = rows
        // Defence in depth: invalid catalogue rows must never reach a customer,
        // even if an importer, manual edit, or future sync leaves one live.
        .filter(isSafeStorefrontProduct)
        .map((row) => adapt(
          row,
          tree,
          salesByBarcode,
          placements ? (placements.get(row.sku) || []) : null,
          groupInfo ? (groupInfo.get(row.sku) || null) : null,
          incomingBySku.get(row.sku) || null,
        ))
        // A product filed ONLY via a placement has no primary category label, so
        // it must survive this filter or multi-placement would silently drop it.
        .filter((p) => p.category
          || (p.isMultiCategory && p.alternateCategoryPath?.length)
          || p.placementPaths?.length);

      return attachPreservedMoveGalleries(await attachArchivePublicationGalleries(products,()=>createStockClient({legacyServiceRole:true}),'website'));
    };
    const products = isFullCatalog && version
      ? await catalogueBuild.get(`W/"cat-${version.stamp}-christmas-pens-serviettes-galleries-floral-live-tassel-clay-variants-v6${MOVE_GALLERY_CACHE_TAG}"`, buildProducts)
      : await buildProducts();
    res.setHeader('Content-Type', 'application/json');
    if (schoolCollection) return res.status(200).json(await schoolResponse(products));
    return res.status(200).json(attachSchoolCollectionPolicy(await withSarongiAvailability(await refreshCatalogueStock(await attachBallsProducts(await applyFloralLiveStock(products),{client:()=>createStockClient({legacyServiceRole:true})})), supabase)));
  } catch (err) {
    console.error('products api error:', err);
    return res.status(err.code === 'INVALID_SCHOOL_SCOPE' ? 400 : ['CATALOGUE_BUSY', 'SCHOOL_COLLECTION_UNAVAILABLE'].includes(err.code) ? 503 : 500).json({ error: err.message || 'Failed to fetch products' });
  }
}

