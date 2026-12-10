import { expect, test } from '@playwright/test';
import { catalogueProducts, installAccessibilityServices, signInCatalogue, TEST_EMAIL, TEST_PASSWORD } from './helpers/accessibility-services.js';
import { fulfillStockFixture } from './helpers/live-stock-fixture.js';
const make = (id, name, extra = {}) => ({ ...catalogueProducts[0], id, sku: id, code: id, barcode: id, name, title: name, schoolCollection: { ready: true }, categoryPath: ['Stationery', 'School & Office'], image: '/school-fixture.svg', ...extra });
const rows = [
  make('BOOK-TEST', 'A4 COLLEGE UNRULED EXERCISE BOOK | 72 PAGES | PACK OF 20', { unitsOfIssue: '20PC' }),
  make('GLUE-TEST', 'MOTARRO GLUE STICK | 36g'),
  make('ZERO-TEST', 'EXERCISE BOOK | OUT OF STOCK', { stockOnHand: 0, stockQty: 0 }),
  make('UNKNOWN-TEST', 'EXERCISE BOOK | STOCK UNKNOWN', { stockOnHand: null, stockQty: null, stockSource: 'unavailable', stockCheckedAt: null }),
  make('INCOMING-TEST', 'EXERCISE BOOK | INCOMING', { stockOnHand: 0, stockQty: 0, availability: { state: 'incoming', canOrder: false, label: 'On the way' } }),
  make('NEW-TEST', 'JUST ADDED NOTEBOOK', { isNew: true }),
  make('ORDINARY-TEST', 'OFFICE DESKBELL'),
];

async function installSchoolServices(context) {
  await installAccessibilityServices(context, { products: rows });
  await context.route('**/school-fixture.svg', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="300" viewBox="0 0 360 300"><rect width="360" height="300" fill="#fffaf0"/><rect x="100" y="40" width="160" height="190" rx="8" fill="#7f1d1d"/><path d="M125 40V230M145 85H230M145 110H230M145 135H210" stroke="#e8bd6a" stroke-width="5"/><text x="180" y="268" text-anchor="middle" fill="#7f1d1d" font-family="sans-serif" font-size="14">SYNTHETIC TEST ITEM</text></svg>',
  }));
}

