// Private prototype. Only the isolated harness wires this into a browser.
const key = 'proto.seo.v1'
export function classify(referrer, origin) {
  try {
    const url = new URL(referrer)
    if (url.origin === origin || /(^|\.)proto\.co\.za$/.test(url.hostname)) return null
    if (/^(www\.)?google\.(com|co\.za)$/.test(url.hostname)) return 'Google'
    if (/(^|\.)(bing\.com|duckduckgo\.com|yahoo\.com)$/.test(url.hostname)) return 'Other search'
    return 'Referral'
  } catch { return 'Direct / unknown' }
}

export function instrument({ allowed, emit, production, internal = false }) {
  const clear = () => { try { sessionStorage.removeItem(key) } catch { /* unavailable */ } }
  const eligible = () => production && !internal && allowed() === true &&
    !navigator.globalPrivacyControl && navigator.doNotTrack !== '1' &&
    !/bot|crawler|spider|headless|lighthouse/i.test(navigator.userAgent)
  try {
    if (!eligible()) return clear()
    const read = () => {
      const row = JSON.parse(sessionStorage.getItem(key) || 'null')
      if (eligible() && row?.expires > Date.now()) return row
      clear()
    }
    const send = (row, stage) => {
      if (!row || row[stage]) return
      row[stage] = true
      sessionStorage.setItem(key, JSON.stringify(row))
      Promise.resolve().then(() => emit({ visit: row.id, stage, source: row.source })).catch(() => {})
    }
    const on = (kind, fn) => document.addEventListener(kind, e => {
      try { fn(e) } catch { clear() }
    }, true)
    if (location.pathname === '/wholesale-beads') {
      const source = classify(document.referrer, location.origin)
      if (!source && !read()) return
      send(read() || { id: crypto.randomUUID(), source, expires: Date.now() + 1800000 }, 'visit')
      on('click', e => {
        if (e.isTrusted && e.target.closest('a[href="/#lp-apply"]')) send(read(), 'click')
      })
    } else if (location.pathname === '/' && location.hash === '#lp-apply' && read()?.click) {
      on('input', e => {
        if (e.isTrusted && e.target.closest('#lp-apply')) send(read(), 'start')
      })
      on('click', e => { if (e.target.closest('.access-nav-login')) clear() })
    } else clear()
    return { clear, take() {
      const row = read()
      clear()
      return row?.start ? row.id : null
    } }
  } catch { clear() }
}
