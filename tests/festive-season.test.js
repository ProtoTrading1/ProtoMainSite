import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { isFestiveSeason } from '../src/lib/festiveSeason.js';

test('the festive look ends by itself at the start of 4 January 2027 in Cape Town', () => {
  assert.equal(isFestiveSeason(Date.parse('2026-12-24T12:00:00+02:00')), true);
  assert.equal(isFestiveSeason(Date.parse('2027-01-03T23:59:59+02:00')), true);
  assert.equal(isFestiveSeason(Date.parse('2027-01-04T00:00:00+02:00')), false);
});

test('the festive look stays neutral: no Christmas greeting in its copy, styles or artwork', () => {
  const art = new URL('../src/assets/festive/', import.meta.url);
  const files = [
    new URL('../src/components/FestiveBanner.jsx', import.meta.url),
    new URL('../src/festive.css', import.meta.url),
    ...readdirSync(art).map((name) => new URL(name, art)),
  ];
  for (const file of files) assert.doesNotMatch(readFileSync(file, 'utf8'), /merry|christmas|x-?mas/i, file.pathname);
});

test('every festive style is scoped so the normal store is untouched when it ends', () => {
  const css = readFileSync(new URL('../src/festive.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((match) => match[1].trim()).filter((s) => s && !s.startsWith('@'));
  assert.ok(selectors.length > 10);
  for (const selector of selectors) assert.match(selector, /^\.festive(?:\b|-banner)/, selector);
});