async function openSchool(page) {
  const tip = page.getByRole('button', { name: 'Dismiss search tip' });
  if (await tip.isVisible()) await tip.click();
  if ((page.viewportSize()?.width || 1440) < 901) {
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Categories', exact: true }).click();
    await page.getByRole('dialog', { name: 'Browse categories' }).getByRole('button', { name: 'Back to School', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Browse categories' })).toHaveCount(0);
  } else await page.locator('.header-nav').getByRole('button', { name: 'Back to School', exact: true }).click();
}

test('school categories stay populated after stock proof expires and recover from a fresh read', async ({ page, context }) => {
  await page.clock.install();
  await installSchoolServices(context);
  let catalogueReads = 0;
  await context.route('**/api/products**', async route => {
    catalogueReads += 1;
    await fulfillStockFixture(route, rows);
  });
  await signInCatalogue(page);
  await openSchool(page);
  const nav = page.getByRole('navigation', { name: 'School supply categories' });
  await expect(nav.getByRole('button', { name: 'Books', exact: true })).toBeVisible();
  await expect(page.locator('.catalog-page').getByText(rows[0].name, { exact: true })).toBeVisible();
  const before = catalogueReads;
  await page.clock.fastForward(31_000);
  await nav.getByRole('button', { name: 'Books', exact: true }).click();
  await expect(page.locator('.catalog-page').getByText(rows[0].name, { exact: true })).toBeVisible();
  await expect.poll(() => catalogueReads).toBeGreaterThan(before);
  await nav.getByRole('button', { name: 'Glue & adhesives', exact: true }).click();
  await expect(page.locator('.catalog-page').getByText(rows[1].name, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No school supplies match your search.' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Reset school filters' }).click();
  await expect(nav.getByRole('button', { name: 'All school supplies', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.catalog-page').getByText(rows[0].name, { exact: true })).toBeVisible();
});

test('expired school stock plus a failed refresh keeps menus visible and retries instead of reporting no matches', async ({ page, context }) => {
  await page.clock.install();
  await installSchoolServices(context);
  let offline = false, catalogueReads = 0;
  await context.route('**/api/products**', route => {
    catalogueReads += 1;
    return offline
    ? route.fulfill({ status: 503, json: { error: 'Synthetic unavailable catalogue' } })
    : fulfillStockFixture(route, rows);
  });
  await signInCatalogue(page);
  await openSchool(page);
  await expect(page.locator('.catalog-page').getByText(rows[0].name, { exact: true })).toBeVisible();
  offline = true;
  await page.clock.fastForward(31_000);
  const nav = page.getByRole('navigation', { name: 'School supply categories' });
  await nav.getByRole('button', { name: 'Books', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'We couldn’t refresh Back to School.' })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Glue & adhesives', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No school supplies match your search.' })).toHaveCount(0);
  const readsAtError = catalogueReads;
  await page.clock.fastForward(2_000);
  await expect(page.getByRole('button', { name: 'Retry Back to School', exact: true })).toBeVisible();
  expect(catalogueReads).toBe(readsAtError);
  offline = false;
  await page.getByRole('button', { name: 'Retry Back to School', exact: true }).click();
  await expect(page.locator('.catalog-page').getByText(rows[0].name, { exact: true })).toBeVisible();
});

test('school discovery waits through a slow catalogue refresh without a premature twenty-second error', async ({ page, context }) => {
  await page.clock.install();
  await installSchoolServices(context);
  let slow = false, release, requested;
  const pending = new Promise(resolve => { requested = resolve; });
  await context.route('**/api/products**', async route => {
    if (slow) {
      requested();
      await new Promise(resolve => { release = resolve; });
    }
    await fulfillStockFixture(route, rows);
  });
  await signInCatalogue(page);
  const initialSchoolRead = page.waitForResponse(response => { const url = new URL(response.url()); return url.pathname === '/api/products' && url.searchParams.get('collection') === 'back-to-school'; });
  await openSchool(page);
  await initialSchoolRead;
  await expect(page.locator('.catalog-page').getByText(rows[0].name, { exact: true })).toBeVisible();
  slow = true;
  await page.clock.fastForward(31_000);
  await page.getByRole('navigation', { name: 'School supply categories' }).getByRole('button', { name: 'Books', exact: true }).click();
  await pending;
  await page.clock.fastForward(21_000);
  await expect(page.getByRole('heading', { name: 'We couldn’t refresh Back to School.' })).toHaveCount(0);
  await expect(page.locator('.school-loading-status')).toBeVisible();
  slow = false;
  release();
  await expect(page.locator('.school-loading-status')).toHaveCount(0);
  await expect(page.locator('.catalog-page').getByText(rows[0].name, { exact: true })).toBeVisible();
});

test('a successful response with expired stock proof settles on Retry without repeated requests', async ({ page, context }) => {
  await page.clock.install();
  await installSchoolServices(context);
  let expired = false, reads = 0;
  await context.route('**/api/products**', async route => {
    reads += 1;
    const now = await page.evaluate(() => Date.now());
    const products = expired ? rows.map(row => ({ ...row, stockSource: 'positill_live', stockCheckedAt: new Date(now - 31_000).toISOString(), stockUnitConfigured: true })) : rows;
    await fulfillStockFixture(route, products);
  });
  await signInCatalogue(page);
  await openSchool(page);
  await expect(page.locator('.catalog-page').getByText(rows[0].name, { exact: true })).toBeVisible();
  expired = true;
  await page.clock.fastForward(31_000);
  await page.getByRole('navigation', { name: 'School supply categories' }).getByRole('button', { name: 'Books', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'We couldn’t refresh Back to School.' })).toBeVisible();
  const settledReads = reads;
  await page.clock.fastForward(2_000);
  await expect(page.getByRole('button', { name: 'Retry Back to School', exact: true })).toBeVisible();
  expect(reads).toBe(settledReads);
  expired = false;
  await page.getByRole('button', { name: 'Retry Back to School', exact: true }).click();
  await expect(page.locator('.catalog-page').getByText(rows[0].name, { exact: true })).toBeVisible();
});

test('cold-cache offline Retry makes one bounded attempt and can recover', async ({ page, context }) => {
  await installSchoolServices(context);
  let offline = true, reads = 0;
  await context.route('**/api/products**', route => {
    reads += 1;
    return offline ? route.fulfill({ status: 503, json: { error: 'Synthetic cold outage' } }) : fulfillStockFixture(route, rows);
  });
  await page.goto('/');
  await page.getByRole('button', { name: /sign in/i }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Welcome back.' });
  await dialog.getByPlaceholder('name@business.co.za').fill(TEST_EMAIL);
  await dialog.locator('input[type="password"]').fill(TEST_PASSWORD);
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: /my profile/i })).toBeVisible();
  await openSchool(page);
  await expect(page.getByRole('heading', { name: 'We couldn’t refresh Back to School.' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  const before = reads;
  await page.getByRole('button', { name: 'Retry Back to School', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'We couldn’t refresh Back to School.' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(reads).toBe(before + 1);
  offline = false;
  await page.getByRole('button', { name: 'Retry Back to School', exact: true }).click();
  await expect(page.locator('.catalog-page').getByText(rows[0].name, { exact: true })).toBeVisible();
});

test('product menus, wholesale packs, availability separation, refresh and clean reset', async ({ page, context }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await installSchoolServices(context);
  await signInCatalogue(page);
  await openSchool(page);
  await expect(page).toHaveURL(/collection=back-to-school/);
  const grid = page.locator('.catalog-page');
  await expect(grid.getByText(rows[0].name, { exact: true })).toBeVisible();
  await expect(grid.getByText(rows[1].name, { exact: true })).toBeVisible();
  await expect(grid.getByText(rows[2].name, { exact: true })).toHaveCount(0);
  await expect(grid.getByText(rows[3].name, { exact: true })).toHaveCount(0);
  await expect(grid.getByText(rows[4].name, { exact: true })).toHaveCount(0);
  await expect(grid.getByText(rows[6].name, { exact: true })).toHaveCount(0);
  const nav = page.getByRole('navigation', { name: 'School supply categories' });
  const booksButton = nav.getByRole('button', { name: 'Books', exact: true });
  await booksButton.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('navigation', { name: 'Book types' }).getByRole('button', { name: 'College books', exact: true }).click();
  await expect(grid.getByText(rows[1].name, { exact: true })).toHaveCount(0);
  await expect(grid.getByText(rows[0].name, { exact: true })).toBeVisible();
  const bookCard = grid.locator('.product-card').filter({ hasText: rows[0].name });
  await expect(bookCard.locator('.pc-order-quantity')).toContainText(/20/);
  await bookCard.getByRole('button', { name: 'Add to Cart', exact: true }).click();
  await expect(bookCard).toContainText(/In Your Order: 1/i);
  await page.reload();
  await expect(page.getByRole('button', { name: 'College books', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Reset school filters' }).click();
  await page.getByRole('combobox', { name: 'Availability', exact: true }).selectOption('needs-checking');
  await expect(grid.getByText(rows[2].name, { exact: true })).toBeVisible();
  await expect(grid.getByText(rows[3].name, { exact: true })).toBeVisible();
  await expect(grid.getByText(rows[4].name, { exact: true })).toBeVisible();
  await expect(grid.getByText(rows[0].name, { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Reset school filters' }).click();
  await expect(page).not.toHaveURL(/schoolCategory|schoolBookType|schoolAvailability/);
  await expect(page.getByRole('combobox', { name: 'Availability', exact: true })).toHaveValue('available');
  await grid.getByRole('button', { name: 'All products', exact: true }).click();
  await expect(page).not.toHaveURL(/collection=/);
  await expect(grid.getByText(rows[6].name, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
test('header search finds products outside Back to School and its filters', async ({ page, context }) => {
  const ordinaryProduct = make('DESK-042', 'OFFICE DESKBELL');
  const products = [...rows.slice(0, 6), ordinaryProduct];
  await installAccessibilityServices(context, { products });
  await context.route('**/api/products?identifier=*', route => {
    const query = new URL(route.request().url()).searchParams.get('identifier');
    return fulfillStockFixture(route, products.filter(product => product.sku === query));
  });
  await signInCatalogue(page);
  const mobile = (page.viewportSize()?.width || 1440) < 901;
  const input = page.getByRole('combobox', { name: 'Search by product name, SKU or barcode' });
  const result = page.locator('.catalog-page').getByRole('heading', { name: ordinaryProduct.name, exact: true });
  const openFilteredSchoolSearch = async () => {
    await openSchool(page);
    const categories = page.getByRole('navigation', { name: 'School supply categories' });
    await categories.getByRole('button', { name: 'Glue & adhesives', exact: true }).click();
    await expect(page).toHaveURL(/collection=back-to-school.*schoolCategory=glue/);
    await expect(result).toHaveCount(0);
    if (mobile) {
      await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
    }
  };

  await openFilteredSchoolSearch();
  await input.fill(ordinaryProduct.sku);
  const listbox = page.getByRole('listbox', { name: mobile ? 'Mobile search suggestions' : 'Search suggestions' });
  await listbox.getByText(ordinaryProduct.name, { exact: true }).click();
  await expect(page).toHaveURL(mobile ? /#\/\?q=OFFICE\+DESKBELL$/ : /#\/\?q=DESK-042$/);
  await expect(result).toBeVisible();

  await openFilteredSchoolSearch();
  await input.fill(ordinaryProduct.name);
  await input.press('Enter');
  await expect(page).toHaveURL(/#\/\?q=OFFICE\+DESKBELL$/);
  await expect(result).toBeVisible();
});

test('exact identifier searches stay in school collection and category', async ({ page, context }) => {
  await installSchoolServices(context);
  await context.route('**/api/products?identifier=*', route => {
    const query = new URL(route.request().url()).searchParams.get('identifier');
    return fulfillStockFixture(route, rows.filter(row => row.sku === query));
  });
  await signInCatalogue(page);
  await page.goto('/#/?collection=back-to-school&schoolCategory=glue&q=BOOK-TEST');
  await expect(page.locator('.catalog-page').getByText(rows[0].name, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'No school supplies match your search.' })).toBeVisible();
  await page.goto('/#/?collection=back-to-school&q=ORDINARY-TEST');
  await expect(page.locator('.catalog-page').getByText(rows[6].name, { exact: true })).toHaveCount(0);
});

// Auth and API failures are synthetic; no production credentials or writes.
test('school collection can recover from catalogue failure', async ({ page, context }) => {
  await installSchoolServices(context);
  let fail = true;
  await context.route('**/api/products**', route => fail
    ? route.fulfill({ status: 503, json: { error: 'Synthetic outage' } })
    : fulfillStockFixture(route, rows));
  await page.goto('/');
  await page.getByRole('button', { name: /sign in/i }).first().click();
  const login = page.getByRole('dialog', { name: 'Welcome back.' });
  await login.getByRole('textbox').first().fill(TEST_EMAIL);
  await login.locator('input[type="password"]').fill(TEST_PASSWORD);
  await login.getByRole('button', { name: 'Sign in', exact: true }).click();
  await openSchool(page);
  await expect(page.getByRole('heading', { name: 'We couldn’t refresh Back to School.' })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Retry Back to School', exact: true }).click();
  await expect(page.locator('.catalog-page').getByText(rows[1].name, { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/collection=back-to-school/);
});

test('school menus fit common viewports', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium', 'One viewport sweep covers desktop and phone sizes.');
  await installSchoolServices(context);
  await signInCatalogue(page);
  await openSchool(page);
  for (const width of [1440, 1100, 1024, 950, 768, 390, 360]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1400 : 1000 });
    const tip = page.getByRole('button', { name: 'Dismiss search tip' });
    if (await tip.isVisible()) await tip.click();
    await expect(page.getByRole('navigation', { name: 'School supply categories' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if ([1440, 390].includes(width)) {
      await page.screenshot({ path: testInfo.outputPath(`synthetic-school-${width}.png`), fullPage: true });
      if (width === 390) {
        await page.locator('.product-card').first().scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath('synthetic-school-mobile-products.png'), fullPage: true });
      }
    }
  }
});

test('reviewed wider product types retain their catalogue identity and selling packs', async ({ page, context }) => {
  const reviewed = [
    make('TEST-HIGHLIGHTERS', 'MOTARRO HIGHLIGHTERS - 3PCS', { unitsOfIssue: 'CARD,3', schoolCollection: { ready: true, category: 'writing' } }),
    make('TEST-DISPLAY-FILE', 'SYNTHETIC DISPLAY BOOK 30PG', { schoolCollection: { ready: true, category: 'accessories' } }),
    make('TEST-CALCULATOR', 'Synthetic Calculator 8 Digit', { schoolCollection: { ready: true, category: 'accessories' } }),
    make('TEST-WHITE-GLUE', 'SYNTHETIC WHITE GLUE - 120ml', { schoolCollection: { ready: true, category: 'glue' } }),
    make('TEST-PLANNER', '2027 DIARY A5 HARD COVER IVORY', { barcode: 'TEST-PLANNER-POOL', schoolCollection: { ready: true, category: 'books' } }),
    make('TEST-EXAM-PAD', 'A4 EXAM PADS 80PG PACK,5', { unitsOfIssue: '5PC' }),
  ];
  await installAccessibilityServices(context, { products: reviewed });
  await signInCatalogue(page);
  await page.goto('/#/?collection=back-to-school&schoolCategory=writing');
  const grid = page.locator('.catalog-page');
  await expect(grid.getByRole('button', { name: `View ${reviewed[0].name}`, exact: true })).toBeVisible();
  await expect(grid.locator('.product-card').filter({ hasText: 'SKU: TEST-HIGHLIGHTERS' }).locator('.pc-order-quantity')).toContainText(/3/);
  await page.goto('/#/?collection=back-to-school&schoolCategory=accessories');
  await expect(grid.getByRole('button', { name: `View ${reviewed[1].name}`, exact: true })).toHaveCount(0);
  await expect(grid.getByRole('button', { name: `View ${reviewed[2].name}`, exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'School supply categories' }).getByRole('button', { name: 'Files', exact: true }).click();
  await expect(grid.getByRole('button', { name: `View ${reviewed[1].name}`, exact: true })).toBeVisible();
  await expect(grid.getByRole('button', { name: `View ${reviewed[2].name}`, exact: true })).toHaveCount(0);
  await expect(grid.getByRole('button', { name: `View ${reviewed[0].name}`, exact: true })).toHaveCount(0);
  await page.goto('/#/?collection=back-to-school&schoolCategory=glue');
  await expect(grid.getByRole('button', { name: `View ${reviewed[3].name}`, exact: true })).toBeVisible();
  await page.goto('/#/?collection=back-to-school&schoolCategory=books&schoolBookType=other');
  await expect(grid.getByRole('button', { name: `View ${reviewed[4].name}`, exact: true })).toBeVisible();
  await expect(grid.locator('.product-card')).toHaveCount(1);
  await page.getByRole('navigation', { name: 'Book types' }).getByRole('button', { name: 'Exam pads', exact: true }).click();
  await expect(grid.getByRole('button', { name: `View ${reviewed[5].name}`, exact: true })).toBeVisible();
  await expect(grid.locator('.product-card')).toHaveCount(1);
});

test('unconfigured collection reports unavailability and offers a clean catalogue exit', async ({ page, context }) => {
  await installAccessibilityServices(context, { products: rows.map(row => ({ ...row, schoolCollection: { ready: false, excluded: true } })) });
  await signInCatalogue(page);
  await openSchool(page);
  await expect(page.getByRole('heading', { name: 'We couldn’t refresh Back to School.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No school supplies match your search.' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Browse all products', exact: true }).click();
  await expect(page).not.toHaveURL(/collection=/);
  await expect(page.locator('.product-card').first()).toBeVisible();
});
