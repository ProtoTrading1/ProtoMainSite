import test from 'node:test';
import assert from 'node:assert/strict';
import {fuzzyFilter} from '../../src/lib/fuzzySearch.js';
import {prepareInstoreSearch} from '../../lib/instore-discovery.mjs';
import {searchCandidatePattern} from '../../lib/search-normalization.mjs';
const products=['9×11cm 100 PCS','9×11cm 100pcs','9×11cm 100 pieces','9×11cm 1000pcs','9×11cm 100mm 50pcs','9×11.5cm 100pcs'].map((name,i)=>({name,title:name,sku:'Q'+i}));
for(const q of ['9 X 11cm 100pcs','9x11cm 100 pcs','9×11cm 100 pieces']){
  test(q,()=>{
    for(const result of [fuzzyFilter(products,q),products.filter(prepareInstoreSearch(q,products).matches)])assert.deepEqual(result.map(x=>x.sku).sort(),['Q0','Q1','Q2']);
  });
}
test('legacy index admits compact and separated counts',()=>{
  assert.deepEqual(['100','pcs'].map(searchCandidatePattern),['% 100%','% 100%p%']);
  assert.equal(searchCandidatePattern('pcs'),'% pcs%');
});

test('compact count alone preserves exact identifier priority and excludes unrelated counts', () => {
  const exact = {sku:'100PCS',name:'Exact model'};
  const rows = [...products, exact];
  const search = prepareInstoreSearch('100pcs',rows);
  for(const result of [fuzzyFilter(rows,'100pcs'),rows.filter(search.matches).sort(search.compare)]) {
    assert.equal(result[0],exact);
    assert.deepEqual(result.slice(1).map(p=>p.sku).sort(),['Q0','Q1','Q2','Q5']);
  }
});

test('repeated mesh and piece numbers keep a compact index anchor', async () => {
  const {catalogueSearchPatternSets} = await import('../../api/_instore-catalogue.js');
  const patterns = catalogueSearchPatternSets('100 mesh 100pcs');
  assert.ok(patterns.some(set=>set.includes('% 100%p%') && !set.includes('% pcs%')));
});
