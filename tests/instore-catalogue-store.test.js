import test from 'node:test';
import assert from 'node:assert/strict';
import { compareInstoreSearch, discoveryGroup, discoveryTiles, instoreSearchTokens, matchesInstoreSearch } from '../lib/instore-discovery.mjs';
import {
  buildCatalogueRows, catalogueSearchPatterns, catalogueSearchPatternSets, catalogueSearchTokens, catalogueSnapshotIsFresh,
  catalogueTtlMs, controlsFingerprint, readCatalogueOrderedPage, readCatalogueSearchCandidates, readCatalogueView, writeCatalogueSnapshot,
} from '../api/_instore-catalogue.js';
import { instorePage } from '../lib/instore-page.mjs';
import { loadLiveInstoreCatalogue, serveStoredCatalogue } from '../api/extended-range.js';

const PAGE_SIZE = 24;

test('reviewed sleeve terms supplement only existing eligible snapshots under the same category', async () => {
  const products = [10, 100].map(count => ({ sku: `MQ005-${count}`, title: `MOTARRO LOOSES SLEAVES - ${count} PAGES` }));
  const rows = products.map(payload => ({ sku: payload.sku, payload, discovery_group: 'Stationery & art', search_tokens: ' motarro looses sleaves pages ' }));
  const client = stubStockClient({ instore_catalogue: rows });
  for (const query of ['clear sleeves', 'plastic sleeves']) {
    const candidates = await readCatalogueSearchCandidates(client, { query, category: 'Stationery & art' });
    assert.deepEqual(candidates.filter(p => matchesInstoreSearch(p, query)).map(p => p.sku), products.map(p => p.sku));
    assert.deepEqual(await readCatalogueSearchCandidates(client, { query, category: 'Soft toys' }), []);
    assert.deepEqual(await readCatalogueSearchCandidates(stubStockClient({ instore_catalogue: [] }), { query }), []);
  }
  const reused = stubStockClient({ instore_catalogue: [{ ...rows[0], payload: { sku: products[0].sku, title: 'RED COTTON SLEEVES' } }] });
  const candidates = await readCatalogueSearchCandidates(reused, { query: 'clear sleeves' });
  assert.deepEqual(candidates.filter(p => matchesInstoreSearch(p, 'clear sleeves')), []);
});

test('new compound and abbreviation searches cover old and fresh eligible snapshot spellings together', async () => {
  const examples = [
    ['ear rings', 'METAL E/RING CLIP ON', 'EARRINGS', ' metal e ring clip on ', ' earring '],
    ['stainless steel', 'CHEESE SHAVER S/STEEL', 'STAINLESS STEEL FORK', ' cheese shaver s steel ', ' stainless steel fork '],
    ['make up brushes', 'MAKE UP BRUSH', 'MAKEUP BRUSH', ' make up brush ', ' makeup brush '],
    ['giftbags', 'GIFTBAG FEATHER', 'GIFT BAG FLOWER', ' giftbag feather ', ' gift bag flower '],
    ['ear phones', 'EARPHONES', 'EAR PHONES', ' earphone ', ' ear phone '],
    ['blue tooth', 'BLUE TOOTH SPEAKER', 'BLUETOOTH EARPHONES', ' blue tooth speaker ', ' bluetooth earphone '],
    ['pencilcase', 'PENCILCASE', 'PENCIL CASE', ' pencilcase ', ' pencil case '],
  ];
  for (const [query, oldTitle, freshTitle, oldTokens, freshTokens] of examples) {
    const payloads = [oldTitle, freshTitle].map((title, i) => ({ sku: `CACHE-${i}`, title }));
    const client = stubStockClient({ instore_catalogue: payloads.map((payload, i) => ({
      sku: payload.sku, payload, discovery_group: 'Eligible category', search_tokens: i ? freshTokens : oldTokens,
    })) });
    const candidates = await readCatalogueSearchCandidates(client, { query });
    assert.deepEqual(candidates.filter(p => matchesInstoreSearch(p, query)).map(p => p.sku).sort(), ['CACHE-0', 'CACHE-1'], query);
    assert.deepEqual(await readCatalogueSearchCandidates(client, { query, category: 'Wrong category' }), []);
  }
});

test('stored capacity and dimension-only requests use the same structured interpretation as the live collection', async () => {
  const rows = ['GLASS JAR 1L', 'GLASS JAR 500ML', 'CANVAS 20×30CM', 'CANVAS 20×40CM'].map((title, i) => ({
    ...sourceRows(1)[0], sku: `MEASURE-${i}`, title, original_description: title, available_stock: 30,
  }));
  const { client } = await seededClient({ rows });
  for (const [query, sku] of [['1000ml', 'MEASURE-0'], ['jar 100cl', 'MEASURE-0'], ['20cm x 30cm', 'MEASURE-2']]) {
    const stored = await serveStoredCatalogue(client, { query, category: '', page: 1, from: 0, includeCatalogue: false });
    assert.ok(stored.body, query);
    assert.deepEqual(stored.body.products.map(p => p.sku), [sku], query);
  }
});

