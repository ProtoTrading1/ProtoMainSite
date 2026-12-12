import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const root = process.cwd();
const header = readFileSync(join(root, 'src/components/Header.jsx'), 'utf8');
const categoryLanding = readFileSync(join(root, 'src/components/CategoryLanding.jsx'), 'utf8');
const products = readFileSync(join(root, 'src/lib/products.js'), 'utf8');

test('committing a header search clears a stale department route', () => {
  // #179 moved the route-clear out of the typing debounce and onto the
  // explicit commit paths. The guarantee is unchanged for the customer:
  // while typing, results already span the whole catalogue (products.js
  // bypasses the department filter whenever a search term exists — asserted
  // below), and the moment a search is committed the department route is
  // cleared so the breadcrumb cannot claim otherwise.
  const commitBlock = header.slice(
    header.indexOf('const commitSearch'),
    header.indexOf('}', header.indexOf('setSearchOpen(false)', header.indexOf('const commitSearch'))),
  );
  assert.match(commitBlock, /catalogueSearchRoute\(term\)/, 'Enter-committed search builds a shareable root route');
  const pickBlock = header.slice(
    header.indexOf('const pickProduct'),
    header.indexOf('const pickCategory'),
  );
  assert.match(pickBlock, /catalogueSearchRoute\(directCode\)/, 'picking a product suggestion builds a shareable root route');
});

test('global text search uses the full catalogue and explicit prefix routes retain category filters', () => {
  assert.match(products, /const isCategoryBrowse = categoryPath\.length && !hasSearch/);
  assert.match(products, /if \(\(!hasSearch \|\| prefix\) && !isCategoryBrowse\) \{\s*products = applyPathFilter\(products, categoryPath\);/);
});

test('subcategory type count uses singular copy for one child', () => {
  assert.match(
    categoryLanding,
    /\{sub\.children\.length\} \{sub\.children\.length === 1 \? 'type' : 'types'\}/,
  );
});
