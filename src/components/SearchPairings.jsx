import { useEffect, useMemo, useState } from 'react';
import { fetchProducts, subscribeCatalogRefresh } from '../lib/products';
import { pairings } from '../lib/searchPairings';
import './SearchPairings.css';

export default function SearchPairings({ query, hits, instore = false, catalogue }) {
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
  const items = useMemo(() => pairings(query, hits, instore ? catalogue : main),
    [query, hits, instore, catalogue, main]);
  if (!items.length) return null;
  return <aside className="search-pairings" aria-label="You may also need">
    <strong>You may also need</strong>
    <div>{items.map(({sku, title, image}) =>
      <a key={sku} href={'/#/' + (instore ? 'instore-products' : '') + '?q=' + encodeURIComponent(sku)}>
        {image && <img src={image} loading="lazy" alt="" onError={e => { e.currentTarget.hidden = true; }} />}
        <span>{title}<small>{sku}</small></span>
      </a>)}</div>
  </aside>;
}
