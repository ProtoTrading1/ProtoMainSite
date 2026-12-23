(() => {
// The browser never sends a referrer URL, customer identifier or field value.
const key = 'proto.seo.v2'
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
const policy = 'trade-v1'
function source() {
  try {
    const host = new URL(document.referrer).hostname
    if (/(^|\.)(proto|prototrading)\.co\.za$/.test(host)) return null
    if (/^(www\.)?google\.(com|co\.za)$/.test(host)) return 'Google'
    if (/(^|\.)(bing\.com|duckduckgo\.com|yahoo\.com)$/.test(host)) return 'Other search'
    return 'Referral'
  } catch { return 'Direct / unknown' }
}
function clear() {
  try { sessionStorage.removeItem(key) } catch { /* storage denied */ }
  delete window.takeTradeVisit
}
function allowed() {
  return location.origin === 'https://www.proto.co.za' && !window.opener &&
    !navigator.globalPrivacyControl && navigator.doNotTrack !== '1' &&
    !/bot|crawler|spider|headless|lighthouse/i.test(navigator.userAgent)
}
function current() {
  const row = JSON.parse(sessionStorage.getItem(key) || 'null')
  if (allowed() && row?.policy === policy && row.expires > Date.now()) return row
  clear()
}
function post(stage, fields) {
  return fetch('/api/seo-visit', {
    method: 'POST', credentials: 'same-origin', keepalive: true, referrerPolicy: 'origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stage, policy, ...fields }),
  }).then(r => r.ok ? r.json() : null).catch(() => null)
}
function save(row) { sessionStorage.setItem(key, JSON.stringify(row)) }
function install() {
  if (!allowed()) return clear()
  const page = location.pathname
  if (pages.has(page)) {
    const panel = document.getElementById('seo-choice')
    const ref = source()
    if (!panel) return clear()
    const existing = current()
    if (existing?.page !== page || existing?.clicked) clear()
    if (!current() && !ref) return
    panel.hidden = false
    const label = panel.querySelector('span')
    const accept = panel.querySelector('[data-allow]')
    const decline = panel.querySelector('[data-decline]')
    let active = true
    const granted = () => {
      label.textContent = 'Optional measurement is on for this tab.'
      accept.hidden = true
      decline.textContent = 'Stop measuring'
    }
    if (current()) granted()
    decline.onclick = () => { active = false; clear(); panel.hidden = true }
    accept.onclick = async e => {
      if (!e.isTrusted || !allowed()) return
      accept.disabled = true
      const result = await post('visit', { page, source: ref })
      if (!active || !allowed() || !result?.handle) { panel.hidden = true; return }
      try {
        save({ page, handle: result.handle, policy, expires: Date.now() + 1800000 })
        granted()
      } catch { clear(); panel.hidden = true }
    }
    document.addEventListener('click', e => {
      if (!e.isTrusted || !e.target.closest('a[href="/#lp-apply"]')) return
      active = false
      try {
        const row = current()
        if (!row || row.clicked) return
        save({ ...row, clicked: true })
        void post('click', { handle: row.handle })
      } catch { clear() }
    }, true)
    return
  }
  const row = current()
  if (page !== '/' || location.hash !== '#lp-apply' || !row?.clicked ||
      !pages.has(row.page) || new URL(document.referrer).origin !== location.origin ||
      new URL(document.referrer).pathname !== row.page) return clear()
  // Consume navigation permission once. A copied tab or later reload cannot reuse it.
  clear()
  let live = true
  let form
  const discard = () => { live = false; clear() }
  addEventListener('pagehide', discard, { once: true })
  addEventListener('hashchange', discard, { once: true })
  document.addEventListener('click', e => {
    if (e.target.closest('.access-nav-login, .lp-register-recovery-action')) discard()
  }, true)
  document.addEventListener('input', e => {
    if (!live || form || !allowed() || !e.isTrusted || !e.target.closest('#lp-apply')) return
    form = crypto.randomUUID()
    void post('start', { handle: row.handle, form }).then(result => {
      if (!result?.ok || !live) return
      window.takeTradeVisit = () => {
        discard()
        return allowed() && row.expires > Date.now() ? row.handle + '.' + form : null
      }
    })
  }, true)
}
try { install() } catch { clear() }

})()
