import test from 'node:test';
import assert from 'node:assert/strict';
import { pairings } from '../../src/lib/searchPairings.js';
import { fuzzyFilter } from '../../src/lib/fuzzySearch.js';
import { applyShowroomStock, showroomStockTarget } from '../../src/lib/showroomStockObservation.js';
const item=(sku,name)=>({sku,id:sku,name,stockQty:5});
const bead=item('8612800082','Ceramic beads');
const rings=item('R1','Jump rings');
test('exact search can suggest accessories without adjacent code substitution',()=>{
 assert.deepEqual(pairings(bead.sku,[bead],[bead,rings]).map(p=>p.sku),['R1']);
 assert.deepEqual(pairings('8612800182',[],[bead,rings]),[]);
});
test('skip visible matches, hidden and out of stock suggestions',()=>{
 assert.deepEqual(pairings('beads',[bead,rings],[rings,{...item('a','Clasps'),stockQty:0},{...item('b','Beading wire'),listing_control:{status:'hidden'}}]),[]);
});
test('product type ranking preserves exact codes',()=>{
 const nails=item('FN45044','Charming Nails With Glue'), charm=item('C','Metal Charm');
 assert.deepEqual(fuzzyFilter([nails,charm],'charms'),[charm]);
 assert.deepEqual(fuzzyFilter([nails,charm],'FN45044'),[nails]);
 const earrings=item('E','Silver Earrings');
 assert.equal(fuzzyFilter([item('T','Earrings display tags'),earrings],'earings')[0],earrings);
});
test('pending stock message keeps ordering guard and distinct failure state',()=>{
 const pool=showroomStockTarget(bead).pool;
 const pending=applyShowroomStock(bead,{[pool]:{status:'checking'}});
 assert.equal(pending.availability.label,'Checking availability…');
 assert.equal(pending.availability.canOrder,false);
 assert.equal(applyShowroomStock(bead,{[pool]:{status:'unavailable'}}).availability.label,'Unable to verify stock');
});
