import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(file, 'utf8');
const guides = ['beads', 'stationery', 'packaging', 'arts-and-crafts', 'toys', 'beauty', 'fashion', 'homeware', 'confectionery', 'jewellery', 'party-supplies', 'hardware', 'textiles', 'haberdashery', 'bag-belt-components', 'electronics', 'automotive', 'african-products'];
for (const category of guides) {
  const path = '/wholesale-' + category;
  const url = 'https://www.proto.co.za' + path;

  test(category + ' trade guide is static, linked and routed before the SPA', () => {
    const html = read('public' + path + '.html');
    const routes = JSON.parse(read('vercel.json')).rewrites;
    const index = routes.findIndex(r => r.source === path);
    assert.ok(index >= 0 && index < routes.findIndex(r => r.source === '/(.*)'));
    assert.deepEqual(routes[index], { source: path, destination: path + '.html' });
    assert.ok(read('src/components/landing/LandingDepartmentsSection.jsx').includes(path));
    assert.ok(html.includes('rel="canonical" href="' + url + '"'));
    assert.match(html, /<h1>Wholesale(?: |<br>).+<\/h1>/);
    if (['beads', 'stationery'].includes(category)) assert.ok(html.includes((category === 'beads' ? 'Wholesale ' : 'Wholesale<br>') + category));
    assert.match(html, /<meta name="description" content="[^"]+">/);
    for (const [, slug] of html.matchAll(/href="\/wholesale-([a-z-]+)"/g)) {
      assert.ok(guides.includes(slug));
    }
    assert.match(html, /Approved trade account required/);
    assert.equal(html.match(/href="\/#lp-apply"/g)?.length, 2);
    const tracker = '<script defer src="/seo-visit.js"></script>';
    assert.ok(html.includes(tracker));
    assert.equal(html.match(/id="seo-choice" hidden/g)?.length, 1);
    assert.doesNotMatch(html.replace(tracker, ''), /<script|<form|\/api\/|supabase|noindex|schema.org\/Offer|R\d|&amp;nbsp;/i);
    for (const [, src] of html.matchAll(/src="([^"]+)"/g)) assert.ok(read('public' + src));
    assert.deepEqual([...read('public/sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]), guides.map(slug => 'https://www.proto.co.za/wholesale-' + slug));
    assert.match(read('public/robots.txt'), /Sitemap: https:\/\/www\.proto\.co\.za\/sitemap\.xml/);
  });
}
