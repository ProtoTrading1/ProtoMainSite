import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(file, 'utf8');
for (const category of ['beads', 'stationery']) {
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
    assert.ok(html.includes('<h1>Wholesale' + (category === 'beads' ? ' ' : '<br>') + category));
    assert.match(html, /Approved trade account required/);
    assert.equal(html.match(/href="\/#lp-apply"/g)?.length, 2);
    assert.doesNotMatch(html, /<script|<form|\/api\/|supabase|noindex|schema.org\/Offer|R\d/i);
    for (const [, src] of html.matchAll(/src="([^"]+)"/g)) assert.ok(read('public' + src));
    assert.deepEqual([...read('public/sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]), ['https://www.proto.co.za/wholesale-beads', 'https://www.proto.co.za/wholesale-stationery']);
    assert.match(read('public/robots.txt'), /Sitemap: https:\/\/www\.proto\.co\.za\/sitemap\.xml/);
  });
}
