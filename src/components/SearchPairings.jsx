import { readShowroomStock } from '../lib/readShowroomStock';
import { showroomStockTarget, applyShowroomStock, SHOWROOM_STOCK_MAX_AGE } from '../lib/showroomStockObservation';
import { scrubCachedShowroomStock, CATALOGUE_STOCK_MAX_AGE } from '../lib/catalogueStockFreshness';
import { PairingContext } from '../lib/pairingContext';
import { useContext, useEffect, useMemo, useState } from 'react';
import { fetchProducts, subscribeCatalogRefresh } from '../lib/products';
import { loadRelatedInstoreCatalogue } from '../lib/extendedRange';
import { pairings, pairingAnchors } from '../lib/searchPairings';
import './SearchPairings.css';

export default function SearchPairings({ query, hits: results, instore = false, catalogue }) {
  // Ignore identical hit lists recreated by background stock refreshes.
  const signature = JSON.stringify(results.map(p => ({
    categoryPath: p.categoryPath, subcategoryLabels: p.subcategoryLabels,
    categoryLabel: p.categoryLabel || p.category || p.department, sourceDiscoveryGroup: p.sourceDiscoveryGroup,
    description: String(p.description || '').slice(0,300),
    variants: p.variants?.map?.(v => ({ sku:v.websiteSku || v.sku || v.code, barcode:v.barcode })),
    sku: p.websiteSku || p.sku || p.code, barcode: p.barcode, name: p.name || p.title,
  })));
  const hits = useMemo(() => JSON.parse(signature), [signature]);
  const profile = useContext(PairingContext);
  const [ranking, setRanking] = useState(null);
  useEffect(() => {
    if (!profile) return;
    let current = true;
    profile.search(query, hits);
    profile.scores().then(scores => {
      if (current) setRanking({ profile, query, instore, scores, together: profile.together(pairingAnchors(query, hits)) });
    });
    return () => { current = false; };
  }, [profile, query, instore, hits]);
  const scores = profile && ranking?.profile === profile && ranking.query === query
    && ranking.instore === instore ? ranking.scores : null;
  const together = scores ? ranking.together : null;
  const [extra, setExtra] = useState(null);
  useEffect(() => {
    if (!instore || catalogue || !hits.length) return;
    let active = true;
    loadRelatedInstoreCatalogue().then(rows => {
      if (active && rows) setExtra({ rows, profile, query });
    }).catch(() => {});
    return () => { active = false; };
  }, [instore, catalogue, hits, profile, query]);
  const [main, setMain] = useState([]);
  useEffect(() => {
    if (instore) return;
    let generation = 0;
    const refresh = () => {
      const request = ++generation;
      fetchProducts().then(rows => { if (request === generation) setMain(rows); })
        .catch(() => { if (request === generation) setMain([]); });
    };
    refresh();
    const unsubscribe = subscribeCatalogRefresh(refresh);
    return () => { generation++; unsubscribe(); };
  }, [instore]);
  const source = instore ? catalogue || (extra?.profile === profile && extra?.query === query ? extra?.rows : null) : main;
  const direct = useMemo(() => pairings(query, hits, source, false, scores, source, together),
    [query, hits, source, scores, together]);
  // Cached Showroom metadata loses its quantities after 30s. Recheck only
  // relevant candidates via the same authenticated reader as the product cards.
  const [verified, setVerified] = useState(null);
  useEffect(() => {
    if ((profile && !scores) || instore || direct.length || !main.length) return;
    const candidates = pairings(query, hits, main, true, scores, main, together);
    if (!candidates.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    const checked = [];
    // Publish one stable set so a late stock response cannot move a link
    // while someone is tapping it. Slow checks may be omitted.
    const finish = () => {
      if (signal.aborted) return;
      const expires = Math.min(...checked.map(p => Date.parse(p.showroomStockObservation.checkedAt) + SHOWROOM_STOCK_MAX_AGE));
      setVerified({ direct, expires, items: pairings(query, hits, checked, false, scores, main, together) });
      controller.abort();
    };
    const timer = setTimeout(finish, 5000);
    Promise.all(candidates.map(async item => {
      const target = showroomStockTarget(item);
      if (!target) return;
      try {
        const value = await readShowroomStock(target, { signal });
        if (signal.aborted || value.qty <= 0) return;
        checked.push(applyShowroomStock(item, { [target.pool]: value }));
      } catch { /* A failed optional lookup never affects search results. */ }
    })).then(() => { clearTimeout(timer); finish(); });
    return () => { clearTimeout(timer); controller.abort(); };
  }, [direct, hits, instore, main, query, profile, scores, together]);
  const items = verified?.direct === direct ? verified.items : direct;
  useEffect(() => {
    if (instore || !items.length) return;
    const selected = new Set(items.map(item => item.sku));
    const expires = verified?.direct === direct ? verified.expires : Math.min(...main
      .filter(p => selected.has(String(p.websiteSku || p.sku || p.code).trim()) && p.stockSource === 'positill_live')
      .map(p => Date.parse(p.stockCheckedAt) + CATALOGUE_STOCK_MAX_AGE).filter(Number.isFinite));
    if (!Number.isFinite(expires)) return;
    const timer = setTimeout(() => setMain(rows => {
      const fresh = scrubCachedShowroomStock(rows);
      return verified?.direct === direct ? fresh.slice() : fresh;
    }), Math.max(0, expires - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [items, instore, direct, verified, main]);
  if ((profile && !scores) || !items.length) return null;
  const label = items[0].related ? 'Related products' : 'You may also need';
  return <aside className="search-pairings" aria-label={label}>
    <strong>{label}</strong>
    <div>{items.map(({sku, title, image}) =>
      <a key={sku} href={'/#/' + (instore ? 'instore-products' : '') + '?q=' + encodeURIComponent(sku)}>
        {image && <img src={image} loading="lazy" alt="" onError={e => { e.currentTarget.hidden = true; }} />}
        <span>{title}<small>{sku}</small></span>
      </a>)}</div>
  </aside>;
}
