// Keep a small account-scoped record of catalogue identifiers only. No raw
// queries, order contents, addresses, notes or prices in browser storage.
const sku = row => String(row?.websiteSku || row?.sku || row?.code || '').trim().toUpperCase();
const lifetime = 30 * 86400000;

export function createProfile(account, storage, loadOrders, now = Date.now) {
  if (!account) return null;
  const key = 'proto_pairings_v1:' + account;
  let recent = [];
  try {
    const rows = JSON.parse(storage?.getItem(key) || '[]');
    recent = rows.filter(r => ['view','search'].includes(r?.kind)
      && typeof r.code === 'string' && r.code.length <= 100
      && r.at > now() - lifetime && r.at <= now()).slice(0, 40);
  } catch { /* Private browsing or invalid data. */ }
  function remember(kind, product) {
    const code = sku(product);
    if (!code || code.length > 100) return;
    recent = [{ kind, code, at: now() }, ...recent.filter(r =>
      r.at > now() - lifetime && (r.code !== code || r.kind !== kind))].slice(0, 40);
    try { storage?.setItem(key, JSON.stringify(recent)); } catch { /* memory only */ }
  }
  let purchases;
  let purchasesTogether = [];
  function together(hits) {
    const seeds = new Set(hits.slice(0,4).map(sku).filter(Boolean));
    const counts = new Map();
    for (const codes of purchasesTogether) {
      if (![...seeds].some(code => codes.has(code))) continue;
      for (const code of codes) if (!seeds.has(code)) counts.set(code, (counts.get(code) || 0) + 1);
    }
    return counts;
  }
  async function scores() {
    // Only read when the recommendations surface is used. Cache scores,
    // never whole orders. Failed reads leave contextual suggestions working.
    purchases ??= Promise.resolve().then(() => loadOrders(account)).then(rows => {
      const weights = new Map();
      const smallOrders = [];
      for (const order of rows || []) {
        if (order?.customer_id !== account || !/^(completed|payment received)$/i.test(order.status)
          || !Array.isArray(order.items)) continue;
        // Current order writer records the site SKU in productId and barcode
        // in code. Older lines can have just code.
        const codes = new Set(order.items.filter(i => Number(i?.qty) > 0)
          .map(i => String(i.productId || '').trim().toUpperCase() || sku(i)));
        codes.delete('');
        // Do not infer relationships from large mixed wholesale orders.
        if (codes.size > 1 && codes.size <= 8) smallOrders.push(codes);
        for (const code of codes) if (code) weights.set(code, (weights.get(code) || 0) + 6);
      }
      purchasesTogether = smallOrders;
      return weights;
    }).catch(() => {
      purchases = undefined;
      return new Map();
    });
    const result = new Map(await purchases);
    for (const { kind, code, at } of recent) {
      const age = now() - at;
      if (age >= 0 && age < lifetime) result.set(code,
        (result.get(code) || 0) + (kind === 'view' ? 4 : 2) * (1 - age / lifetime));
    }
    return result;
  }
  return {
    view: product => remember('view', product),
    search(term, hits) {
      // Only recognise confirmed results. A broad query is weak evidence:
      // consider a few top hits, never every item on a results page.
      const q = term.trim().toUpperCase();
      if (!q) return;
      const exact = hits.find(p => sku(p) === q || String(p.barcode || '').toUpperCase() === q);
      if (exact) remember('search', exact);
      else if (!/^\d+$/.test(q)) hits.slice(0, 3).reverse().forEach(p => remember('search', p));
    },
    scores, together,
  };
}
