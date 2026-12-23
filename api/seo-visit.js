import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { checkRateLimit } from './_rate-limit.js'

const pages = new Set([
  '/wholesale-beads',
  '/wholesale-stationery',
  '/wholesale-packaging',
  '/wholesale-arts-and-crafts',
  '/wholesale-toys',
  '/wholesale-beauty',
  '/wholesale-fashion',
  '/wholesale-homeware',
  '/wholesale-confectionery',
  '/wholesale-jewellery',
  '/wholesale-party-supplies',
  '/wholesale-hardware',
  '/wholesale-textiles',
  '/wholesale-haberdashery',
  '/wholesale-bag-belt-components',
  '/wholesale-electronics',
  '/wholesale-automotive',
  '/wholesale-african-products',
])
const sources = new Set(['Google', 'Other search', 'Referral', 'Direct / unknown'])
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const cookieName = handle => '__Host-trade-' + handle
function eligible(req, env) {
  const h = req.headers || {}
  return env.VERCEL_ENV === 'production' && env.SEO_MEASUREMENT === 'enabled' &&
    h.host === 'www.proto.co.za' && h.origin === 'https://www.proto.co.za' &&
    h['sec-fetch-site'] === 'same-origin' && !h.authorization &&
    h.dnt !== '1' && h['sec-gpc'] !== '1' &&
    !/bot|crawler|spider|headless|lighthouse/i.test(h['user-agent'] || '')
}
function binding(req, handle) {
  if (!uuid.test(handle)) return null
  const prefix = cookieName(handle) + '='
  const v = String(req.headers.cookie || '').split(/;\s*/).find(s => s.startsWith(prefix))?.slice(prefix.length)
  return uuid.test(v) ? v : null
}
async function record(client, v, stage, fields = {}) {
  const { error } = await client.rpc('seo_record', {
    v, stage, ref: null, account: null, route: null, form_id: null, ...fields,
  })
  if (error) throw new Error('Measurement unavailable')
}
export async function bindSavedVisit(req, client, userId, env = process.env) {
  try {
    if (!eligible(req, env)) return
    const [handle, form, extra] = String(req.headers['x-trade-visit'] || '').split('.')
    const v = binding(req, handle)
    if (!v || !uuid.test(form) || extra !== undefined) return
    let timer
    try {
      await Promise.race([record(client, v, 'saved', { account: userId, form_id: form }),
        new Promise(resolve => { timer = setTimeout(resolve, 350) })])
    } finally { clearTimeout(timer) }
  } catch { /* Optional reporting must never affect the application outcome. */ }
}

export function createCollector({
  env = process.env, limit = checkRateLimit,
  client = () => createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }),
} = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    if (req.method !== 'POST' || !eligible(req, env)) return res.status(404).end()
    const data = req.body || {}
    const { stage, policy, page, source, handle, form } = data
    const shape = { visit: 'page,policy,source,stage', click: 'handle,policy,stage', start: 'form,handle,policy,stage' }
    if (!/^application\/json\b/i.test(req.headers['content-type']) ||
        policy !== 'trade-v1' || Object.keys(data).sort().join() !== shape[stage] ||
        !['visit', 'click', 'start'].includes(stage)) return res.status(400).end()
    const v = stage === 'visit' ? randomUUID() : binding(req, handle)
    if (!v || (stage === 'start' && !uuid.test(form)) ||
        (stage === 'visit' && (!pages.has(page) || !sources.has(source)))) return res.status(400).end()
    try {
      const quota = await limit({ bucket: 'seo-visit:' + stage, max: 600, windowSeconds: 60 })
      if (!quota.allowed) return res.status(429).end()
      if (stage === 'visit') {
        const id = randomUUID()
        await record(client(), v, stage, { ref: source, route: page.slice(1) })
        res.setHeader('Set-Cookie', cookieName(id) + '=' + v + '; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=1800')
        return res.status(200).json({ handle: id })
      }
      await record(client(), v, stage, { form_id: form || null })
      return res.status(200).json({ ok: true })
    } catch { return res.status(503).end() }
  }
}
export default createCollector()
