import { fulfillStockFixture } from './helpers/live-stock-fixture.js';
import { fuzzyFilter } from '../src/lib/fuzzySearch.js';
import { instorePage } from '../lib/instore-page.mjs';
import { expect, test } from '@playwright/test';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const ACCOUNT_ID = '00000000-0000-4000-8000-000000000209';
const TEST_EMAIL = 'search-navigation-e2e@example.invalid';
const TEST_PASSWORD = 'SyntheticOnly123!';
const LOCAL_ORIGIN = `http://127.0.0.1:${Number(process.env.PROTO_PLAYWRIGHT_PORT || 4173)}`;

function product(index, name = `Soft toys pagination token item ${String(index + 1).padStart(2, '0')}`) {
  const id = `E2E-SEARCH-${String(index + 1).padStart(3, '0')}`;
  return {
    id, sku: id, code: id, name, title: name, price: 12.5,
    stockOnHand: 50, stockQty: 50, inStock: true, minQty: 1,
    categoryLabel: 'Synthetic Search', categoryPath: [],
  };
}

const instoreProducts = Array.from({ length: 53 }, (_, index) => product(index));
const catalogueProducts = [
  product(100, 'Amber synthetic result'),
  product(101, 'Cobalt synthetic result'),
  product(102, 'Unrelated synthetic catalogue item'),
];

