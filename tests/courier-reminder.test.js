import test from 'node:test';
import assert from 'node:assert/strict';
import { courierReminder } from '../api/courier-reminder.js';

test('only the approved account can request or cancel its one-time reminder', async () => {
  const entries = new Set();
  const service = () => ({
    from(name) {
      assert.equal(name, 'courier_resume_requests');
      return {
        select: () => ({ match: key => ({ maybeSingle: () => ({ data: entries.has(key.customer_id) }) }) }),
        upsert(key, options) {
          assert.equal(options.ignoreDuplicates, true);
          assert.deepEqual(Object.keys(key).sort(), ['closure_key', 'customer_id']);
          entries.add(key.customer_id);
          return {};
        },
        delete: () => ({ match: key => { entries.delete(key.customer_id); return {}; } }),
      };
    },
  });
  const res = { setHeader() {}, status(n) { this.code = n; return this; }, json: data => data, end() {} };
  const run = (method, id, open = true) => courierReminder(
    { method, body: { customer_id: 'another' } }, res, () => id && { customer: { id } }, service, open);
  await run('PUT', null);
  await run('POST', 'a');
  assert.equal(res.code, 405);
  await run('PUT', 'a', false);
  assert.equal(entries.size, 0);
  await run('PUT', 'a');
  await run('PUT', 'a');
  assert.deepEqual([...entries], ['a']);
  assert.equal((await run('GET', 'b')).requested, false);
  await run('DELETE', 'b');
  assert.equal((await run('GET', 'a')).requested, true);
  await run('DELETE', 'a');
  assert.equal(entries.size, 0);
});
