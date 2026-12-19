import test from 'node:test';
import assert from 'node:assert/strict';
import {completions} from '../../src/lib/searchCompletions.js';
import {fuzzyFilter} from '../../src/lib/fuzzySearch.js';
import {prepareInstoreSearch} from '../../lib/instore-discovery.mjs';
const rows = ['Flower beads blue 4mm','Flower beads red 6mm','Blue bracelet','FILP FILE 30 PAGES','FLIP FILE 50 PAGES','Pencils','Notebook'].map((name,i)=>({name,title:name,sku:'EX-'+i}));
for (const [query,expected] of [['flwoer beads blue 4mm',[0]],['braclet',[2]],['flip fikes',[3,4]],['flip file 30 pages',[3]],['pencisl',[5]],['notebok',[6]],['EX-2',[2]],['EX-23',[]]]) {
  test('reviewed spelling and exact identity '+query,()=>{
    for(const found of [fuzzyFilter(rows,query),rows.filter(prepareInstoreSearch(query,rows).matches)]){
      assert.deepEqual(found.map(p=>rows.indexOf(p)).sort(),expected);
    }
  });
}
test('predict only words present on matching results and preserve terms',()=>{
  assert.deepEqual(completions('blu',[],rows),['blue']);
  assert.deepEqual(completions('flwoer bea',rows),['flower beads']);
  assert.deepEqual(completions('EX-2',rows),[]);
  assert.deepEqual(completions('red brac',rows),[]);
  assert.deepEqual(completions('4mm blu',rows),[]);
  assert.deepEqual(completions('noteb',rows),['notebook']);
});