test('technical titles and decimal budgets render correct results with explicit stock intent', async ({ page, context }, testInfo) => {
  const title = 'Hoco C102a – 4 USB Ports, Max 28.5w, Qc3.0 Fast Charger';
  const rows = [
    { ...product(110, title), sku: '1002110432', price: 100 },
    { ...product(111, 'Hoco C102a empty stock'), stockOnHand: 0, stockQty: 0, inStock: false },
    { ...product(112, 'Budget Charger'), price: 28.5 },
    { ...product(113, 'Expensive Charger'), price: 28.51 },
  ];
  await installSyntheticServices(context, { catalogue: rows });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await signIn(page);
  const search = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  const grid = page.locator('.catalog-page');
  const submit = async (query) => {
    // A committed mobile query closes the search sheet; reopen it for edits.
    if ((page.viewportSize()?.width || 1440) < 901 && !await search.isVisible()) {
      await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
    }
    await search.fill(query);
    await search.press('Enter');
  };
  await submit(title);
  await expect(grid.getByRole('button', { name: `View ${title}`, exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('exact-title.png'), fullPage: true });
  await submit('hoco c102a');
  await expect(grid.getByText('Hoco C102a empty stock', { exact: true })).toBeVisible();
  await submit('in stock hoco c102a');
  await expect(grid.getByRole('button', { name: `View ${title}`, exact: true })).toBeVisible();
  await expect(grid.getByText('Hoco C102a empty stock', { exact: true })).toHaveCount(0);
  await submit('charger under R28.50');
  await expect(grid.getByText('Budget Charger', { exact: true })).toBeVisible();
  await expect(grid.getByText('Expensive Charger', { exact: true })).toHaveCount(0);
  await expect(grid.getByRole('button', { name: `View ${title}`, exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

function json(route, body, status = 200) {
  return fulfillStockFixture(route, body, status);
}

function tokenFor(user) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + 3600 })}.c3ludGhldGlj`;
}

async function installSyntheticServices(context, { delayedCatalogueResponse, taxonomy = [], catalogue = catalogueProducts, specials = [], instore, strictIdentifiers = false } = {}) {
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const { pathname } = url;

    // Session revalidation must use the same synthetic identity as sign-in.
    // Letting this request fall through to Vite can intermittently sign out
    // the fixture while the first authenticated page is mounting.
    if (pathname.endsWith('/mock-supabase/auth/v1/user')) {
      return json(route, { id: ACCOUNT_ID, email: TEST_EMAIL, role: 'authenticated', aud: 'authenticated' });
    }

    if (pathname.endsWith('/mock-supabase/auth/v1/token')) {
      const user = { id: ACCOUNT_ID, email: TEST_EMAIL, role: 'authenticated', aud: 'authenticated' };
      return json(route, {
        access_token: tokenFor(user), token_type: 'bearer', expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'synthetic-refresh-token', user,
      });
    }

    // Keep the browser hermetic: only the local Vite app and intercepted mock
    // services may be reached. Remote fonts, images, analytics and APIs fail closed.
    if (url.origin !== LOCAL_ORIGIN) return route.abort();
    if (!pathname.startsWith('/api/')) return route.continue();

    if (pathname === '/api/extended-range') {
      const includeCatalogue = url.searchParams.get('catalogue') === '1';
      const query = url.searchParams.get('q') || '';
      const page = Number(url.searchParams.get('page') || 1);
      if (query.toLowerCase() === 'cobalt' && delayedCatalogueResponse) {
        delayedCatalogueResponse.started?.();
        await new Promise((resolve) => { delayedCatalogueResponse.resolve = resolve; });
      }
      const rows = instore || instoreProducts;
      const result = instore
        ? instorePage(rows, { query, page, category: url.searchParams.get('category') || '' })
        : { products: rows.slice((page - 1) * 24, page * 24), total: rows.length };
      try { return await json(route, {
        ...result, page, pageSize: 24,
        ...(includeCatalogue && !delayedCatalogueResponse ? { catalogue: rows } : {}), tiles: [],
      }); } finally {
        if (query.toLowerCase() === 'cobalt') delayedCatalogueResponse?.settled?.();
      }
    }
    if (pathname === '/api/products') {
      const identifier = url.searchParams.get('identifier');
      return json(route, strictIdentifiers && identifier ? fuzzyFilter(catalogue, identifier) : catalogue);
    }
    if (pathname === '/api/featured-products') return json(route, { items: catalogueProducts.map(({ sku }) => ({ sku })) });
    if (pathname === '/api/customer-profile') {
      return json(route, { profile: { id: ACCOUNT_ID, email: TEST_EMAIL, name: 'Synthetic Search Customer', role: 'customer', is_approved: true } });
    }
    if (pathname === '/api/account-cart') return json(route, { items: [], activityAt: null, revision: 1 });
    if (pathname === '/api/taxonomy') return json(route, { categories: taxonomy });
    if (pathname === '/api/stock') return json(route, { qty: 50, to_order: false });
    if (pathname === '/api/specials') return json(route, { items: specials });
    if (pathname === '/api/banner' || pathname === '/api/popup-special') return json(route, null);
    if (pathname === '/api/sort-orders') return json(route, {});
    // Explicitly prevent any unmodelled mutation endpoint from having effects.
    return json(route, { error: 'Blocked by synthetic search test' }, 503);
  });
}

async function signIn(page) {
  await page.goto('/');
  await page.getByRole('button', { name: /sign in/i }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Welcome back.' });
  await dialog.getByPlaceholder('name@business.co.za').fill(TEST_EMAIL);
  await dialog.locator('input[type="password"]').fill(TEST_PASSWORD);
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  if ((page.viewportSize()?.width || 1440) < 901) {
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  }
  await expect(page.locator('input[aria-label="Search by product name, SKU or barcode"]:visible').first()).toBeVisible();
}

async function openInstore(page) {
  await page.locator('.sidebar-rail').getByRole('button', { name: 'Instore Products', exact: true }).click();
  await expect(page.locator('.instore h1')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '53 products' })).toBeVisible();
}

test('a fresh exact numeric SKU wins over its cached longer neighbour', async ({ page, context }) => {
  const fresh = { ...product(900, 'Fresh numeric item'), sku: '812345', code: '812345' };
  const older = { ...product(901, 'Cached longer code'), sku: '8123459', code: '8123459' };
  await installSyntheticServices(context, { catalogue: [older], instore: [] });
  await context.route('**/api/products?identifier=*', route => {
    const id = new URL(route.request().url()).searchParams.get('identifier');
    return fulfillStockFixture(route, id === 'SKU: 812345' ? [fresh] : []);
  });
  await signIn(page);
  const input = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  if (!await input.isVisible()) {
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  }
  await input.fill('812345');
  await expect(page.getByRole('listbox').getByText(fresh.name, { exact: true })).toBeVisible();
  await input.press('Enter');
  const grid = page.locator('.catalog-page');
  await expect(grid.getByText(fresh.name, { exact: true })).toBeVisible();
  await expect(grid.getByText(older.name, { exact: true })).toHaveCount(0);
});

test('the main search keeps three and four digits and hands off to In-store', async ({ page, context }) => {
  const showroom = [
    { ...product(101, 'Exact short item'), sku: '8610', code: '8610' },
    { ...product(102, 'Four digit prefix item'), sku: '86104567', code: '86104567' },
    { ...product(103, 'Three digit prefix item'), sku: '86119999', code: '86119999' },
    { ...product(104, 'Middle digits decoy'), sku: '68610001', code: '68610001' },
  ];
  const instore = Array.from({ length: 27 }, (_, index) => {
    const sku = '8610' + String(index + 8000);
    return { ...product(index, 'In-store prefix item ' + String(index).padStart(2, '0')), sku, code: sku };
  });
  await installSyntheticServices(context, { catalogue: showroom, instore });
  await signIn(page);
  const search = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  const grid = page.locator('.catalog-page');
  const submit = async (query) => {
    if (!await search.isVisible()) {
      await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
    }
    await search.fill(query);
    await search.press('Enter');
  };
  await submit('861');
  await expect(grid.getByText('Three digit prefix item', { exact: true })).toBeVisible();
  await expect(grid.getByText('Middle digits decoy', { exact: true })).toHaveCount(0);
  await submit('86104');
  await expect(grid.getByText('Four digit prefix item', { exact: true })).toBeVisible();
  await expect(grid.getByText('Three digit prefix item', { exact: true })).toHaveCount(0);
  await submit('861080');
  await expect(page.getByText('In-store prefix item 00', { exact: true })).toBeVisible();
  await expect(grid.getByText('Four digit prefix item', { exact: true })).toHaveCount(0);
  await submit('8610');
  await expect(grid.getByText('Four digit prefix item', { exact: true })).toBeVisible();
  await expect(grid.getByText('Three digit prefix item', { exact: true })).toHaveCount(0);
  const orderedCards = grid.getByRole('button', { name: /View (Exact short item|Four digit prefix item)/ });
  await expect(orderedCards.first()).toHaveAccessibleName('View Exact short item');
  await expect(page.getByText('In-store prefix item 00', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /see all/i }).first().click();
  await expect(page).toHaveURL(/instore-products.*q=8610/);
  const pagination = page.getByRole('navigation', { name: 'Product pages' });
  await pagination.getByRole('button', { name: 'Next' }).click();
  await expect(pagination.getByText('Page 2 of 2')).toBeVisible();
  await expect(page.getByText('In-store prefix item 26', { exact: true })).toBeVisible();
});

test('the main search finds both reviewed paper brands and the exact kraft roll', async ({ page, context }) => {
  const catalogue = [
    { ...product(101, 'NAVIGATOR UNIVERSAL | A4 | PHOTOCOPY PAPER | 80 g/m² | 500 SHEETS'), sku: 'NAVIGATOR' },
    { ...product(102, 'A4 Rotatrim Premium – 80g Copy Paper, White'), sku: 'ROTA-500', barcode: 'ROTATRIM' },
    { ...product(103, 'CRAFT PAPER | BROWN'), sku: '001G', code: '001G' },
    { ...product(104, 'A3 White Copier Paper'), sku: 'A3P' },
    { ...product(105, 'MOTARRO LOOSES SLEAVES | 10 PAGES'), sku: 'MQ005-10' },
    { ...product(106, 'MOTARRO LOOSES SLEAVES | 100 PAGES'), sku: 'MQ005-100' },
    { ...product(107, 'WOODEN SALAD SPOON SET | 20cm | 2PCS'), sku: 'NJS1' },
    { ...product(108, 'WOODEN SALAD SPOON SET | 30cm | 2PCS'), sku: 'NJS1A' },
  ];
  const instore = [{ ...product(109, 'PHOTO FRAME WOOD A4'), sku: '8620200108' }];
  await installSyntheticServices(context, { catalogue, instore, strictIdentifiers: true });
  await signIn(page);
  const search = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  const grid = page.locator('.catalog-page');
  for (const [query, names] of [
    ['a4 printer paper', [catalogue[0].name, catalogue[1].name]],
    ['ream paper', [catalogue[0].name, catalogue[1].name]],
    ['brown kraft roll', [catalogue[2].name]],
    ['001G', [catalogue[2].name]],
    ['plastic sleeves', [catalogue[4].name, catalogue[5].name]],
    ['salad servers', [catalogue[6].name, catalogue[7].name]],
  ]) {
    if (!await search.isVisible()) {
      await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
    }
    await search.fill(query);
    await search.press('Enter');
    for (const name of names) await expect(grid.getByRole('button', { name: 'View ' + name, exact: true })).toBeVisible();
    await expect(grid.getByText(catalogue[3].name, { exact: true })).toHaveCount(0);
  }
  if (!await search.isVisible()) {
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  }
  await search.fill('A4 wooden photo frames');
  await search.press('Enter');
  await expect(page.getByText(instore[0].name, { exact: true })).toBeVisible();
});

test('header search finds older products while browsing Just Added', async ({ page, context }, testInfo) => {
  const older = { ...product(114, 'Natural wooden frame'), isNew: false };
  const recent = { ...product(115, 'Recently added synthetic product'), isNew: true };
  await installSyntheticServices(context, { catalogue: [older, recent] });
  await signIn(page);

  const input = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  const grid = page.locator('.catalog-page');
  const mobile = testInfo.project.name === 'mobile-chromium';
  if (mobile) await input.press('Escape');

  const openJustAdded = async () => {
    await page.goto('/#/?collection=just-added');
    await expect(grid.getByRole('heading', { name: recent.name, exact: true })).toBeVisible();
    await expect(grid.getByRole('heading', { name: older.name, exact: true })).toHaveCount(0);
    if (mobile) {
      await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
    }
  };

  await openJustAdded();
  await input.fill(older.sku);
  const list = mobile ? page.locator('.mobile-search-results') : page.locator('.header-search-dropdown');
  await list.getByText(older.name, { exact: true }).click();
  await expect(page).toHaveURL(`${page.url().split('#')[0]}#/?q=${older.sku}`);
  await expect(grid.getByRole('heading', { name: older.name, exact: true })).toBeVisible();

  await openJustAdded();
  await input.fill(older.name);
  await input.press('Enter');
  await expect(page).toHaveURL(/#\/\?q=Natural\+wooden\+frame$/);
  await expect(grid.getByRole('heading', { name: older.name, exact: true })).toBeVisible();
});

test('Specials stays hidden when there are no offers', async ({ page, context }) => {
  await installSyntheticServices(context);
  const loaded = page.waitForResponse(response => new URL(response.url()).pathname === '/api/specials');
  await signIn(page);
  await loaded;
  await expect(page.locator('.header-nav-specials')).toHaveCount(0);
});

test('main search leaves Specials and finds a product outside the offers', async ({ page, context }, testInfo) => {
  const [offer, regular] = catalogueProducts;
  await installSyntheticServices(context, { specials: [{ productId: offer.id, mode: 'percent', value: 10 }] });
  await signIn(page);

  const input = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  const mobile = testInfo.project.name === 'mobile-chromium';
  if (mobile) {
    await input.press('Escape');
    await page.goto('/#/?collection=specials');
  } else {
    await page.getByRole('button', { name: 'Specials', exact: true }).click();
  }
  const grid = page.locator('.catalog-page');
  await expect(grid.getByRole('heading', { name: offer.name, exact: true })).toBeVisible();
  await expect(grid.getByRole('heading', { name: regular.name, exact: true })).toHaveCount(0);
  if (mobile) {
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  }

  await input.fill('Cobalt');
  const suggestions = mobile ? page.locator('.mobile-search-results') : page.locator('.header-search-dropdown');
  await suggestions.getByText(regular.name, { exact: true }).click();
  await expect(page).toHaveURL(/#\/\?q=Cobalt\+synthetic\+result$/);
  await expect(grid.getByRole('heading', { name: regular.name, exact: true })).toBeVisible();
});

test('main search from In-store finds a Showroom product and keeps local search available', async ({ page, context }, testInfo) => {
  await installSyntheticServices(context);
  await signIn(page);

  const input = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  const mobile = testInfo.project.name === 'mobile-chromium';
  if (mobile) await input.press('Escape');
  await page.goto('/#/instore-products');
  const instoreInput = page.getByRole('searchbox', { name: 'Search Instore Products' });
  await expect(instoreInput).toBeVisible();
  await instoreInput.fill('soft toys');
  await instoreInput.press('Enter');
  await expect(page).toHaveURL(/#\/instore-products\?q=soft\+toys$/);

  if (mobile) {
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  }
  const target = catalogueProducts[1];
  await input.fill('Cobalt');
  const suggestions = mobile ? page.locator('.mobile-search-results') : page.locator('.header-search-dropdown');
  await suggestions.getByText(target.name, { exact: true }).click();
  await expect(page).toHaveURL(/#\/\?q=Cobalt\+synthetic\+result$/);
  await expect(page.locator('.catalog-page').getByRole('heading', { name: target.name, exact: true })).toBeVisible();
});

test('Instore pagination advances and reverses URL/page/results, and restores page 2 from the route', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await installSyntheticServices(context);
  const page = await context.newPage();

  try {
    await signIn(page);
    await openInstore(page);

    await page.locator('#instore-search').fill('soft toys');
    await page.locator('.instore-search').getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page).toHaveURL(/#\/instore-products\?q=soft\+toys$/);
    await expect(page.getByRole('status').filter({ hasText: '53 products for “soft toys”' })).toBeVisible();

    const pagination = page.getByRole('navigation', { name: 'Product pages' });
    await pagination.getByRole('button', { name: 'Next' }).click();
    await expect(page).toHaveURL(/#\/instore-products\?q=soft\+toys&page=2$/);
    await expect(pagination.getByText('Page 2 of 3')).toBeVisible();
    await expect(page.getByText('Soft toys pagination token item 25', { exact: true })).toBeVisible();
    await expect(page.getByText('Soft toys pagination token item 01', { exact: true })).toHaveCount(0);

    await pagination.getByRole('button', { name: 'Previous' }).click();
    await expect(page).toHaveURL(/#\/instore-products\?q=soft\+toys$/);
    await expect(pagination.getByText('Page 1 of 3')).toBeVisible();
    await expect(page.getByText('Soft toys pagination token item 01', { exact: true })).toBeVisible();

    await pagination.getByRole('button', { name: 'Next' }).click();
    await expect(page).toHaveURL(/#\/instore-products\?q=soft\+toys&page=2$/);
    await page.reload();
    await expect(page.getByRole('navigation', { name: 'Product pages' }).getByText('Page 2 of 3')).toBeVisible();
    await expect(page.getByText('Soft toys pagination token item 25', { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('a new catalogue query hides prior-query results while its Instore response is pending', async ({ browser }) => {
  let markStarted;
  const delay = {
    resolve: null,
    started: () => markStarted?.(),
  };
  const responseStarted = new Promise((resolve) => { markStarted = resolve; });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await installSyntheticServices(context, { delayedCatalogueResponse: delay });
  const page = await context.newPage();

  try {
    await signIn(page);
    const search = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
    await search.fill('amber');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByText('Amber synthetic result', { exact: true })).toBeVisible();

    // Force the next catalogue response to remain unresolved during the query
    // transition, then inspect the visible result set before releasing it.
    await search.fill('cobalt');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page).toHaveURL(/q=cobalt/);
    await responseStarted;
    await expect(page.getByText('Amber synthetic result', { exact: true })).toHaveCount(0);
    await expect(page.locator('.catalog-page > [role="status"]')).toHaveText('Searching products…');
    await expect(page.locator('.catalog-instore-status--searching')).toContainText('Searching Instore…');
    await expect(page.locator('.catalog-instore-heading')).not.toContainText('0 additional');
    delay.resolve?.();
    await expect(page.getByText('Cobalt synthetic result', { exact: true })).toBeVisible();
  } finally {
    delay.resolve?.();
    await context.close();
  }
});

test('catalogue search remains visible and usable at 1024px', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1024, height: 900 } });
  await installSyntheticServices(context);
  const page = await context.newPage();

  try {
    await signIn(page);
    const search = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
    await expect(search).toBeVisible();
    await expect(search).toBeInViewport();
    await search.fill('amber');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page).toHaveURL(/q=amber/);
    await expect(page.getByText('Amber synthetic result', { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('a late response cannot replace a newer committed query', async ({ browser }) => {
  let markStarted;
  let markSettled;
  const delay = { resolve: null, started: () => markStarted?.(), settled: () => markSettled?.() };
  const responseStarted = new Promise((resolve) => { markStarted = resolve; });
  const responseSettled = new Promise((resolve) => { markSettled = resolve; });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await installSyntheticServices(context, { delayedCatalogueResponse: delay });
  const page = await context.newPage();
  try {
    await signIn(page);
    const search = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
    await search.fill('cobalt');
    await search.press('Enter');
    await responseStarted;
    await search.fill('amber');
    await search.press('Enter');
    await expect(page).toHaveURL(/q=amber/);
    await expect(page.getByText('Amber synthetic result', { exact: true })).toBeVisible();
    delay.resolve?.();
    // The obsolete fetch may be cancelled; observe the intercepted handler
    // settling rather than requiring a response event on a cancelled request.
    await responseSettled;
    await expect(page).toHaveURL(/q=amber/);
    await expect(page.getByText('Amber synthetic result', { exact: true })).toBeVisible();
    await expect(page.getByText('Cobalt synthetic result', { exact: true })).toHaveCount(0);
  } finally {
    delay.resolve?.();
    await context.close();
  }
});

test('rapid typing followed by Enter cancels the previous debounce on both layouts', async ({ page, context }) => {
  await installSyntheticServices(context);
  await signIn(page);
  await page.clock.install();
  const search = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  await search.fill('cobalt');
  await search.fill('amber');
  await search.press('Enter');
  await page.clock.runFor(1000);
  await expect(page).toHaveURL(/q=amber/);
  await expect(page.locator('.catalog-page').getByText('Amber synthetic result', { exact: true })).toBeVisible();
  await expect(page.locator('.catalog-page').getByText('Cobalt synthetic result', { exact: true })).toHaveCount(0);
});

test('every Instore search image opens its matching preview without leaving the search or changing the basket', async ({ page, context }) => {
  await installSyntheticServices(context);
  await signIn(page);
  const search = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  await search.fill('soft toys');
  await search.press('Enter');
  const results = page.locator('.catalog-instore-grid');
  const images = results.getByRole('button', { name: /^View / });
  await expect(images.first()).toBeVisible();
  const count = await images.count();
  expect(count).toBeGreaterThan(1);
  const searchUrl = page.url();
  const basket = (page.viewportSize()?.width || 1440) < 901
    ? page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Cart', exact: true })
    : page.getByRole('button', { name: /^Open cart\./ }).first();
  const basketText = await basket.textContent();
  for (let index = 0; index < count; index += 1) {
    const name = (await images.nth(index).getAttribute('aria-label')).replace(/^View /, '');
    if (index % 2) {
      await images.nth(index).focus();
      await images.nth(index).press('Enter');
    } else {
      await images.nth(index).click();
    }
    await expect(page.getByRole('heading', { name, exact: true, level: 2 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
    await expect(page).toHaveURL(searchUrl);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('heading', { name, exact: true, level: 2 })).toHaveCount(0);
    await expect(basket).toHaveText(basketText);
  }
  await images.first().click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(searchUrl);
});

test('quick search offers live categories for typo families without broad qualifier matches', async ({ page, context }) => {
  await installSyntheticServices(context, { taxonomy: [
    { id: 'synthetic-toys', label: 'Synthetic Toys', children: [{ id: 'soft-toys', label: 'Soft Toys' }] },
    { id: 'synthetic-stationery', label: 'Stationery', children: [{ id: 'notebooks', label: 'Notebooks' }] },
  ] });
  await signIn(page);
  const search = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  await search.fill('sotf toys');
  const panel = page.locator('.header-search-dropdown:visible, .mobile-search-results:visible').first();
  await expect(panel.getByText('Browse categories', { exact: true })).toBeVisible();
  await expect(panel.getByRole('option', { name: /^Soft Toys\b/ })).toBeVisible();
  await search.fill('plush pen');
  await expect(panel.getByRole('option', { name: /^Soft Toys\b/ })).toHaveCount(0);
  await expect(panel).toContainText('No quick matches');
  await expect(panel.getByRole('button', { name: 'Search all products', exact: true })).toBeVisible();
  await search.fill('notepads');
  await expect(panel.getByRole('option', { name: /^Notebooks\b/ })).toBeVisible();
});

test('unchanged desktop search rebuilds suggestions after close and cold navigation', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await installSyntheticServices(context, {
    taxonomy: [{ id: 'synthetic-toys', label: 'Toys', children: [{ id: 'soft-toys', label: 'Soft Toys' }] }],
    catalogue: [product(100, 'Soft toy synthetic kangaroo')],
  });
  const page = await context.newPage();
  try {
    await signIn(page);
    const search = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
    const panel = page.locator('.header-search-dropdown');
    const assertSuggestions = async () => {
      await expect(panel.getByRole('option', { name: /^Soft Toys\b/ })).toBeVisible();
      await expect(panel.getByText('Soft toy synthetic kangaroo', { exact: true })).toBeVisible();
      await expect(panel).not.toContainText('No quick matches');
    };
    await search.fill('sotf toys');
    await assertSuggestions();
    await search.press('Escape');
    await expect(panel).toHaveCount(0);
    // Input remains focused: clicking it must reopen without typing.
    await search.click();
    await assertSuggestions();
    await page.locator('.header-search-premium__submit').click();
    await expect(page).toHaveURL(/q=sotf\+toys/);
    await page.reload();
    await expect(search).toHaveValue('sotf toys');
    await search.click();
    await assertSuggestions();
    await expect(page.getByRole('button', { name: /^Open cart\./ })).toHaveAttribute('aria-label', 'Open cart. 0 items. Order total R0.00.');
  } finally {
    await context.close();
  }
});

test('quick search names wrap and phone actions have usable touch targets', async ({ page, context }) => {
  const name = 'Amber synthetic extra long product description with colour size and variant details that must remain readable';
  await installSyntheticServices(context, { catalogue: [product(100, name)] });
  await signIn(page);
  await page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' }).fill('amber');
  const panel = page.locator('.header-search-dropdown:visible, .mobile-search-results:visible').first();
  await expect(panel.getByText(name, { exact: true })).toBeVisible();
  const text = panel.locator('.sp-product-name').first();
  expect(await text.evaluate((element) => getComputedStyle(element).whiteSpace)).toBe('normal');
  const add = panel.getByRole('button', { name: `Add ${name} to order` });
  const bounds = await add.boundingBox();
  expect(bounds.height).toBeGreaterThanOrEqual(44);
  expect(bounds.width).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('exact letter SKUs open their own colour even with a shared barcode', async ({ page, context }) => {
  const catalogue = ['HDP-AVE', 'HDP-BSAN', 'TLIFE-AVE', 'TLIFE-OPL'].map((sku, i) => {
    const barcode = i < 2 ? 'AK073' : 'AI191';
    const name = ['Hexagon Aventurine', 'Hexagon Blue Sand', 'Tree Aventurine', 'Tree Opal'][i];
    return { ...product(200 + i, name), id: sku, sku, websiteSku: sku, code: barcode, barcode,
      groupId: barcode, groupTitle: 'Stone group', groupPrimarySku: i < 2 ? 'HDP-AVE' : 'TLIFE-AVE' };
  });
  await installSyntheticServices(context, { catalogue, instore: [], strictIdentifiers: true });
  await signIn(page);
  const search = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  for (const index of [1, 0, 3]) {
    const { name, sku } = catalogue[index];
    if (!await search.isVisible()) {
      await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
    }
    await search.fill(sku.toLowerCase());
    if (index === 1) {
      await page.getByRole('option').filter({ hasText: name }).click({ timeout: 6000 });
      await expect(page).toHaveURL(/q=HDP-BSAN/i);
    } else await search.press('Enter');
    await page.getByRole('button', { name: 'View ' + name, exact: true }).click({ timeout: 6000 });
    await expect(page.getByRole('radio', { checked: true, name: new RegExp(sku) })).toBeVisible({ timeout: 4000 });
    await page.keyboard.press('Escape');
  }
});
