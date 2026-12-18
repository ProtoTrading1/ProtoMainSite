import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordPolicyError, passwordRequirements } from '../src/lib/passwordPolicy.js';

test('rejects short or incomplete passwords', () => {
  for (const password of ['', 'Ab1!short', 'abcdefghij', '1234567890', 'Abcdefgh12', 'abcdefgh1!']) {
    assert.ok(passwordPolicyError(password));
  }
});
test('accepts a strong ten-character password', () => {
  assert.equal(passwordPolicyError('River!an42'), '');
  assert.ok(passwordRequirements('River!an42').every(rule => rule.met));
});
