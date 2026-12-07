import { trackShoppingEvent, trackShoppingSearch, trackShoppingProduct, clearShoppingSearch, activeShoppingSearch, trackCatalogueVisit } from '../lib/shoppingAnalytics';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, PackageSearch, RefreshCw, Search, Store, X } from 'lucide-react';
import ProductCard from './ProductCard';
import ProtoLogo from './ProtoLogo';
import { fetchExtendedRange, hydrateInstoreCatalogue, instoreCatalogue, prefetchInstoreCatalogue, storedExtendedRange, subscribeInstoreCatalogue } from '../lib/extendedRange';
import { discoveryTiles } from '../../lib/instore-discovery.mjs';
import { INSTORE_PAGE_SIZE, instorePage } from '../../lib/instore-page.mjs';
import { withTurtleBraceletPhoto } from '../../lib/kbra2013-colours.mjs';
import { parseSearchQuery, searchQueryVariants, SEARCH_QUERY_MAX_LENGTH } from '../../lib/search-language.mjs';
import './InstoreProducts.css';
import './InstoreDisclaimer.css';

const PAGE_SIZE = INSTORE_PAGE_SIZE;

const money = (value) => `R${(Number(value) || 0).toFixed(2)}`;

function preferenceWithNotes(selectedPreference, notes) {
  const selected = String(selectedPreference || '').trim();
  const extra = String(notes || '').trim();
  if (!extra || extra.toLowerCase() === selected.toLowerCase()) return selected || undefined;
  return selected ? `${selected}; ${extra}` : extra;
}

function InstorePreferenceInput({ value, onChange }) {
  return <label className="instore-preference instore-preference--in-card">Preferred colour/design or notes <small>(optional)</small><textarea value={value} onChange={(event) => onChange(event.target.value)} maxLength={240} rows={2} placeholder="e.g. dark blue stones, if available" /><span>Your note will appear with this item in your basket. Preferences are subject to availability.</span></label>;
}

export function InstoreResultCard({ product, priority = false, addToCart, cartQty = 0 }) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [preference, setPreference] = useState('');
  const name = String(product?.name || product?.title || product?.code || 'Instore product').trim();
  const code = String(product?.code || product?.sku || '').trim();
  const stock = Math.max(0, Math.floor(Number(product?.stockQty ?? product?.stockOnHand) || 0));
  const displayProduct = withTurtleBraceletPhoto(product, 'Brown');
  const image = String(displayProduct?.image || displayProduct?.images?.[0] || '').trim();
  const preferenceInput = <InstorePreferenceInput value={preference} onChange={setPreference} />;
  const addWithPreference = (item, qty, point, selectedPreference) => {
    const accepted = addToCart(item, qty, point, preferenceWithNotes(selectedPreference, preference));
    if (accepted !== false) setPreference('');
    return accepted;
  };
  return <article className="instore-result-card">
    <button type="button" className="instore-result-image" aria-label={`View ${name}`} onClick={() => { trackShoppingProduct('search_result_clicked', product, { searchId: activeShoppingSearch('main'), searchSource: 'main' }); setPreviewOpen(true); }}>{image ? <img src={image} alt={name} loading={priority ? 'eager' : 'lazy'} /> : <PackageSearch size={36} aria-hidden="true" />}</button>
    <div className="instore-result-body">
      <p className="instore-result-code">{code || 'INSTORE PRODUCT'}</p><h3>{name}</h3>
      <p className="instore-result-price">{money(product?.price)}</p>
      <p className="instore-result-stock"><strong>{stock.toLocaleString()}</strong> available now</p>
      {preferenceInput}
      <p className="instore-result-note">Open the product photo to check stock and add this item with your note.</p>
    </div>
    {previewOpen && <div style={{ position: 'fixed', left: '-9999px', top: '-9999px' }}><ProductCard product={product} addToCart={addWithPreference} cartQty={cartQty} preferenceSlot={preferenceInput} initialZoomOpen={true} onZoomClose={() => setPreviewOpen(false)} /></div>}
  </article>;
}

