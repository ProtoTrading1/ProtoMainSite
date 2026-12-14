import test from 'node:test';
import assert from 'node:assert/strict';
import { instoreNoteState, requiresInstoreNote } from '../src/lib/instoreNote.js';

test('only In-store beads require notes, including single-colour and stone beads', () => {
  const item = { isExtendedRange: true, category: 'Beads' };
  for (const title of ['BLUE SEED BEADS', 'METAL BEAD', 'GLASS BEADS 8MM']) {
    assert.equal(requiresInstoreNote({ ...item, title }), true);
    assert.equal(requiresInstoreNote({ title }), false);
  }
  assert.equal(requiresInstoreNote({ ...item, sku: '8613000635', title: 'S/PRECIOUS STONES 2mm' }), true);
  for (const title of ['BEAD CAP', 'CHARM', 'WOODEN BEAD BRACELET', 'BEAD GLUE', 'PINS']) {
    assert.equal(requiresInstoreNote({ ...item, title }), false);
  }
  assert.equal(requiresInstoreNote({ ...item, sku: '8613100001', title: 'STONE PENDANT' }), false);
});

test('a selected colour alone or invisible text cannot fill the required note', () => {
  for (const value of ['', '   ', '\n\t', '\u200b', undefined]) {
    assert.equal(instoreNoteState(value, 'Blue').preference, '');
  }
  assert.equal(instoreNoteState('  Any colour  ').preference, 'Any colour');
  assert.equal(instoreNoteState('BLUE', 'Blue').preference, 'BLUE');
  assert.equal(instoreNoteState('Dark shade', 'Blue').preference, 'Blue; Dark shade');
});

test('never truncate the customer note or exceed the basket line limit', () => {
  assert.equal(instoreNoteState('x'.repeat(240)).preference.length, 240);
  assert.deepEqual(instoreNoteState('x'.repeat(240), 'Blue'), { preference: '', excess: 6 });
});
