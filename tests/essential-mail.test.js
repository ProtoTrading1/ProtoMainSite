import test from 'node:test';
import assert from 'node:assert/strict';
import { makeResetToken, verifyResetToken } from '../api/_password-reset.js';
import { sendTradeVerificationEmail } from '../api/_trade-email-verification.js';

test('customer links last one hour and existing links retain their expiry', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const args = ['user@example.test', 'test-only', 3];
  const old = makeResetToken(...args, 900000);
  const fresh = makeResetToken(...args);
  t.mock.timers.tick(899999);
  assert.equal(verifyResetToken(old, args[1]).v, 3);
  t.mock.timers.tick(2);
  assert.throws(() => verifyResetToken(old, args[1]), /expired/);
  t.mock.timers.tick(3599999 - 900001);
  assert.throws(() => verifyResetToken(old, args[1]), /expired/);
  assert.equal(verifyResetToken(fresh, args[1]).v, 3);
  t.mock.timers.tick(2);
  assert.throws(() => verifyResetToken(fresh, args[1]), /expired/);
});

test('verification ignores campaign sender and routes replies to support', async () => {
  process.env.BREVO_API_KEY = 'test';
  process.env.BREVO_SENDER_EMAIL = 'marketing@example.test';
  const client = { auth: { admin: { generateLink: async () => ({ data: { user: { id: 'u' }, properties: { hashed_token: 'proof' } } }) } } };
  await sendTradeVerificationEmail({ client, userId: 'u', email: 'user@example.test', name: 'Test',
    fetcher: async (_, init) => {
      const body = JSON.parse(init.body);
      assert.equal(body.sender.email, 'notifications@proto.co.za');
      assert.equal(body.replyTo.email, 'online@proto.co.za');
      return { ok: true };
    } });
});