export default function ExtendedRangePage({ addToCart, cartQtyMap = {}, cartPreferenceMap = {}, specialsMap = {}, browseCategory = '', initialQuery = '', initialPage = 1, onSearchQueryChange, onPageChange, searchInputRef, analyticsCustomerId }) {
  const [query, setQuery] = useState(initialQuery);
  const [submittedQuery, setSubmittedQuery] = useState(initialQuery);
  const [page, setPage] = useState(initialPage);
  const [retry, setRetry] = useState(0);
  const [products, setProducts] = useState([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, pageSize: PAGE_SIZE });
  const submittedQueryRef = useRef(submittedQuery);
  useEffect(() => { submittedQueryRef.current = submittedQuery; }, [submittedQuery]);
  const [tiles, setTiles] = useState([]);
  // The complete collection, once it has been fetched in the background. While
  // it is held, every search, category and page is answered without a request.
  const [catalogue, setCatalogue] = useState(() => instoreCatalogue());
  // Whether this browser's own store has been consulted yet. Nothing is
  // requested from the network until it has: if the collection is already
  // here, a paged request would be a round trip for data we hold.
  const [localChecked, setLocalChecked] = useState(() => Boolean(instoreCatalogue()));
  // Beads stays the first browse tile, but opening the page must show the
  // complete collection rather than silently applying that tile as a filter.
  const [category, setCategory] = useState(browseCategory);
  const [preferences, setPreferences] = useState({});
  const [loading, setLoading] = useState(true);
  const [analyticsResultsKey, setAnalyticsResultsKey] = useState('');
  const [error, setError] = useState(false);
  const resultsRef = useRef(null);
  const internalSearchRef = useRef(null);
  const searchRef = searchInputRef || internalSearchRef;

  useEffect(() => {
    const unsubscribe = subscribeInstoreCatalogue(setCatalogue);
    void prefetchInstoreCatalogue();
    return unsubscribe;
  }, []);

  const localTiles = useMemo(() => (catalogue ? discoveryTiles(catalogue) : null), [catalogue]);

  useEffect(() => {
    // A local submit already committed this query. Its delayed route echo
    // must not replace the customer's next unsubmitted edit.
    if (submittedQueryRef.current !== initialQuery) {
      setQuery(initialQuery);
      setSubmittedQuery(initialQuery);
    }
    setCategory(initialQuery ? '' : browseCategory);
    setPage(initialPage);
  }, [initialQuery, browseCategory, initialPage]);

  // Once the collection is in memory, a search, a category tile or a page
  // button is answered here: no request, no spinner.
  useEffect(() => {
    if (!catalogue) return;
    // instorePage is the API's own page definition, applied to the same
    // already-verified products it sent, so a locally answered view is the
    // view the server would have returned.
    const view = instorePage(catalogue, { query: submittedQuery, category, page, pageSize: PAGE_SIZE });
    const code = submittedQuery.trim();
    if (!view.total && /^\d{10}$/.test(code) && !category && page === 1) {
      const controller = new AbortController();
      setLoading(true); setError(false);
      fetchExtendedRange(code, {signal:controller.signal, page, exact:true})
        .then(data => {
          if (controller.signal.aborted) return;
          setProducts(Array.isArray(data?.products) ? data.products : []);
          setTiles(localTiles || []);
          setMeta({total:Math.max(0,Number(data?.total)||0),page:1,pageSize:PAGE_SIZE});
          setAnalyticsResultsKey(JSON.stringify([submittedQuery, category]));
        })
        .catch(() => { if (!controller.signal.aborted) setError(true); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
      return () => controller.abort();
    }
    setProducts(view.products);
    setTiles(localTiles || []);
    setMeta({ total: view.total, page, pageSize: PAGE_SIZE });
    setAnalyticsResultsKey(JSON.stringify([submittedQuery, category]));
    setError(false);
    setLoading(false);
  }, [catalogue, localTiles, submittedQuery, category, page, retry]);

  useEffect(() => {
    if (catalogue || !localChecked) return undefined;
    const controller = new AbortController();
    const apply = (data) => {
      setProducts(Array.isArray(data?.products) ? data.products : []);
      setTiles(Array.isArray(data?.tiles) ? data.tiles : []);
      setMeta({ total: Math.max(0, Number(data?.total) || 0), page: Number(data?.page) || page, pageSize: Math.max(1, Number(data?.pageSize) || PAGE_SIZE) });
      setAnalyticsResultsKey(JSON.stringify([submittedQuery, category]));
    };
    // A view this tab has already seen is painted at once and replaced as soon
    // as the fresh response lands, so returning to Instore Products does not
    // start again from an empty grid.
    const exact = /^\d{10}$/.test(submittedQuery.trim()) && !category && page === 1;
    const stored = storedExtendedRange(submittedQuery, { page, category, exact });
    if (stored) apply(stored);
    setLoading(!stored); setError(false);
    fetchExtendedRange(submittedQuery, { signal: controller.signal, page, category, exact })
      .then((data) => {
        if (controller.signal.aborted) return;
        apply(data);
      })
      .catch(() => { if (!controller.signal.aborted && !stored) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [submittedQuery, page, retry, category, catalogue, localChecked]);

  // Look in this browser's own store first. It is free and usually holds the
  // collection, in which case this page renders with no request at all.
  useEffect(() => {
    if (catalogue) return undefined;
    let cancelled = false;
    hydrateInstoreCatalogue()
      .then((local) => { if (!cancelled && local) setCatalogue(instoreCatalogue()); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLocalChecked(true); });
    return () => { cancelled = true; };
  }, [catalogue]);

  // Portal boot already starts this collection, so usually it is in hand
  // before this page is opened. Joining the same load covers a customer who
  // arrives before it has finished, or whose boot prefetch did not run.
  useEffect(() => {
    if (catalogue || (/^\d{10}$/.test(submittedQuery.trim()) && !category && page === 1)) return undefined;
    let cancelled = false;
    prefetchInstoreCatalogue().then((collection) => {
      if (!cancelled && collection) setCatalogue(instoreCatalogue());
    });
    return () => { cancelled = true; };
  }, [catalogue, retry, submittedQuery, category, page]);

  useEffect(() => {
    if (browseCategory) window.requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, [browseCategory]);

  useEffect(() => { clearShoppingSearch('instore'); }, [submittedQuery, category]);
  const analyticsSearchKey = useRef('');
  const analyticsBrowseKey = useRef(null);
  useEffect(() => {
    const key = String(category || '');
    const visitKey = JSON.stringify([analyticsCustomerId, key]);
    if (!analyticsCustomerId || analyticsBrowseKey.current === visitKey) return;
    analyticsBrowseKey.current = visitKey;
    trackCatalogueVisit(analyticsCustomerId, 'instore', { department: key });
    if (key) trackShoppingEvent('department_viewed', { source: 'instore', metadata: { department: key } });
  }, [category, analyticsCustomerId]);
  useEffect(() => {
    if (!submittedQuery.trim()) { analyticsSearchKey.current = ''; clearShoppingSearch('instore'); return; }
    const key = JSON.stringify([submittedQuery, category]);
    if (loading || error || analyticsResultsKey !== key) return;
    if (analyticsSearchKey.current === key) return;
    analyticsSearchKey.current = key;
    trackShoppingSearch({ source: 'instore', searchTerm: submittedQuery.trim().slice(0, 200), resultsCount: meta.total, mainResultsCount: 0, instoreResultsCount: meta.total, metadata: { department: category } });
  }, [submittedQuery, category, loading, error, meta.total, analyticsResultsKey]);
  const preferenceFor = (id) => Object.hasOwn(preferences, id) ? preferences[id] : (cartPreferenceMap[id] || '');
  // A typed search is a fresh discovery task, not an extra hidden category
  // constraint. Category tiles remain a separate, explicit filter.
  const submit = (event) => {
    event.preventDefault();
    const nextQuery = query.trim();
    setQuery(nextQuery); setSubmittedQuery(nextQuery); setCategory(''); setPage(1);
    onSearchQueryChange?.(nextQuery);
  };
  const clear = () => {
    setQuery(''); setSubmittedQuery(''); setCategory(''); setPage(1);
    onSearchQueryChange?.('');
    searchRef.current?.focus();
  };
  const editSearch = () => { setQuery(submittedQuery); window.requestAnimationFrame(() => searchRef.current?.focus()); };
  const pages = Math.max(1, Math.ceil(meta.total / meta.pageSize));
  useEffect(() => {
    if (!loading && page > pages) {
      setPage(pages);
      onPageChange?.(pages);
    }
  }, [loading, onPageChange, page, pages]);
  const first = (meta.page - 1) * meta.pageSize + 1;
  const last = Math.min(meta.total, first + products.length - 1);
  const changePage = (next) => {
    setPage(next);
    onPageChange?.(next);
    resultsRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
  };
  const guideActionStyle = { width: '100%', border: 0, padding: 0, background: 'transparent', color: 'inherit', display: 'flex', gap: 12, alignItems: 'center', textAlign: 'left', font: 'inherit', cursor: 'pointer' };
  const searchActive = Boolean(submittedQuery);
  const recoveryQueries = useMemo(() => {
    if (!submittedQuery) return [];
    const original = submittedQuery.toLowerCase().replace(/\s+/g, ' ').trim();
    const intent = parseSearchQuery(submittedQuery);
    return [...new Set([intent.text, ...searchQueryVariants(submittedQuery)])]
      .map((candidate) => String(candidate || '').trim())
      .filter((candidate) => candidate && candidate.toLowerCase() !== original)
      .slice(0, 3);
  }, [submittedQuery]);
  const tryRecoveryQuery = (candidate) => {
    setQuery(candidate); setSubmittedQuery(candidate); setCategory('');
    onSearchQueryChange?.(candidate); setPage(1);
  };
  const requestProduct = () => window.dispatchEvent(new CustomEvent('proto:open-product-request', {
    detail: { query: submittedQuery },
  }));
  const resultFeedback = loading
    ? 'Searching Instore Products…'
    : error
      ? 'Products could not be loaded.'
      : products.length
        ? `${first.toLocaleString()}–${last.toLocaleString()} of ${meta.total.toLocaleString()} products${submittedQuery ? ` for “${submittedQuery}”` : ''}`
        : submittedQuery
          ? `No results for “${submittedQuery}”`
          : 'The collection is currently empty.';

  return <section className={`instore${searchActive ? ' instore--search-active' : ''}`} aria-labelledby="instore-title">
    <header className="instore-hero">
      <div><span className="instore-eyebrow"><Store size={15} aria-hidden="true" /> PROTO · INSTORE PRODUCTS</span><h1 id="instore-title">{searchActive ? 'Instore search' : <>More products,<br />ready to order<span aria-hidden="true">.</span></>}</h1><p>{searchActive ? 'Verified products with current prices. Instore orders are requests; availability is confirmed when packing.' : 'Search by everyday product names, see available stock, and add a colour or design preference for each item.'}</p></div>
      {!searchActive && <ol className="instore-guide">
        <li><button type="button" style={guideActionStyle} onClick={() => searchRef.current?.focus()}><b>01</b><span>Search in plain language</span></button></li>
        <li><button type="button" style={guideActionStyle} onClick={() => resultsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })}><b>02</b><span>Check live stock</span></button></li>
        <li><button type="button" style={guideActionStyle} onClick={() => { resultsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); window.setTimeout(() => resultsRef.current?.querySelector('textarea')?.focus(), 350); }}><b>03</b><span>Add your preference</span></button></li>
      </ol>}
    </header>
    <aside className="instore-disclaimer" aria-label="Product image quality notice"><strong>Product images</strong><span>Some Instore product images are lower resolution and are for reference. Colours and details may differ from the actual product.</span></aside>
    <div className="instore-toolbar">
      <div><span className="instore-kicker">LIVE COLLECTION</span><h2>What are you looking for?</h2><p>Try everyday words, such as “wooden bracelet”.</p></div>
      <form className="instore-search" role="search" onSubmit={submit}>
        <label className="instore-sr-only" htmlFor="instore-search">Search Instore Products</label>
        <div><Search size={18} aria-hidden="true" /><input ref={searchRef} id="instore-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Try bracelets, hair clips, mugs…" maxLength={SEARCH_QUERY_MAX_LENGTH} />{(query || submittedQuery) && <button type="button" onClick={clear} aria-label="Clear search"><X size={16} /></button>}</div>
        <button type="submit">Search <ArrowRight size={16} /></button>
      </form>
    </div>
    {!submittedQuery && tiles.length > 0 && <section className="instore-browse" aria-label="Browse product types">
      <div className="instore-browse-heading"><strong>Browse by category</strong><span>Filter the collection, or continue with all products below.</span></div>
      <nav className="instore-tiles instore-tiles--rail" aria-label="Browse by product type">{tiles.map((tile) => {
      const active = category === tile.label;
      const href = active ? '#/instore-products' : `#/instore-products?browse=${encodeURIComponent(tile.label)}`;
      return <a key={tile.label} href={href} data-category={tile.label} data-active={active} aria-current={active ? 'page' : undefined} aria-label={`Show ${tile.count.toLocaleString()} ${tile.label} products`}><img src={tile.image} alt="" /><span>{tile.label}<small>{tile.count.toLocaleString()} products</small></span><ArrowRight size={16} /></a>;
    })}</nav>
    </section>}
    <div ref={resultsRef} className="instore-results" tabIndex={-1} aria-busy={loading}>
      <div className="instore-results-bar"><p className="instore-summary" role="status" aria-live="polite" aria-atomic="true"><span>{searchActive ? 'Search results' : category ? `${category} products` : 'Instore collection'}</span><strong>{resultFeedback}</strong></p>{searchActive && !loading && <button className="instore-clear-results" type="button" onClick={clear}><X size={16} aria-hidden="true" /> Clear search</button>}</div>
      {loading && <div className="instore-loading" aria-hidden="true"><span className="instore-spinner"><ProtoLogo variant="icon" size={32} tagline={false} /></span><span>Searching products…</span></div>}
      {!loading && error && <div className="instore-state" role="alert"><RefreshCw size={28} /><h3>Let’s try that again</h3><p>We couldn’t load Instore Products. Your basket has not changed.</p><button type="button" onClick={() => setRetry((value) => value + 1)}>Try again</button></div>}
      {!loading && !error && !products.length && <div className="instore-state instore-state--no-results"><PackageSearch size={30} /><h3>{searchActive ? `No products match “${submittedQuery}”` : 'No products found'}</h3><p>{searchActive ? 'Try a broader product phrase below, edit your wording, or send Proto a product request.' : 'Clear the current filter to browse the complete Instore collection.'}</p>{searchActive && recoveryQueries.length > 0 && <div className="instore-recovery" aria-label="Related searches"><span>Try instead</span><div>{recoveryQueries.map((candidate) => <button key={candidate} type="button" onClick={() => tryRecoveryQuery(candidate)}>{candidate}</button>)}</div></div>}<div className="instore-state-actions">{searchActive && <button className="instore-state-secondary" type="button" onClick={editSearch}><Search size={16} aria-hidden="true" /> Edit search</button>}<button type="button" onClick={clear}><X size={16} aria-hidden="true" /> Browse all products</button>{searchActive && <button className="instore-state-request" type="button" onClick={requestProduct}><PackageSearch size={16} aria-hidden="true" /> Request this product</button>}</div></div>}
      {!loading && !error && products.length > 0 && <><div className="instore-grid">{products.map((product, index) => <article key={product.id} className="instore-item"><ProductCard product={product} onSearchEngage={() => { if (submittedQuery.trim()) trackShoppingProduct('search_result_clicked', product, { position: (page - 1) * PAGE_SIZE + index + 1 }); }} addToCart={(item, qty, point, selectedPreference) => { const accepted = addToCart(item, qty, point, preferenceWithNotes(selectedPreference, preferenceFor(product.id))); if (accepted === false) return false; setPreferences((current) => ({ ...current, [product.id]: '' })); return accepted; }} cartQty={cartQtyMap[product.id] || 0} special={specialsMap[product.id] || null} priority={index < 4} preferenceSlot={<InstorePreferenceInput value={preferenceFor(product.id)} onChange={(value) => setPreferences((current) => ({ ...current, [product.id]: value }))} />} /></article>)}</div>{pages > 1 && <nav className="instore-pagination" aria-label="Product pages"><button disabled={page <= 1} type="button" onClick={() => changePage(page - 1)}><ArrowLeft size={16} /> Previous</button><span>Page {page} of {pages.toLocaleString()}</span><button disabled={page >= pages} type="button" onClick={() => changePage(page + 1)}>Next <ArrowRight size={16} /></button></nav>}</>}
    </div>

  </section>;
}
