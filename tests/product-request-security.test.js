import test from 'node:test';
import assert from 'node:assert/strict';
import { productRequestAttachmentName, validateImagePayload } from '../api/product-request.js';

test('accepts a real PNG payload', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  assert.deepEqual(validateImagePayload(png.toString('base64'), 'image/png'), {
    ok: true,
    detectedType: 'image/png',
  });
});

test('rejects executable text disguised as an image', () => {
  const fake = Buffer.from('<script>alert(1)</script>');
  assert.equal(validateImagePayload(fake.toString('base64'), 'image/png').ok, false);
});

test('rejects a claimed type that differs from the file signature', () => {
  const gif = Buffer.from('GIF89a payload');
  assert.equal(validateImagePayload(gif.toString('base64'), 'image/jpeg').ok, false);
});

test('attachment filenames preserve a verified extension for every supported image type', () => {
  for (const [type, extension] of Object.entries({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' })) {
    const name = productRequestAttachmentName(`${'long filename '.repeat(20)}.jpeg`, type);
    assert.equal(name.length, 80);
    assert.ok(name.endsWith(extension));
    assert.match(name, /^[A-Za-z0-9._-]+$/);
  }
});

test('attachment names handle missing extensions, paths and non-Latin filenames', () => {
  assert.equal(productRequestAttachmentName('reference', 'image/png'), 'reference.png');
  assert.equal(productRequestAttachmentName(undefined, 'image/jpeg'), 'reference-image.jpg');
  assert.equal(productRequestAttachmentName('C:\\photos\\reference.jpeg', 'image/jpeg'), 'reference.jpg');
  assert.equal(productRequestAttachmentName('../../reference.exe', 'image/png'), 'reference.png');
  assert.match(productRequestAttachmentName('参考写真.png', 'image/png'), /^[A-Za-z0-9._-]+\.png$/);
});
