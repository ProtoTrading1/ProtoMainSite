import { createHash, randomUUID } from 'node:crypto';
import { compareInstoreSearch, discoveryGroup, instoreSearchTokens, prepareInstoreSearch, searchTermSets, searchTerms } from '../lib/instore-discovery.mjs';
import { letterSkuKey, isIdentifierQuery, numericSkuPrefix, literalSkuCandidate } from '../src/lib/identifierNormalize.js';
import { readCompleteRows } from './_complete-rows.js';
import { REVIEWED_OPTION_SKUS } from '../lib/instore-option-search.mjs';
import { parseSearchQuery } from '../lib/search-language.mjs';
import { needsStoneSearchCandidates } from '../lib/stone-search.mjs';
import { searchCandidatePattern, literalSearchTitle } from '../lib/search-normalization.mjs';

// The stored Instore read model (migration 070, stock project). It holds the
// products that already passed the image, price, stock and duplicate gates, so
// a customer request reads one page instead of rebuilding the whole collection
// from the Positill-backed source index. It is a cache of that decision: it is
// only served while it is fresh and was built under the Instore image and
// listing controls currently in force, and checkout still verifies every line
// against the live index and the stock bridge.
const DEFAULT_CATALOGUE_TTL_MS = 150_000;
const MAX_CATALOGUE_TTL_MS = 3_600_000;
const REFRESH_LEASE_SECONDS = 180;
const STAGE_CHUNK_SIZE = 1000;

export function catalogueTtlMs() {
  const raw = String(process.env.INSTORE_CATALOGUE_TTL_MS ?? '').trim();
  if (!raw) return DEFAULT_CATALOGUE_TTL_MS;
  const parsed = Number.parseInt(raw, 10);
  // A misconfigured value must not quietly widen how old a served collection
  // may be; only an explicit, in-range setting is honoured.
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_CATALOGUE_TTL_MS;
  return Math.min(parsed, MAX_CATALOGUE_TTL_MS);
}

function hidden(controls) {
  return [...(controls instanceof Map ? controls : new Map())]
    .filter(([, status]) => String(status || '').trim() === 'hidden')
    .map(([sku]) => String(sku || '').trim().toUpperCase())
    .sort();
}

// Bind snapshots to hiding controls and the reviewed metadata generation.
// A stored 'visible' control alone must not force a needless rebuild.
export function validContentGeneration(value) { return typeof value==='string'&&/^(0|[1-9][0-9]{0,17})$/.test(value); }

export function controlsFingerprint(imageControls, listingControls, contentGeneration) {
  if(contentGeneration!==undefined&&!validContentGeneration(contentGeneration))throw Error('Instore content generation unavailable');
  return createHash('sha256')
    .update(JSON.stringify({ supplierVisibility:'excel-or-live-20261203', image: hidden(imageControls), listing: hidden(listingControls), ...(contentGeneration===undefined?{}:{contentGeneration}) }))
    .digest('hex');
}

export function rowsFingerprint(rows) {
  const digest = createHash('sha256');
  for (const row of rows || []) {
    digest.update(`${row.sku}\u0000${row.sort_index}\u0000${row.discovery_group}\u0000${row.search_tokens}\u0000${JSON.stringify(row.payload)}\u0001`);
  }
  return digest.digest('hex');
}

// Space-padded so a stored token list can answer the matcher's prefix rule:
// token.startsWith(term) is ' bracelet wooden ' LIKE '% wood%'.
export function catalogueSearchTokens(product) {
  return ` ${[...new Set(instoreSearchTokens(product))].join(' ')} `;
}

// Safe by construction: a search term is normalised to [a-z0-9] words, so it
// can never carry a LIKE wildcard or escape character.
export function catalogueSearchPatterns(query) {
  return [...new Set(searchTerms(query))].map((term) => `% ${term}%`);
}

export function catalogueSearchPatternSets(query) {
  const sets = searchTermSets(query, { preserveCounts: true });
  const patterns = sets.map(terms => [...new Set(terms.map(searchCandidatePattern))]);
  return [...new Map(patterns.map(set => [set.join('|'), set])).values()];
}

