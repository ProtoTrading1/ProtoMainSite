import test from 'node:test'
import assert from 'node:assert/strict'
import { createCollector, bindSavedVisit } from '../api/seo-visit.js'

const env = { VERCEL_ENV: 'production', SEO_MEASUREMENT: 'enabled' }
const headers = {
  origin: 'https://www.proto.co.za', host: 'www.proto.co.za',
  'sec-fetch-site': 'same-origin', 'content-type': 'application/json',
}
const body = { stage: 'visit', page: '/wholesale-beads', source: 'Direct / unknown', policy: 'trade-v1' }
function response() {
  return {
    headers: {}, setHeader(k, v) { this.headers[k] = v },
    status(code) { this.code = code; return this }, json(value) { this.body = value }, end() {},
  }
}
test('collector rejects missing consent, preview, cross-origin and unlisted fields before storage', async () => {
  let calls = 0
  const limit = async () => { calls++; return { allowed: true } }
  for (const [cfg, h, data] of [
    [{}, {}, {}], [{ ...env, VERCEL_ENV: 'preview' }, {}, {}],
    [env, { origin: 'https://example.invalid' }, {}], [env, { 'sec-gpc': '1' }, {}],
    [env, { dnt: '1' }, {}], [env, { 'user-agent': 'Googlebot' }, {}],
    [env, {}, { policy: null }], [env, {}, { customer_id: 'untrusted' }],
    [env, {}, { page: '/other' }], [env, {}, { source: 'https://example.invalid/secret' }],
  ]) {
    const res = response()
    await createCollector({ env: cfg, limit })({ method: 'POST', headers: { ...headers, ...h }, body: { ...body, ...data } }, res)
    assert.ok([400, 404].includes(res.code))
  }
  assert.equal(calls, 0)
})

test('saved account is server supplied and requires the matching handoff cookie', async () => {
  const writes = []
  const client = { rpc: async (name, args) => { writes.push(args); return {} } }
  const collect = createCollector({ env, client: () => client, limit: async () => ({ allowed: true }) })
  const res = response()
  await collect({ method: 'POST', headers, body }, res)
  assert.equal(res.code, 200)
  const cookie = res.headers['Set-Cookie']
  assert.match(cookie, /Secure; HttpOnly; SameSite=Strict; Path=\/; Max-Age=1800/)
  const form = '12345678-1234-4567-8123-123456789abc'
  const req = { headers: { ...headers, 'x-trade-visit': res.body.handle + '.' + form } }
  await bindSavedVisit(req, client, 'fixture-account', env)
  assert.equal(writes.length, 1)
  req.headers.cookie = cookie.split(';')[0]
  await bindSavedVisit(req, client, 'fixture-account', env)
  assert.equal(writes[1].account, 'fixture-account')
  assert.equal(writes[1].v, writes[0].v)
  assert.equal(writes[1].form_id, form)
  await bindSavedVisit(req, { rpc: async () => { throw Error('offline') } }, 'fixture-account', env)
})
