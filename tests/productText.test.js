import test from 'node:test';
import assert from 'node:assert/strict';
import { displayProductText } from '../src/lib/productText.js';

test('BAS005-250 and BON-SC show literal ampersands on cards and details', () => {
  assert.equal(displayProductText('BODY BUTTERS: PEPPER TREE | MILK &amp; HONEY (BAS005)'),
    'BODY BUTTERS: PEPPER TREE | MILK & HONEY (BAS005)');
  assert.equal(displayProductText('BONBONS 170g PACK | STRAWBERRIES &amp; CREAM FLAVOUR (BONBONS)'),
    'BONBONS 170g PACK | STRAWBERRIES & CREAM FLAVOUR (BONBONS)');
});

test('keeps ordinary ampersands and unrelated entities intact', () => {
  assert.equal(displayProductText('A & B &AMP; C &lt; D'), 'A & B & C &lt; D');
});