// sort_index is the default (no search term) customer ordering, so the
// database can order and page the landing and category views itself. The rows
// themselves stay in the caller's order, which is the SKU order the live read
// produces and the order the ?catalogue=1 payload has always used.
export function buildCatalogueRows(products) {
  const ordered = [...(products || [])].sort((left, right) => compareInstoreSearch(left, right, ''));
  const sortIndexBySku = new Map(ordered.map((product, index) => [product.sku, index]));
  return (products || []).map((product) => ({
    sku: product.sku,
    sort_index: sortIndexBySku.get(product.sku),
    discovery_group: discoveryGroup(product),
    search_tokens: catalogueSearchTokens(product),
    payload: product,
  }));
}

export function catalogueSnapshotIsFresh(state, fingerprint, ttlMs, now = Date.now()) {
  if (ttlMs <= 0 || !state || !state.refreshed_at || !Array.isArray(state.tiles)) return false;
  if (!Number.isInteger(state.product_count) || state.product_count <= 0) return false;
  if (String(state.controls_fingerprint || '') !== fingerprint) return false;
  const age = now - Date.parse(state.refreshed_at);
  // A negative age is database/function clock skew, not a future snapshot.
  return Number.isFinite(age) && age <= ttlMs;
}

export async function readCatalogueState(client) {
  const { data, error } = await client
    .from('instore_catalogue_state')
    .select('refreshed_at, refreshing_at, product_count, controls_fingerprint, payload_fingerprint, tiles')
    .eq('id', true)
    .maybeSingle();
  if (error) throw new Error(`Instore catalogue state unavailable: ${error.message || 'query failed'}`);
  return data || null;
}

function hiddenControlMap(skus) {
  return new Map((Array.isArray(skus) ? skus : [])
    .map((sku) => [String(sku || '').trim().toUpperCase(), 'hidden']));
}

/**
 * The whole answer for a landing or category page in one database round trip:
 * the snapshot's freshness and tiles, the current hidden controls, the total,
 * and the page of products. The caller still compares the controls against the
 * fingerprint the snapshot was built under, exactly as it does when it reads
 * the control tables itself, so a superseded snapshot is still refused.
 */
export async function readCatalogueView(client, { category = '', from = 0, pageSize = 60, contentGeneration } = {}) {
  const { data, error } = await client.rpc('instore_catalogue_view', {
    p_category: category, p_from: from, p_limit: pageSize,
  });
  if (error) throw new Error(`Instore catalogue view unavailable: ${error.message || 'rpc failed'}`);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Instore catalogue view was empty');
  const total = Number(data.total);
  if (!Number.isInteger(total) || total < 0) throw new Error('Instore catalogue view returned no total');
  return {
    state: {
      refreshed_at: data.refreshed_at,
      product_count: Number(data.product_count),
      controls_fingerprint: String(data.controls_fingerprint || ''),
      tiles: Array.isArray(data.tiles) ? data.tiles : null,
    },
    fingerprint: controlsFingerprint(
      hiddenControlMap(data.hidden_image_skus),
      hiddenControlMap(data.hidden_listing_skus), contentGeneration,
    ),
    total,
    products: Array.isArray(data.products) ? data.products : [],
  };
}

// The landing page and a category view are the stored order, so the database
// applies the paging and the count.
export async function readCatalogueOrderedPage(client, { category = '', from = 0, pageSize = 60 } = {}) {
  let request = client.from('instore_catalogue').select('payload', { count: 'exact' });
  if (category) request = request.eq('discovery_group', category);
  const { data, error, count } = await request
    .order('sort_index', { ascending: true })
    .range(from, from + pageSize - 1);
  if (error) throw new Error(`Instore catalogue page unavailable: ${error.message || 'query failed'}`);
  if (!Array.isArray(data) || !Number.isInteger(count)) throw new Error('Instore catalogue page was incomplete');
  return { products: data.map((row) => row.payload), total: count };
}

