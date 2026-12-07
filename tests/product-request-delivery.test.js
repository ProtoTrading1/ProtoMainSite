import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/product-request.js';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=';

function fixture(t, { approved = true, authenticated = true, recipient = 'online@proto.co.za' } = {}) {
  const env = {
    VITE_SUPABASE_URL: 'https://product-request-test.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'synthetic-service-key',
    BREVO_API_KEY: 'synthetic-mail-key',
    ORDER_TO_EMAIL: recipient,
  };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const address = String(url);
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (address === `${env.VITE_SUPABASE_URL}/auth/v1/user`) {
      return authenticated ? json({ id: '11111111-1111-4111-8111-111111111111', email: 'buyer@example.invalid' }) : json({ message: 'Invalid token' }, 401);
    }
    if (address.startsWith(`${env.VITE_SUPABASE_URL}/rest/v1/customers?`)) {
      return json({ id: '11111111-1111-4111-8111-111111111111', role: 'customer', is_approved: approved, business_name: 'Test buyer' });
    }
    if (address === `${env.VITE_SUPABASE_URL}/rest/v1/rpc/check_rate_limit`) return json({ allowed: true });
    if (address === 'https://api.brevo.com/v3/smtp/email') {
      const body = JSON.parse(init.body);
      sent.push(body);
      // Model the actual provider rejection seen in production, without sending mail.
      return /\.(jpg|jpeg|png|webp|gif)$/i.test(body.attachment[0].name)
        ? json({ messageId: 'synthetic-message' }, 201)
        : json({ code: 'invalid_parameter', message: 'Unsupported file format' }, 400);
    }
    throw new Error(`Unexpected test network destination: ${address}`);
  });
  const res = { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; }, setHeader(key, value) { this.headers[key] = value; }, json(body) { this.body = body; return this; }, end() { return this; } };
  const req = { method: 'POST', headers: { authorization: 'Bearer synthetic-session', 'x-real-ip': '192.0.2.10' }, body: { description: 'Test product enquiry', qty: '100', imageBase64: png, imageName: `copy_of_simple_modern_aesthetic_fashion_brand_photo_collage_instagram_post_${'2026'.repeat(15)}.png`, imageType: 'image/png' } };
  return { req, res, sent };
}

test('the actual request handler delivers a long-filename PNG without losing its extension', async t => {
  const { req, res, sent } = fixture(t);
  await handler(req, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true });
  assert.equal(sent.length, 1);
  assert.ok(sent[0].attachment[0].name.length <= 80);
  assert.match(sent[0].attachment[0].name, /\.png$/);
  assert.equal(sent[0].attachment[0].content, png);
  assert.equal(sent[0].replyTo.email, 'buyer@example.invalid');
  assert.deepEqual(sent[0].to, [{ email: 'online@proto.co.za', name: 'Proto Trading' }]);
  assert.deepEqual(sent[0].cc, [{ email: 'george@proto.co.za', name: 'George' }]);
});

test('George is not duplicated when already configured as the main recipient', async t => {
  const { req, res, sent } = fixture(t, { recipient: 'George@proto.co.za' });
  await handler(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(sent[0].to[0].email, 'George@proto.co.za');
  assert.equal(sent[0].cc, undefined);
});

test('an extensionless PNG also receives its verified file extension', async t => {
  const { req, res, sent } = fixture(t);
  req.body.imageName = 'reference photograph';
  await handler(req, res);
  assert.equal(res.statusCode, 200);
  assert.match(sent[0].attachment[0].name, /\.png$/);
});

test('unapproved customers cannot send product requests', async t => {
  const { req, res, sent } = fixture(t, { approved: false });
  await handler(req, res);
  assert.equal(res.statusCode, 403);
  assert.equal(sent.length, 0);
});

test('invalid image bytes are rejected before contacting the email provider', async t => {
  const { req, res, sent } = fixture(t);
  req.body.imageBase64 = Buffer.from('not an image').toString('base64');
  await handler(req, res);
  assert.equal(res.statusCode, 400);
  assert.equal(sent.length, 0);
});
