import test from 'node:test';
import assert from 'node:assert/strict';
import { instoreNoteState } from '../src/lib/instoreNote.js';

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