// A search keeps its ranking in the application, so the wording of a result
// list never changes. The database only narrows the collection to the stored
// token matches first, in SKU order, which is the order the live read produced
// and therefore the order equal-scoring products have always tied in.
export async function readCatalogueSearchCandidates(client, { query, category = '' } = {}) {
  const literal = literalSkuCandidate(query);
  if (literal) {
    const rows = await readCompleteRows(() => {
      let request = client.from('instore_catalogue').select('sku, payload', { count: 'exact' }).eq('sku', literal);
      if (category) request = request.eq('discovery_group', category);
      return request;
    });
    if (rows.length) return rows.map(row => row.payload);
  }
  if (letterSkuKey(query) || isIdentifierQuery(query) || numericSkuPrefix(query)) {
    // Old stored tokens split separators in codes/barcodes. Read the existing
    // eligible snapshot for exact identifiers so its punctuation cannot hide
    // an exact match. No source/stock/visibility gates are bypassed or rebuilt.
    const rows = await readCompleteRows(() => {
      let request = client.from('instore_catalogue').select('sku, payload', { count: 'exact' });
      if (category) request = request.eq('discovery_group', category);
      return request;
    });
    const eligible = rows.map(row => row.payload);
    return eligible.filter(prepareInstoreSearch(query, eligible).matches);
  }
  const patternSets = catalogueSearchPatternSets(query);
  const readPatterns = (patterns) => readCompleteRows(() => {
      let request = client.from('instore_catalogue').select('sku, payload', { count: 'exact' });
      if (category) request = request.eq('discovery_group', category);
      for (const pattern of patterns) request = request.like('search_tokens', pattern);
      return request;
    });
  const resultSets = await Promise.all(patternSets.map(readPatterns));
  const products = new Map();
  for (const rows of resultSets) {
    for (const row of rows) products.set(String(row.sku || row.payload?.sku || ''), row.payload);
  }
  // The live matcher safely tolerates one edit in a six-letter word. If the
  // exact stored-token prefilter found nothing, retry with that one long word
  // omitted so the live matcher can make the final decision. A one-word typo
  // needs the complete (still eligibility-filtered) snapshot. This fallback
  // only runs after a zero-candidate read, never on a successful search.
  const hasFinalMatch = products.size > 0
    && [...products.values()].some(prepareInstoreSearch(query, [...products.values()]).matches);
  if (!hasFinalMatch && patternSets.length === 1) {
    const terms = searchTermSets(query)[0] || [];
    const typoTerms = terms.filter((term) => /^[a-z]{5,}$/.test(term)
      || /^[bcdfghjklmnpqrstvwxyz]{4}$/.test(term));
    for (const typoTerm of typoTerms) {
      const remaining = terms.filter((term) => term !== typoTerm);
      const rows = remaining.length
        ? await readPatterns(remaining.map((term) => `% ${term}%`))
        : await readCompleteRows(() => {
          let request = client.from('instore_catalogue').select('sku, payload', { count: 'exact' });
          if (category) request = request.eq('discovery_group', category);
          return request;
        });
      for (const row of rows) products.set(String(row.sku || row.payload?.sku || ''), row.payload);
    }
  }
  // A partial literal result must not hide material-only stone descriptions.
  // Read only the existing eligible snapshot: no index/source rows are added,
  // and the normal matcher still enforces the query's material/size constraints.
  if (needsStoneSearchCandidates(query)) {
    const supplements = await Promise.all([
      ['sku', '86130%'], ['sku', '86131%'], ['search_tokens', '%preciou%'], ['search_tokens', '% synthetic%'],
    ].map(([column, pattern]) => readCompleteRows(() => {
      let request = client.from('instore_catalogue').select('sku, payload', { count: 'exact' })
        .like(column, pattern);
      if (category) request = request.eq('discovery_group', category);
      return request;
    })));
    for (const rows of supplements) {
      for (const row of rows) products.set(String(row.sku || row.payload?.sku || ''), row.payload);
    }
  }
  // Old snapshots predate option-label tokens. Supplement only already-eligible
  // rows, after the normal typo fallback so unrelated gallery rows cannot
  // suppress it. Never reconstruct source products or bypass category gates.
  if (parseSearchQuery(query).colours?.length) {
    const rows = await readCompleteRows(() => {
      let request = client.from('instore_catalogue').select('sku, payload', { count: 'exact' })
        .in('sku', REVIEWED_OPTION_SKUS);
      if (category) request = request.eq('discovery_group', category);
      return request;
    });
    for (const row of rows) products.set(String(row.sku || row.payload?.sku || ''), row.payload);
  }
  // Copied catalogue titles can contain words such as "available" that the
  // intent parser treats as filters. Include literal title rows before ranking.
  const titleQuery = String(query || '').trim();
  if (titleQuery.includes('|') && literalSearchTitle(titleQuery).length <= 400) {
    const titles = [...new Set([titleQuery, titleQuery.toUpperCase()])];
    const rows = await readCompleteRows(() => {
      let request = client.from('instore_catalogue').select('sku, payload', { count: 'exact' })
        .in('payload->>title', titles);
      if (category) request = request.eq('discovery_group', category);
      return request;
    });
    for (const row of rows) products.set(String(row.sku || row.payload?.sku || ''), row.payload);
  }
  return [...products.values()];
}