test('stone search supplements old eligible snapshots even when literal matches already exist', async () => {
  const products = [
    { sku: '8613000635', title: 'S/PRECIOUS STONES 2mm', tokens: ' s preciou stone 2mm ' },
    { sku: '8613000179', title: 'S/PRECIOUS CHIPS AMETHYST 5*8mm', tokens: ' s preciou chip amethyst 5 8mm ' },
    { sku: '8613100165', title: 'HOWLITE STARFISH 15mm', tokens: ' howlite starfish 15mm ' },
    { sku: 'OTHER', title: 'NOTEBOOK', tokens: ' notebook ' },
  ];
  const client = stubStockClient({ instore_catalogue: products.map(p => ({
    sku: p.sku, payload: { sku: p.sku, title: p.title },
    discovery_group: 'Beads & jewellery making', search_tokens: p.tokens,
  })) });
  const candidates = await readCatalogueSearchCandidates(client, { query: 'stones' });
  assert.deepEqual(candidates.filter(p => matchesInstoreSearch(p, 'stones')).map(p => p.sku).sort(), products.slice(0, 3).map(p => p.sku).sort());
  const amethyst = await readCatalogueSearchCandidates(client, { query: 'amethyst stones' });
  assert.deepEqual(amethyst.filter(p => matchesInstoreSearch(p, 'amethyst stones')).map(p => p.sku), ['8613000179']);
  assert.deepEqual(await readCatalogueSearchCandidates(client, { query: 'stones', category: 'Soft toys' }), []);
  assert.deepEqual(await readCatalogueSearchCandidates(stubStockClient({ instore_catalogue: [] }), { query: 'stones' }), [], 'never reads the source index to manufacture missing listings');
});

test('stored catalogue returns eligible three-letter SKU prefix matches', async () => {
  const products = [{ sku: 'KBRA3006', title: 'BRACELET' }, { sku: 'KNEC3006', title: 'NECKLACE' }];
  const client = stubStockClient({ instore_catalogue: products.map(payload => ({
    sku: payload.sku, payload, discovery_group: 'Bracelets', search_tokens: catalogueSearchTokens(payload),
  })) });
  const candidates = await readCatalogueSearchCandidates(client, { query: 'KBR' });
  assert.deepEqual(candidates.filter(p => matchesInstoreSearch(p, 'KBR')).map(p => p.sku), ['KBRA3006']);
  assert.deepEqual(await readCatalogueSearchCandidates(client, { query: 'KBR', category: 'Soft toys' }), []);
});

test('colour searches include eligible old snapshot rows without broadening category or inventory', async () => {
  const { SARONGI_GALLERIES } = await import('../lib/sarongi-instore-gallery-data.mjs');
  const payload = { sku: 'KBRA3014', title: 'BRACELET DRAWSTRING 4PC', isExtendedRange: true,
    image: `https://www.proto.co.za${SARONGI_GALLERIES.KBRA3014[0].path}` };
  const client = stubStockClient({ instore_catalogue: [{ sku: payload.sku, payload,
    discovery_group: 'Bracelets', search_tokens: ' bracelet drawstring 4pc kbra3014 ' }] });
  const rows = await readCatalogueSearchCandidates(client, { query: 'purple drawstring bracelet' });
  assert.deepEqual(rows.filter(p => matchesInstoreSearch(p, 'purple drawstring bracelet')).map(p => p.sku), ['KBRA3014']);
  assert.deepEqual(await readCatalogueSearchCandidates(client, { query: 'purple bracelet', category: 'Soft toys' }), []);
  assert.deepEqual(await readCatalogueSearchCandidates(stubStockClient({ instore_catalogue: [] }), { query: 'purple bracelet' }), []);
  const ordinary = { sku: 'OTHER', title: 'PURPLE NOTEBOOK', isExtendedRange: true };
  const mixed = stubStockClient({ instore_catalogue: [
    { sku: payload.sku, payload, discovery_group: 'Bracelets', search_tokens: ' bracelet drawstring 4pc kbra3014 ' },
    { sku: ordinary.sku, payload: ordinary, discovery_group: 'Stationery & art', search_tokens: ' purple notebook other ' },
  ] });
  const typo = await readCatalogueSearchCandidates(mixed, { query: 'purple notebok' });
  assert.deepEqual(typo.filter(p => matchesInstoreSearch(p, 'purple notebok')).map(p => p.sku), ['OTHER']);
});

test('stored identifier searches match old separated tokens without losing category scope', async () => {
  const products = [
    { sku: 'AB-12', barcode: '600-123456', title: 'Charger' },
    { sku: 'AB-123', barcode: '600-1234569', title: 'Charger' },
    { sku: 'AB12', title: 'Bag' },
  ];
  const client = stubStockClient({ instore_catalogue: products.map((payload, index) => ({
    sku: payload.sku, payload, discovery_group: index === 2 ? 'Bags & wallets' : 'Electronics',
    search_tokens: catalogueSearchTokens(payload),
  })) });
  assert.deepEqual((await readCatalogueSearchCandidates(client, { query: 'AB12' })).map((row) => row.sku), ['AB-12', 'AB12']);
  assert.deepEqual((await readCatalogueSearchCandidates(client, { query: 'sku: AB-12', category: 'Electronics' })).map((row) => row.sku), ['AB-12']);
  assert.deepEqual((await readCatalogueSearchCandidates(client, { query: '600123456' })).map((row) => row.sku), ['AB-12']);
});

