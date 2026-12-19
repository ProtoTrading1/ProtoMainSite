import { readShowroomStock } from '../lib/readShowroomStock';
import { showroomStockTarget, applyShowroomStock } from '../lib/showroomStockObservation';
import { PairingContext } from '../lib/pairingContext';
import { useContext, useEffect, useMemo, useState } from 'react';
import { fetchProducts, subscribeCatalogRefresh } from '../lib/products';
import { pairings } from '../lib/searchPairings';
import './SearchPairings.css';

export default function SearchPairings({ query, hits: results, instore = false, catalogue }) {
  // Ignore identical hit lists recreated by background stock refreshes.
  const signature = JSON.stringify(results.map(p => ({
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
      if (current) setRanking({ profile, query, instore, scores });
    });
    return () => { current = false; };
  }, [profile, query, instore, hits]);
  const scores = profile && ranking?.profile === profile && ranking.query === query
    && ranking.instore === instore ? ranking.scores : null;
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
  const direct = useMemo(() => pairings(query, hits, instore ? catalogue : main, false, scores),
    [query, hits, instore, catalogue, main, scores]);
  // Cached Showroom metadata loses its quantities after 30s. Recheck only
  // relevant candidates via the same authenticated reader as the product cards.
  const [verified, setVerified] = useState(null);
  useEffect(() => {
    if ((profile && !scores) || instore || direct.length || !main.length) return;
    const candidates = pairings(query, hits, main, true, scores);
    if (!candidates.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    const checked = [];
    // Publish one stable set so a late stock response cannot move a link
    // while someone is tapping it. Slow checks may be omitted.
    const finish = () => {
      if (signal.aborted) return;
      setVerified({ direct, items: pairings(query, hits, checked, false, scores, main) });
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
  }, [direct, hits, instore, main, query, profile, scores]);
  const items = verified?.direct === direct ? verified.items : direct;
  if ((profile && !scores) || !items.length) return null;
  return <aside className="search-pairings" aria-label="You may also need">
    <strong>You may also need</strong>
    <div>{items.map(({sku, title, image}) =>
      <a key={sku} href={'/#/' + (instore ? 'instore-products' : '') + '?q=' + encodeURIComponent(sku)}>
        {image && <img src={image} loading="lazy" alt="" onError={e => { e.currentTarget.hidden = true; }} />}
        <span>{title}<small>{sku}</small></span>
      </a>)}</div>
  </aside>;
}
