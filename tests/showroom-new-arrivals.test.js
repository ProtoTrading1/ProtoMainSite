import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewShowroomArrival } from '../lib/showroom-new-arrivals.mjs';
import { sortNewArrivals } from '../src/lib/newArrivalOrder.js';

const now = Date.parse('2026-12-02T16:00:00+02:00');
test('recent showroom additions appear without the manual New flag', () => {
  const rows = [
    {sku:'O-BOA2022',created_at:'2026-12-02T12:39:37.422691Z',is_new_arrival:false},
    {sku:'8-34',created_at:'2026-11-27T19:15:52.405635Z',is_new_arrival:false},
    {sku:'8613802523',created_at:'2026-11-26T22:39:41.776214Z',is_new_arrival:false},
  ];
  const before = structuredClone(rows);
  assert.ok(rows.every(row=>isNewShowroomArrival(row,now)));
  assert.deepEqual(rows,before);
});
test('the rollout boundary honours South African time and leaves earlier unmarked items out', () => {
  assert.equal(isNewShowroomArrival({created_at:'2026-11-01T21:59:59.999Z'},now),false);
  assert.equal(isNewShowroomArrival({created_at:'2026-11-01T22:00:00Z'},now),true);
  assert.equal(isNewShowroomArrival({created_at:'2026-10-30',updated_at:'2026-12-02'},now),false);
});
test('future additions join automatically and older additions do not expire after 30 days', () => {
  const later=Date.parse('2027-03-01T00:00:00Z');
  assert.equal(isNewShowroomArrival({created_at:'2026-11-02T10:00:00Z'},later),true);
  assert.equal(isNewShowroomArrival({created_at:'2027-02-28T10:00:00Z'},later),true);
  assert.equal(isNewShowroomArrival({created_at:'2027-02-28T10:00:00Z'},now),false);
});
test('existing curated marks survive and invalid or missing dates do not invent additions', () => {
  assert.equal(isNewShowroomArrival({is_new_arrival:true,created_at:'2020-01-01'},now),true);
  for(const created_at of [null,undefined,'','invalid'])assert.equal(isNewShowroomArrival({created_at},now),false);
});
test('Just Added remains newest first by showroom-added time, independent of stock/price edits', () => {
  const products=[{id:'older',createdAt:'2026-11-02T10:00:00Z',updatedAt:'2026-12-02T15:00:00Z'}, {id:'newest',createdAt:'2026-12-02T12:39:37Z'}, {id:'middle',createdAt:'2026-11-27T19:15:52Z'}];
  assert.deepEqual(sortNewArrivals(products).map(p=>p.id),['newest','middle','older']);
  assert.equal(products[0].id,'older');
});