// A deliberately varied source index: several browse categories, names that
// exercise search ranking, and enough products to page.
const NAMES = [
  'BRACELET WOODEN BEADS', 'BRACELET SILVER BANGLE', 'NECKLACE SILVER CHAIN W PENDANT',
  'SEEDBEAD MIYUKI MIX', 'JUMP RINGS SILVER', 'EARRING HOOKS SILVER',
  'TEDDY BEAR PLUSH LARGE', 'PUZZLE WOODEN ANIMALS', 'BALLOON PACK ASSORTED',
  'HAIR SCRUNCHIE VELVET', 'PURSE PRINTED LEATHER', 'NOTEBOOK A5 LINED',
  'WOOL CRAFT BALL', 'MUG CERAMIC WHITE', 'LIPSTICK MATTE RED',
];
const DEPARTMENTS = [
  'string beads', 'fashion jewellery', 'soft toys', 'toys games', 'party accessories',
  'hair accessories', 'bags wallets', 'stationery art', 'craft parts', 'household', 'cosmetics skin care',
];

function sourceRows(total = 140) {
  return Array.from({ length: total }, (_, index) => ({
    sku: `861${String(810000 + index * 7)}`,
    image_source: 'nutstore',
    barcode: index % 3 === 0 ? `600${String(100000 + index)}` : '',
    title: NAMES[index % NAMES.length],
    original_description: `${NAMES[index % NAMES.length]}${index % 5 === 0 ? ' ASSORTED' : ''}`,
    price: 10 + (index % 17) * 2.5,
    available_stock: 10 + (index % 40),
    category: DEPARTMENTS[index % DEPARTMENTS.length],
    image_url: `https://images.example.test/${index}.jpg`,
    image_review_status: 'verified',
    visibility_status: 'search_only',
    is_active: true,
  }));
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function project(row, columns) {
  if (!columns || columns === '*') return { ...row };
  const names = columns.split(',').map((name) => name.trim()).filter(Boolean);
  return Object.fromEntries(names.map((name) => [name, row[name]]));
}

// A small stand-in for the parts of PostgREST these routes use, so the stored
// and live paths can be compared over one identical dataset.
function stubStockClient(tables) {
  const data = new Map(Object.entries(tables).map(([name, rows]) => [name, rows.map((row) => ({ ...row }))]));
  const rowsOf = (name) => {
    if (!data.has(name)) data.set(name, []);
    return data.get(name);
  };

  function from(table) {
    const filters = [];
    let columns = '*';
    let wantCount = false;
    let orderColumn = null;
    let ascending = true;
    let rangeFrom = null;
    let rangeTo = null;
    let single = false;
    const run = () => {
      const matching = rowsOf(table).filter((row) => filters.every((accept) => accept(row)));
      const count = matching.length;
      const ordered = orderColumn
        ? [...matching].sort((left, right) => {
          const a = left[orderColumn];
          const b = right[orderColumn];
          const compared = typeof a === 'number' && typeof b === 'number'
            ? a - b
            : (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
          return ascending ? compared : -compared;
        })
        : matching;
      const paged = rangeFrom === null ? ordered : ordered.slice(rangeFrom, rangeTo + 1);
      const projected = paged.map((row) => project(row, columns));
      return { data: single ? (projected[0] ?? null) : projected, error: null, count: wantCount ? count : null };
    };
    const api = {
      select(cols, options) { columns = cols; wantCount = options?.count === 'exact'; return api; },
      eq(column, value) { filters.push((row) => row[column] === value); return api; },
      in(column, values) { filters.push((row) => values.includes(row[column])); return api; },
      gt(column, value) { filters.push((row) => Number(row[column]) > value); return api; },
      gte(column, value) { filters.push((row) => Number(row[column]) >= value); return api; },
      like(column, pattern) {
        const expression = new RegExp(`^${pattern.split('%').map(escapeRegExp).join('[\\s\\S]*')}$`);
        filters.push((row) => expression.test(String(row[column] ?? '')));
        return api;
      },
      order(column, options) { orderColumn = column; ascending = options?.ascending !== false; return api; },
      range(start, end) { rangeFrom = start; rangeTo = end; return api; },
      maybeSingle() { single = true; return api; },
      then(resolve, reject) { return Promise.resolve().then(run).then(resolve, reject); },
    };
    return api;
  }

  const state = () => rowsOf('instore_catalogue_state')[0];
  const rpc = async (name, args) => {
    if (name === 'instore_catalogue_claim_refresh') {
      const current = state();
      const staleBefore = Date.parse(args.p_stale_before);
      const refreshedAt = current.refreshed_at ? Date.parse(current.refreshed_at) : null;
      const leaseOpen = current.refreshing_at
        && Date.parse(current.refreshing_at) >= Date.now() - Math.max(args.p_lease_seconds, 30) * 1000;
      if (leaseOpen || (refreshedAt !== null && refreshedAt >= staleBefore)) return { data: false, error: null };
      current.refreshing_at = new Date().toISOString();
      return { data: true, error: null };
    }
    if (name === 'instore_catalogue_release_refresh') {
      state().refreshing_at = null;
      return { data: null, error: null };
    }
    if (name === 'instore_catalogue_stage') {
      const staging = rowsOf('instore_catalogue_staging');
      for (const row of args.p_rows) {
        if (!String(row.sku || '').trim()) continue;
        staging.push({ batch_id: args.p_batch, ...row });
      }
      return { data: staging.length, error: null };
    }
    if (name === 'instore_catalogue_commit') {
      const staged = rowsOf('instore_catalogue_staging').filter((row) => row.batch_id === args.p_batch);
      if (!args.p_expected_count || staged.length !== args.p_expected_count) {
        return { data: null, error: { message: 'staging count mismatch' } };
      }
      data.set('instore_catalogue', staged.map((row) => ({
        sku: row.sku, sort_index: row.sort_index, discovery_group: row.discovery_group,
        search_tokens: row.search_tokens, payload: row.payload, refreshed_at: new Date().toISOString(),
      })));
      data.set('instore_catalogue_staging', []);
      Object.assign(state(), {
        refreshed_at: new Date().toISOString(), refreshing_at: null,
        product_count: staged.length, controls_fingerprint: args.p_controls_fingerprint,
        payload_fingerprint: args.p_payload_fingerprint, tiles: args.p_tiles,
      });
      return { data: state(), error: null };
    }
    if (name === 'instore_catalogue_view') {
      const current = state();
      const matching = rowsOf('instore_catalogue')
        .filter((row) => !args.p_category || row.discovery_group === args.p_category)
        .sort((left, right) => left.sort_index - right.sort_index);
      return {
        data: {
          refreshed_at: current.refreshed_at,
          product_count: current.product_count,
          controls_fingerprint: current.controls_fingerprint,
          tiles: current.tiles,
          hidden_image_skus: rowsOf('instore_image_controls').filter((row) => row.status === 'hidden').map((row) => row.sku).sort(),
          hidden_listing_skus: rowsOf('instore_listing_controls').filter((row) => row.status === 'hidden').map((row) => row.sku).sort(),
          total: matching.length,
          products: matching.slice(args.p_from, args.p_from + args.p_limit).map((row) => row.payload),
        },
        error: null,
      };
    }
    throw new Error(`unexpected rpc ${name}`);
  };

  return { from, rpc };
}

function emptyState() {
  return [{
    id: true, refreshed_at: null, refreshing_at: null, product_count: 0,
    controls_fingerprint: '', payload_fingerprint: '', tiles: [],
  }];
}

function liveResponse(products, { query = '', category = '', page = 1 } = {}) {
  const filtered = products
    .filter((product) => matchesInstoreSearch(product, query) && (!category || discoveryGroup(product) === category))
    .sort((left, right) => compareInstoreSearch(left, right, query));
  const from = (page - 1) * PAGE_SIZE;
  return {
    count: Math.min(PAGE_SIZE, Math.max(0, filtered.length - from)), page, pageSize: PAGE_SIZE,
    total: filtered.length, tiles: discoveryTiles(products), products: filtered.slice(from, from + PAGE_SIZE),
  };
}

async function seededClient({ imageControls = [], listingControls = [], rows = sourceRows() } = {}) {
  const client = stubStockClient({
    extended_range_items: rows,
    website_stock: [{ sku: 'ALREADY-LISTED', barcode: '6001000000' }],
    instore_image_controls: imageControls,
    instore_listing_controls: listingControls,
    instore_catalogue: [],
    instore_catalogue_staging: [],
    instore_catalogue_state: emptyState(),
  });
  const live = await loadLiveInstoreCatalogue(client, { includeStaged: false });
  await writeCatalogueSnapshot(client, { ...live, tiles: discoveryTiles(live.products) });
  return { client, live };
}

test('the stored Instore collection answers browsing exactly as the live read does', async () => {
  const { client, live } = await seededClient();
  assert.ok(live.products.length > PAGE_SIZE, 'the fixture pages');

  const requests = [
    { query: '', category: '', page: 1 },
    { query: '', category: '', page: 2 },
    { query: '', category: '', page: 3 },
    { query: '', category: 'Bracelets', page: 1 },
    { query: '', category: 'Soft toys', page: 1 },
    { query: '', category: 'Nothing here', page: 1 },
    { query: 'wood bracelet', category: '', page: 1 },
    { query: 'wood', category: '', page: 1 },
    { query: 'silver', category: '', page: 1 },
    { query: 'silver', category: 'Jewellery', page: 1 },
    { query: 'bead', category: '', page: 1 },
    { query: 'mug', category: '', page: 1 },
    { query: 'nosuchproduct', category: '', page: 1 },
    { query: 'bracelet', category: '', page: 2 },
    { query: 'under R20', category: '', page: 1 },
    { query: 'in stock', category: '', page: 1 },
  ];

  for (const request of requests) {
    const from = (request.page - 1) * PAGE_SIZE;
    const stored = await serveStoredCatalogue(client, { ...request, from, includeCatalogue: false });
    assert.ok(stored.body, `the stored collection serves ${JSON.stringify(request)}`);
    const { catalogue, ...body } = stored.body;
    assert.equal(catalogue, undefined);
    assert.deepEqual(body, liveResponse(live.products, request), `identical response for ${JSON.stringify(request)}`);
  }
});

test('the one-call landing read returns exactly what the separate reads return', async () => {
  const { client, live } = await seededClient();

  for (const request of [
    { query: '', category: '', page: 1 },
    { query: '', category: '', page: 2 },
    { query: '', category: '', page: 3 },
    { query: '', category: 'Bracelets', page: 1 },
    { query: '', category: 'Soft toys', page: 1 },
    { query: '', category: 'Nothing here', page: 1 },
    // A page past the end is a real request: an empty page, not a wrong total.
    { query: '', category: 'Bracelets', page: 9 },
  ]) {
    const from = (request.page - 1) * PAGE_SIZE;
    const view = await readCatalogueView(client, { category: request.category, from, pageSize: PAGE_SIZE });
    const separate = await readCatalogueOrderedPage(client, { category: request.category, from, pageSize: PAGE_SIZE });
    assert.deepEqual(view.products, separate.products, `same products for ${JSON.stringify(request)}`);
    assert.equal(view.total, separate.total, `same total for ${JSON.stringify(request)}`);
    // And the whole served body is still the live read's body.
    const served = (await serveStoredCatalogue(client, { ...request, from })).body;
    assert.deepEqual(served, { ...liveResponse(live.products, request), catalogue: undefined });
  }
});

test('the one-call read derives the same control fingerprint from the SKUs it returns', async () => {
  const { client } = await seededClient();
  const view = await readCatalogueView(client, { from: 0, pageSize: PAGE_SIZE });
  // No controls are set, so the snapshot's fingerprint must match what the
  // returned (empty) hidden lists produce.
  assert.equal(view.fingerprint, view.state.controls_fingerprint);
  assert.equal(catalogueSnapshotIsFresh(view.state, view.fingerprint, 150_000), true);
});

test('a superseded snapshot is refused by the one-call read too', async () => {
  const { client, live } = await seededClient();
  const changed = await stubbedControls(client, 'instore_listing_controls', [{ sku: live.products[2].sku, status: 'hidden' }]);
  const view = await readCatalogueView(changed, { from: 0, pageSize: PAGE_SIZE });
  assert.notEqual(view.fingerprint, view.state.controls_fingerprint);
  assert.equal(catalogueSnapshotIsFresh(view.state, view.fingerprint, 150_000), false);
  const stored = await serveStoredCatalogue(changed, { query: '', category: '', page: 1, from: 0 });
  assert.equal(stored.body, null);
  assert.equal(stored.staleBeforeMs, 0);
});

test('a view the browser answers from the cached collection is the served view', async () => {
  const { client, live } = await seededClient();

  // The browser fetches the whole collection once (?catalogue=1) and then
  // answers searching, browsing and paging locally. That must be the same view
  // the server would have returned for the same request.
  const cached = (await serveStoredCatalogue(client, { query: '', category: '', page: 1, from: 0, includeCatalogue: true })).body.catalogue;
  assert.deepEqual(cached, live.products);

  for (const request of [
    { query: '', category: '', page: 1 },
    { query: '', category: '', page: 2 },
    { query: '', category: 'Bracelets', page: 1 },
    { query: 'silver', category: '', page: 1 },
    { query: 'wood bracelet', category: '', page: 1 },
    { query: 'bead', category: 'Beads & jewellery making', page: 1 },
    { query: 'nosuchproduct', category: '', page: 1 },
  ]) {
    const from = (request.page - 1) * PAGE_SIZE;
    const served = (await serveStoredCatalogue(client, { ...request, from })).body;
    const local = instorePage(cached, { ...request, pageSize: PAGE_SIZE });
    assert.deepEqual(local.products, served.products, `same products for ${JSON.stringify(request)}`);
    assert.equal(local.total, served.total, `same total for ${JSON.stringify(request)}`);
    assert.equal(local.from, from);
  }
});

test('classification and tokens are memoised per product without changing an outcome', () => {
  const product = {
    sku: '8618100133', barcode: '', name: 'BRACELET WOODEN BEADS', title: 'BRACELET WOODEN BEADS',
    originalDescription: 'BRACELET WOODEN BEADS', category: 'string beads',
  };
  const twin = { ...product };
  assert.equal(discoveryGroup(product), discoveryGroup(twin));
  assert.equal(discoveryGroup(product), 'Bracelets');
  // A second read of the same object is the same answer, and a separate object
  // with the same fields is classified independently to the same answer.
  assert.equal(discoveryGroup(product), 'Bracelets');
  assert.deepEqual(instoreSearchTokens(product), instoreSearchTokens(twin));
  assert.equal(matchesInstoreSearch(product, 'wood'), true);
  assert.equal(matchesInstoreSearch(twin, 'wood'), true);
});

test('the stored ?catalogue=1 payload keeps the whole collection in its live order', async () => {
  const { client, live } = await seededClient();
  const stored = await serveStoredCatalogue(client, { query: '', category: '', page: 1, from: 0, includeCatalogue: true });
  assert.deepEqual(stored.body.catalogue, live.products);
});

test('an Instore image or listing control takes effect before the collection is rebuilt', async () => {
  const { client, live } = await seededClient();
  const hiddenSku = live.products[3].sku;

  // The snapshot was built with no controls, so hiding one must stop it being
  // served rather than showing a product the owner has just removed.
  for (const table of ['instore_listing_controls', 'instore_image_controls']) {
    const changed = await stubbedControls(client, table, [{ sku: hiddenSku, status: 'hidden' }]);
    const stored = await serveStoredCatalogue(changed, { query: '', category: '', page: 1, from: 0 });
    assert.equal(stored.body, null, `${table} invalidates the snapshot`);
    // A superseded snapshot is rebuilt at once instead of being waited out.
    assert.equal(stored.staleBeforeMs, 0);
  }

  // A stored control that hides nothing is not a change, so the fast path stays.
  const visible = await stubbedControls(client, 'instore_listing_controls', [{ sku: hiddenSku, status: 'visible' }]);
  assert.ok((await serveStoredCatalogue(visible, { query: '', category: '', page: 1, from: 0 })).body);
});

// Rebuilds the seeded client with different control rows, keeping the snapshot
// that was committed under the original ones.
async function stubbedControls(client, table, rows) {
  const snapshot = (await client.from('instore_catalogue').select('*')).data;
  const state = (await client.from('instore_catalogue_state').select('*').eq('id', true).maybeSingle()).data;
  return stubStockClient({
    extended_range_items: [], website_stock: [],
    instore_image_controls: table === 'instore_image_controls' ? rows : [],
    instore_listing_controls: table === 'instore_listing_controls' ? rows : [],
    instore_catalogue: snapshot,
    instore_catalogue_staging: [],
    instore_catalogue_state: [{ ...state }],
  });
}

test('a hidden listing is absent from the rebuilt collection', async () => {
  const rows = sourceRows();
  const { live } = await seededClient({ listingControls: [{ sku: rows[5].sku, status: 'hidden' }] });
  assert.equal(live.products.some((product) => product.sku === rows[5].sku), false);
});

test('a stale, empty or differently controlled snapshot is never served', () => {
  const fresh = { refreshed_at: new Date().toISOString(), product_count: 4, controls_fingerprint: 'abc', tiles: [] };
  assert.equal(catalogueSnapshotIsFresh(fresh, 'abc', 150_000), true);
  assert.equal(catalogueSnapshotIsFresh(fresh, 'other', 150_000), false);
  assert.equal(catalogueSnapshotIsFresh(fresh, 'abc', 0), false);
  assert.equal(catalogueSnapshotIsFresh({ ...fresh, product_count: 0 }, 'abc', 150_000), false);
  assert.equal(catalogueSnapshotIsFresh({ ...fresh, tiles: null }, 'abc', 150_000), false);
  assert.equal(catalogueSnapshotIsFresh({ ...fresh, refreshed_at: null }, 'abc', 150_000), false);
  assert.equal(catalogueSnapshotIsFresh(null, 'abc', 150_000), false);
  assert.equal(catalogueSnapshotIsFresh({ ...fresh, refreshed_at: new Date(Date.now() - 200_000).toISOString() }, 'abc', 150_000), false);
  // Database/function clock skew is not a snapshot from the future.
  assert.equal(catalogueSnapshotIsFresh({ ...fresh, refreshed_at: new Date(Date.now() + 5_000).toISOString() }, 'abc', 150_000), true);
});

test('stored search tokens answer the same prefix rule the matcher applies', () => {
  const product = {
    sku: '8618100133', barcode: '6001234567', name: 'BRACELET WOODEN BEADS',
    title: 'BRACELET WOODEN BEADS', originalDescription: 'BRACELET WOODEN BEADS', category: 'string beads',
  };
  const tokens = catalogueSearchTokens(product);
  const matchesStored = (query) => catalogueSearchPatterns(query)
    .every((pattern) => new RegExp(`^${pattern.split('%').join('[\\s\\S]*')}$`).test(tokens));
  for (const query of ['wood', 'wooden', 'bracelet', 'wood bracelet', 'bead', 'beads', '8618100133', '6001234567', 'brace', 'zzz', 'wood zzz']) {
    assert.equal(matchesStored(query), matchesInstoreSearch(product, query), `same outcome for "${query}"`);
  }
});

test('stored and live searches agree for soft-toy aliases without rebuilding the snapshot', () => {
  const product = {
    sku: '8626100117', barcode: '', name: 'SOFT TOY ±50CM GIRAFFE',
    title: 'SOFT TOY ±50CM GIRAFFE', originalDescription: 'SOFT TOY ±50CM GIRAFFE', category: 'soft toys',
  };
  const tokens = catalogueSearchTokens(product);
  const matchesStored = (query) => catalogueSearchPatternSets(query)
    .some((patterns) => patterns.every((pattern) => new RegExp(`^${pattern.split('%').join('[\\s\\S]*')}$`).test(tokens)));

  for (const query of [
    'plush', 'plushie', 'plushies', 'pluch', 'teddy', 'teddy bear', 'teddy bears',
    'tedi', 'stuffed animal', 'stufed animls', 'cuddly toy', 'soft doll', 'softtoy',
  ]) {
    assert.equal(matchesStored(query), true, `stored search finds "${query}"`);
    assert.equal(matchesStored(query), matchesInstoreSearch(product, query), `stored/live parity for "${query}"`);
  }
});

test('stored and live searches agree for school-bag and craft-glue language', () => {
  const products = [
    { sku: 'BAG001', barcode: '', name: 'DIY BACKPACK W/MARKERS', title: 'DIY BACKPACK W/MARKERS', originalDescription: 'DIY BACKPACK W/MARKERS', category: 'bags wallets' },
    { sku: 'GLUE001', barcode: '', name: 'BEAD GLUE B6000 50ML', title: 'BEAD GLUE B6000 50ML', originalDescription: 'BEAD GLUE B6000 50ML', category: 'crafts and allied' },
    { sku: 'NAIL001', barcode: '', name: 'NAIL GLUE', title: 'NAIL GLUE', originalDescription: 'NAIL GLUE', category: 'cosmetics skin care' },
  ];
  const candidateMatches = (product, query) => {
    const tokens = catalogueSearchTokens(product);
    return catalogueSearchPatternSets(query)
      .some((patterns) => patterns.every((pattern) => new RegExp(`^${pattern.split('%').join('[\\s\\S]*')}$`).test(tokens)));
  };

  for (const [query, sku] of [['school bag', 'BAG001'], ['school bags', 'BAG001'], ['craft glue', 'GLUE001'], ['craft adhesive', 'GLUE001']]) {
    assert.equal(candidateMatches(products.find((product) => product.sku === sku), query), true, `stored search finds "${query}"`);
    assert.deepEqual(
      products.filter((product) => candidateMatches(product, query)).map((product) => product.sku),
      products.filter((product) => matchesInstoreSearch(product, query)).map((product) => product.sku),
      `stored/live parity for "${query}"`,
    );
  }
  assert.equal(candidateMatches(products[2], 'craft glue'), false, 'craft glue excludes nail glue');
});

test('stored candidate lookup defers a safe long-word typo to the live matcher', async () => {
  const { client, live } = await seededClient();
  const expected = live.products.filter((product) => matchesInstoreSearch(product, 'bracelat'));
  assert.ok(expected.length > 0, 'fixture includes a bracelet recovered from the typo');

  const candidates = await readCatalogueSearchCandidates(client, { query: 'bracelat' });
  const actual = candidates.filter((product) => matchesInstoreSearch(product, 'bracelat'));
  assert.deepEqual(actual.map((product) => product.sku), expected.map((product) => product.sku));
});

test('stored candidate search and final pages preserve live SKU sets for toy aliases and qualifiers', async () => {
  const rows = sourceRows(5);
  for (const [index, [title, category]] of [
    ['SOFT TOY GIRAFFE', 'soft toys'], ['SOFT TOY LION', 'soft toys'], ['PLUSH BEAR', 'soft toys'],
    ['BACKPACK SCHOOL BAG', 'bags wallets'], ['PURSE PRINTED LEATHER', 'bags wallets'],
  ].entries()) {
    rows[index].title = title;
    rows[index].original_description = title;
    rows[index].category = category;
  }
  const { client, live } = await seededClient({ rows });

  for (const query of ['soft toys', 'sotf toys', 'soft tosy', 'plush toys', 'cheap soft toys under R100']) {
    const candidates = await readCatalogueSearchCandidates(client, { query });
    const finalPage = instorePage(candidates, { query, page: 1, pageSize: PAGE_SIZE });
    const livePage = instorePage(live.products, { query, page: 1, pageSize: PAGE_SIZE });
    assert.deepEqual(finalPage.products.map((product) => product.sku), livePage.products.map((product) => product.sku), `same final SKU set for "${query}"`);
  }

  const walletCandidates = await readCatalogueSearchCandidates(client, { query: 'wallet' });
  const walletPage = instorePage(walletCandidates, { query: 'wallet', page: 1, pageSize: PAGE_SIZE });
  assert.deepEqual(walletPage.products.map((product) => product.sku), [rows[4].sku], 'wallet excludes the backpack and includes the purse');
});

test('stored candidate terms and live intent filters agree for structured soft-toy searches', () => {
  const products = [
    { sku: '8626110059', barcode: '6008626110059', name: 'SOFT TOY BLUE DOLPHIN ±50CM', title: 'SOFT TOY BLUE DOLPHIN ±50CM', originalDescription: 'SOFT TOY BLUE DOLPHIN ±50CM', category: 'soft toys', price: 89.99, stockQty: 14 },
    { sku: '8626110060', barcode: '', name: 'SOFT TOY BLUE DOLPHIN ±30CM', title: 'SOFT TOY BLUE DOLPHIN ±30CM', originalDescription: 'SOFT TOY BLUE DOLPHIN ±30CM', category: 'soft toys', price: 69.99, stockQty: 14 },
  ];
  const candidateMatches = (product, query) => {
    const tokens = catalogueSearchTokens(product);
    return catalogueSearchPatternSets(query)
      .some((patterns) => patterns.every((pattern) => new RegExp(`^${pattern.split('%').join('[\\s\\S]*')}$`).test(tokens)));
  };

  for (const query of ['blue dolphin 50cm', 'soft toy 50 cm', 'cheap soft toys under R100', 'in stock blue dolphin', '8626110059']) {
    const candidates = products.filter((product) => candidateMatches(product, query));
    const live = products.filter((product) => matchesInstoreSearch(product, query));
    assert.ok(live.every((product) => candidates.includes(product)), `stored candidates retain every live match for "${query}"`);
  }
  assert.deepEqual(products.filter((product) => matchesInstoreSearch(product, 'soft toy 50 centimetre')).map((product) => product.sku), ['8626110059']);
});

test('stored rows carry the default customer ordering and the browse category', () => {
  const products = [
    { sku: 'C', name: 'MUG CERAMIC', title: 'MUG CERAMIC', originalDescription: 'MUG CERAMIC', category: 'household' },
    { sku: 'A', name: 'BRACELET BEADS', title: 'BRACELET BEADS', originalDescription: 'BRACELET BEADS', category: 'string beads' },
    { sku: 'B', name: 'SEEDBEAD MIX', title: 'SEEDBEAD MIX', originalDescription: 'SEEDBEAD MIX', category: 'string beads' },
  ];
  const rows = buildCatalogueRows(products);
  // The rows keep the caller's order; sort_index carries the customer order.
  assert.deepEqual(rows.map((row) => row.sku), ['C', 'A', 'B']);
  const expected = [...products].sort((left, right) => compareInstoreSearch(left, right, ''));
  assert.deepEqual(
    [...rows].sort((left, right) => left.sort_index - right.sort_index).map((row) => row.sku),
    expected.map((product) => product.sku),
  );
  for (const row of rows) assert.equal(row.discovery_group, discoveryGroup(row.payload));
});

test('only a hiding control changes the snapshot fingerprint', () => {
  const none = controlsFingerprint(new Map(), new Map());
  assert.equal(controlsFingerprint(new Map([['A', 'visible']]), new Map()), none);
  assert.notEqual(controlsFingerprint(new Map([['A', 'hidden']]), new Map()), none);
  assert.notEqual(controlsFingerprint(new Map(), new Map([['A', 'hidden']])), none);
  // The same hidden SKU on a different control is a different collection.
  assert.notEqual(
    controlsFingerprint(new Map([['A', 'hidden']]), new Map()),
    controlsFingerprint(new Map(), new Map([['A', 'hidden']])),
  );
  assert.equal(
    controlsFingerprint(new Map([['A', 'hidden'], ['B', 'hidden']]), new Map()),
    controlsFingerprint(new Map([['B', 'hidden'], ['A', 'hidden']]), new Map()),
  );
});

test('the served snapshot age is bounded and configurable', () => {
  const original = process.env.INSTORE_CATALOGUE_TTL_MS;
  try {
    delete process.env.INSTORE_CATALOGUE_TTL_MS;
    assert.equal(catalogueTtlMs(), 150_000);
    process.env.INSTORE_CATALOGUE_TTL_MS = '60000';
    assert.equal(catalogueTtlMs(), 60_000);
    process.env.INSTORE_CATALOGUE_TTL_MS = '0';
    assert.equal(catalogueTtlMs(), 0);
    for (const invalid of ['-1', 'soon', '']) {
      process.env.INSTORE_CATALOGUE_TTL_MS = invalid;
      assert.equal(catalogueTtlMs(), 150_000, `${invalid} cannot widen the served age`);
    }
    process.env.INSTORE_CATALOGUE_TTL_MS = '999999999';
    assert.equal(catalogueTtlMs(), 3_600_000);
  } finally {
    if (original === undefined) delete process.env.INSTORE_CATALOGUE_TTL_MS;
    else process.env.INSTORE_CATALOGUE_TTL_MS = original;
  }
});

test('setting the served age to zero restores the live-read-only behaviour', async () => {
  const { client } = await seededClient();
  const original = process.env.INSTORE_CATALOGUE_TTL_MS;
  try {
    process.env.INSTORE_CATALOGUE_TTL_MS = '0';
    const stored = await serveStoredCatalogue(client, { query: '', category: '', page: 1, from: 0 });
    assert.equal(stored.body, null);
  } finally {
    if (original === undefined) delete process.env.INSTORE_CATALOGUE_TTL_MS;
    else process.env.INSTORE_CATALOGUE_TTL_MS = original;
  }
});

test('an empty collection is never published over a working one', async () => {
  const client = stubStockClient({
    instore_catalogue: [], instore_catalogue_staging: [], instore_catalogue_state: emptyState(),
  });
  await assert.rejects(
    () => writeCatalogueSnapshot(client, { products: [], tiles: [], imageControls: new Map(), listingControls: new Map() }),
    /produced no products/,
  );
});

test('compound searches include old eligible token spellings even beside fresh exact candidates', async () => {
  for (const [query, old, fresh] of [['key rings', 'key ring', 'keyring'], ['note book', 'note book', 'notebook'], ['table cloth', 'table cloth', 'tablecloth']]) {
    const products = [old, fresh].map((title, i) => ({ sku: `OLD-${i}`, title }));
    const client = stubStockClient({ instore_catalogue: products.map((payload, i) => ({
      sku: payload.sku, payload, discovery_group: 'Stationery & art', search_tokens: ` ${i ? fresh : old} `,
    })) });
    const candidates = await readCatalogueSearchCandidates(client, { query });
    assert.deepEqual(candidates.filter(p => matchesInstoreSearch(p, query)).map(p => p.sku).sort(), ['OLD-0', 'OLD-1']);
    assert.deepEqual(await readCatalogueSearchCandidates(client, { query, category: 'Soft toys' }), []);
  }
});