export async function readCatalogueProducts(client) {
  const rows = await readCompleteRows(() => client.from('instore_catalogue').select('sku, payload', { count: 'exact' }));
  return rows.map((row) => row.payload);
}

// Only rows already admitted to the eligible snapshot may gain website text.
// Supplement edited search terms without scanning the complete catalogue or
// reconstructing a product from an override row.
export async function readCatalogueContentCandidates(client, skus) {
  const products=[];
  for(let start=0;start<skus.length;start+=200){
    const selected=skus.slice(start,start+200);
    const rows=await readCompleteRows(()=>client.from('instore_catalogue').select('sku,payload',{count:'exact'}).in('sku',selected));
    products.push(...rows.map(row=>row.payload));
  }
  return products;
}

export async function claimCatalogueRefresh(client, { staleBeforeMs = 0 } = {}) {
  const { data, error } = await client.rpc('instore_catalogue_claim_refresh', {
    p_stale_before: new Date(Date.now() - Math.max(0, staleBeforeMs)).toISOString(),
    p_lease_seconds: REFRESH_LEASE_SECONDS,
  });
  // Snapshot bookkeeping must never decide whether a customer sees products.
  if (error) {
    console.error('instore catalogue claim failed:', error.message || error);
    return false;
  }
  return data === true;
}

export async function releaseCatalogueRefresh(client, message) {
  const { error } = await client.rpc('instore_catalogue_release_refresh', {
    p_error: String(message || '').slice(0, 500) || null,
  });
  if (error) console.error('instore catalogue release failed:', error.message || error);
}

export async function writeCatalogueSnapshot(client, { products, tiles, imageControls, listingControls, contentGeneration }) {
  const fingerprint=controlsFingerprint(imageControls,listingControls,contentGeneration);
  const rows = buildCatalogueRows(products);
  if (!rows.length) throw new Error('Instore catalogue refresh produced no products');
  const batch = randomUUID();
  for (let start = 0; start < rows.length; start += STAGE_CHUNK_SIZE) {
    const { error } = await client.rpc('instore_catalogue_stage', {
      p_batch: batch,
      p_rows: rows.slice(start, start + STAGE_CHUNK_SIZE),
    });
    if (error) throw new Error(`Instore catalogue staging failed: ${error.message || 'staging rejected'}`);
  }
  const { data, error } = await client.rpc('instore_catalogue_commit', {
    p_batch: batch,
    p_tiles: tiles || [],
    p_controls_fingerprint: fingerprint,
    p_payload_fingerprint: rowsFingerprint(rows),
    p_expected_count: rows.length,
  });
  if (error) throw new Error(`Instore catalogue commit failed: ${error.message || 'commit rejected'}`);
  return { productCount: rows.length, state: data };
}

