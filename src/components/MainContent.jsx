import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  LoaderCircle,
  Search,
} from 'lucide-react';
import SchoolCollectionNav from './SchoolCollectionNav';
import { SCHOOL_CATEGORIES } from '../lib/schoolCollection';
import { instoreCatalogue } from '../lib/extendedRange';
import SearchPairings from './SearchPairings';
import ProductCard from './ProductCard';
import { ProductGridSkeleton } from './ProductCardSkeleton';
import CategoryLanding from './CategoryLanding';
import FestiveBanner from './FestiveBanner';
import { InstoreResultCard } from './ExtendedRangePage';
import { slugToLabel } from '../lib/taxonomy';
import { isFestiveSeason } from '../lib/festiveSeason';
import { searchRecoveryTerms } from '../../lib/search-language.mjs';

function cartQtyForProduct(product, cartQtyMap) {
  if (product?.isVariantGroup && Array.isArray(product.variants) && product.variants.length) {
    return product.variants.reduce((sum, variant) => sum + (cartQtyMap[variant.id] || 0), 0);
  }
  return cartQtyMap[product.id] || 0;
}

function specialForProduct(product, specialsMap) {
  return specialsMap[product.id] || null;
}

const PRIORITY_CHUNK_SIZE = 16;
const EMPTY_INSTORE_SEARCH = { query: '', products: [], total: 0, loading: false, error: false };

export default function MainContent({
  products,
  resultsTotal = products.length,
  addToCart,
  cartQtyMap = {},
  onCartQtyChange = () => {},
  specialsMap = {},
  path,
  navigate,
  searchQuery = '',
  onClearSearch = () => {},
  sort = 'best-selling',
  setSort = () => {},
  onShortcut = () => {},
  activeCollection = 'all',
  collectionLabel = 'All Products',
  loading = false,
  catalogueError = false,
  onRetryCatalogue = () => {},
  page = 1,
  totalPages = 1,
  onPageChange = () => {},
  browseCategories = [],
  categoryCounts = {},
  categoryNode = null,
  categories = [],
  onProductPreview = null,
  searchActive = false,
  onSearchProductClick = null,
  inStockOnly = false,
  onResetFilters = () => {},
  onSchoolFilter = () => {},
  onSchoolReset = () => {},
  refinements = {},
  journeyPrompt = null,
  instoreSearch: unscopedInstoreSearch = EMPTY_INSTORE_SEARCH,
  onViewAllInstore = () => {},
}) {
  const isSchoolCollection = activeCollection === 'back-to-school';
  const needsStockCheck = refinements.schoolAvailability === 'needs-checking';
  const schoolCategoryLabel = SCHOOL_CATEGORIES.find(([id]) => id === refinements.schoolCategory)?.[1] || 'All school supplies';
  // Hidden cross-catalogue results must not alter this collection's empty state or announcements.
  const instoreSearch = activeCollection === 'back-to-school' ? EMPTY_INSTORE_SEARCH : unscopedInstoreSearch;
  const [showDelayedSkeleton, setShowDelayedSkeleton] = useState(false);
  const [isGridMuted, setIsGridMuted] = useState(false);
  const [isGridFadeIn, setIsGridFadeIn] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [resultsAnnouncement, setResultsAnnouncement] = useState('');
  const pendingReorderRef = useRef(false);
  const previousBrowseStateRef = useRef(null);
  const hasAnnouncedResultsRef = useRef(false);
  const isCategoryPage = path && path.length > 0;
  const isAllProductsPage = !isCategoryPage && activeCollection === 'all';
  const showCategoryGrid = false; // removed: department pills now live in the sidebar
  const currentLabel = isCategoryPage
    ? slugToLabel(path[path.length - 1])
    : isAllProductsPage ? 'All Wholesale Products' : collectionLabel;
  const backPath = path && path.length > 1 ? path.slice(0, -1) : [];
  const backLabel = backPath.length ? slugToLabel(backPath[backPath.length - 1]) : 'All departments';

  // Show the discovery landing when on a dept/category that has subcategories and no active search
  const showLanding = isCategoryPage && !searchQuery && categoryNode?.children?.length > 0 && activeCollection === 'all';
  const pathKey = path.join('/');
  const searchKey = searchQuery.trim().toLowerCase();
  const refinementsKey = useMemo(
    () => Object.entries(refinements || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}:${value}`)
      .join('|'),
    [refinements],
  );

  // Group products by their next subcategory level when landing is shown and sort is featured.
  const productGroups = useMemo(() => {
    if (!showLanding || sort !== 'featured' || !products.length) return null;
    const groupKeys = [];
    const groupMap = new Map();
    for (const p of products) {
      const cp = p.categoryPath || [];
      const key = cp[path.length] || '__other__';
      if (!groupMap.has(key)) { groupKeys.push(key); groupMap.set(key, []); }
      groupMap.get(key).push(p);
    }
    if (groupKeys.length < 2) return null;
    return groupKeys.map((key) => ({ key, label: key === '__other__' ? 'Other' : slugToLabel(key), products: groupMap.get(key) }));
  }, [products, showLanding, sort, path]);

  useEffect(() => {
    if (!loading) {
      setShowDelayedSkeleton(false);
      return;
    }
    const timer = window.setTimeout(() => setShowDelayedSkeleton(true), 200);
    return () => window.clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncPreference = () => setReduceMotion(media.matches);
    syncPreference();
    if (media.addEventListener) {
      media.addEventListener('change', syncPreference);
      return () => media.removeEventListener('change', syncPreference);
    }
    media.addListener(syncPreference);
    return () => media.removeListener(syncPreference);
  }, []);

  const [visibleCount, setVisibleCount] = useState(Math.min(products.length, PRIORITY_CHUNK_SIZE));
  const idleHandleRef = useRef(null);

  useEffect(() => {
    setVisibleCount(Math.min(products.length, PRIORITY_CHUNK_SIZE));
    if (idleHandleRef.current) {
      if (window.cancelIdleCallback) window.cancelIdleCallback(idleHandleRef.current);
      else clearTimeout(idleHandleRef.current);
    }

    if (products.length <= PRIORITY_CHUNK_SIZE) return undefined;

    const applyRemaining = () => {
      if (products.length) setVisibleCount(products.length);
      idleHandleRef.current = null;
    };

    if (window.requestIdleCallback) {
      idleHandleRef.current = window.requestIdleCallback(applyRemaining, { timeout: 300 });
    } else {
      idleHandleRef.current = window.setTimeout(applyRemaining, 120);
    }

    return () => {
      if (idleHandleRef.current) {
        if (window.cancelIdleCallback) window.cancelIdleCallback(idleHandleRef.current);
        else clearTimeout(idleHandleRef.current);
      }
    };
  }, [products.length]);

  useEffect(() => {
    const nextState = { pathKey, activeCollection, sort, inStockOnly, searchKey, refinementsKey };
    const prevState = previousBrowseStateRef.current;
    previousBrowseStateRef.current = nextState;
    if (!prevState) return;

    const pathChanged = prevState.pathKey !== nextState.pathKey;
    const sortOrFilterChanged = (
      prevState.activeCollection !== nextState.activeCollection
      || prevState.sort !== nextState.sort
      || prevState.inStockOnly !== nextState.inStockOnly
      || prevState.searchKey !== nextState.searchKey
      || prevState.refinementsKey !== nextState.refinementsKey
    );

    if (!pathChanged && sortOrFilterChanged) {
      if (reduceMotion) {
        pendingReorderRef.current = false;
        setIsGridMuted(false);
        setIsGridFadeIn(false);
        return;
      }
      pendingReorderRef.current = true;
      setIsGridMuted(true);
    }
  }, [pathKey, activeCollection, sort, inStockOnly, searchKey, refinementsKey, reduceMotion]);

  useEffect(() => {
    if (reduceMotion) {
      pendingReorderRef.current = false;
      setIsGridMuted(false);
      setIsGridFadeIn(false);
      return;
    }
    if (!pendingReorderRef.current || loading) return;
    pendingReorderRef.current = false;
    setIsGridMuted(false);
    setIsGridFadeIn(true);
    const timer = window.setTimeout(() => setIsGridFadeIn(false), 140);
    return () => window.clearTimeout(timer);
  }, [loading, products, reduceMotion]);

  useEffect(() => {
    if (catalogueError) {
      setResultsAnnouncement(activeCollection === 'back-to-school' ? 'Back to School is unavailable. You can browse all products.' : activeCollection === 'just-added' ? 'Just Added is unavailable. Retry to load this collection.' : 'The main catalogue is unavailable. Retry to complete your search.');
      return;
    }
    if (loading || (searchKey && instoreSearch.loading)) {
      setResultsAnnouncement('Searching products…');
      return;
    }
    const total = Math.max(0, Number(resultsTotal) || 0);
    const additionalInstore = searchKey && !instoreSearch.loading && !instoreSearch.error
      ? Math.max(0, Number(instoreSearch.total) || 0)
      : 0;
    const combinedTotal = total + additionalInstore;
    const message = searchKey && instoreSearch.error
      ? `${total} main catalogue ${total === 1 ? 'product' : 'products'} found. Instore results are unavailable; the search is incomplete.`
      : combinedTotal === 0
      ? 'No products match your current filters.'
      : total === 0 && additionalInstore > 0
        ? `${additionalInstore} products found in Instore.`
        : additionalInstore > 0
          ? `${combinedTotal} matching products across Proto: ${total} in the main catalogue and ${additionalInstore} in Instore.`
      : totalPages > 1
        ? `${total} ${total === 1 ? 'product' : 'products'} found. Page ${page} of ${totalPages}.`
        : `${total} ${total === 1 ? 'product' : 'products'} found.`;

    if (!hasAnnouncedResultsRef.current && !searchKey) {
      hasAnnouncedResultsRef.current = true;
      return;
    }
    setResultsAnnouncement(message);
  }, [
    loading,
    catalogueError,
    resultsTotal,
    page,
    totalPages,
    pathKey,
    searchKey,
    activeCollection,
    inStockOnly,
    sort,
    refinementsKey,
    instoreSearch.loading,
    instoreSearch.error,
    instoreSearch.total,
  ]);

  // The skeleton may only appear when there is NOTHING painted yet. Replacing
  // an already-rendered grid during a background refresh (the 30s revalidate,
  // a sort change resolving from cache, the post-login re-fetch) is what made
  // the main page flicker. With products on screen, a reload happens silently
  // and the new rows simply swap in.
  const shouldShowSkeleton = loading && products.length === 0 && showDelayedSkeleton;
  // While an empty view is still loading (first 200ms before the skeleton), a
  // premature "No products match" flashed on every slow load. Hold blank
  // space instead — the skeleton or the grid takes over within a beat.
  const holdWhileEmptyLoading = loading && products.length === 0 && !showDelayedSkeleton;
  const showResultsControl = !showCategoryGrid || searchQuery || isCategoryPage || activeCollection !== 'all';
  const sortSelectId = useId();
  const resultsControl = showResultsControl ? (
    <div className="results-control">
      {isSchoolCollection && <div className="school-results-copy" role={!loading && !catalogueError ? 'status' : undefined}>
        <strong>{catalogueError ? 'Stock could not be refreshed' : loading ? 'Updating selection…' : `${Math.max(0, Number(resultsTotal) || 0)} ${resultsTotal === 1 ? 'product' : 'products'}`}</strong>
        <span>{schoolCategoryLabel} · {needsStockCheck ? 'Unavailable / needs checking' : 'Confirmed available stock'}</span>
      </div>}
      <div className="results-control-actions">
        <label className="sort-control" htmlFor={sortSelectId}>
          <select id={sortSelectId} value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort products">
            <option value="featured">Featured</option>
            <option value="best-selling">Best Selling</option>
            <option value="newest">Newest</option>
            <option value="price-low">Price: Low to High</option>
            <option value="price-high">Price: High to Low</option>
            <option value="name-asc">A–Z</option>
            <option value="name-desc">Z–A</option>
          </select>
        </label>
      </div>
    </div>
  ) : null;

  const shouldChunk = !productGroups && products.length > PRIORITY_CHUNK_SIZE;
  const displayedProducts = shouldChunk ? products.slice(0, visibleCount) : products;
  const hasPartial = shouldChunk && visibleCount < products.length;
  const skeletonCount = Math.min(products.length - visibleCount, PRIORITY_CHUNK_SIZE);
  const instoreSearchTotal = Math.max(0, Number(instoreSearch.total) || 0);

  return (
    <div className={`catalog-page${isSchoolCollection ? ' catalog-page--school' : ''}`}>
      {isAllProductsPage && !searchQuery && page === 1 && isFestiveSeason() && <FestiveBanner />}

      {/* Category browse pills */}
      {showCategoryGrid && (
        <section className="cat-browse">
          <div className="cat-browse-head">
            <span className="eyebrow">Shop by department</span>
            <h2 className="cat-browse-title">What are you looking for?</h2>
          </div>
          <div className="cat-pill-row">
            {browseCategories.filter((c) => c !== 'uncategorized').map((cat) => (
              <button
                key={cat}
                className="cat-pill"
                onClick={() => navigate([cat])}
                type="button"
              >
                <span className="cat-pill-name">{slugToLabel(cat)}</span>
                <span className="cat-pill-count">{categoryCounts[cat] ?? 0}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {!isSchoolCollection && loading && products.length > 0 && !catalogueError && (
        <p className="catalog-refresh-status" role="status">
          Updating products and availability… Please wait for this message to disappear before checking availability.
        </p>
      )}

      {/* Category discovery landing OR back bar */}
      {isCategoryPage && showLanding && (
        <CategoryLanding
          categoryNode={categoryNode}
          path={path}
          products={products}
          counts={categoryCounts}
          categories={categories}
          navigate={navigate}
          addToCart={addToCart}
          cartQtyMap={cartQtyMap}
          onCartQtyChange={onCartQtyChange}
          onProductPreview={onProductPreview}
          depth={path.length}
        />
      )}
      {isCategoryPage && !showLanding && (
        <div className="cat-back-bar">
          <button className="cat-back-btn" onClick={() => navigate(backPath)} type="button">
            <ArrowLeft size={15} /> {backLabel}
          </button>
          <h2 className="cat-current-label">{currentLabel}</h2>
        </div>
      )}

      {/* Non-all-products collection heading */}
      {!isAllProductsPage && !isCategoryPage && (
        <div className="cat-back-bar">
          <button className="cat-back-btn" onClick={() => onShortcut('start')} type="button">
            <ArrowLeft size={15} /> All products
          </button>
          <h2 className="cat-current-label">{collectionLabel}</h2>
        </div>
      )}

      {isSchoolCollection && <SchoolCollectionNav refinements={refinements} onFilter={onSchoolFilter} onReset={onSchoolReset} />}
      {isSchoolCollection && loading && !catalogueError && (
        <p className="school-loading-status" role="status">Refreshing school products and stock…<span>You can keep choosing product types while availability is checked.</span></p>
      )}

      {searchQuery && (
        <div className="active-search-bar">
          <span className="active-search-label">Searching for</span>
          <span className="active-search-chip">
            <Search size={14} />
            {searchQuery}
          </span>
          <button
            type="button"
            className="active-search-clear"
            onClick={onClearSearch}
            aria-label="Clear search"
          >
            Clear search
          </button>
        </div>
      )}

      {journeyPrompt ? (
        <div className="catalog-utility-row">
          {journeyPrompt}
          {resultsControl}
        </div>
      ) : resultsControl}
      <p className="sr-only" role={isSchoolCollection ? undefined : "status"} aria-live={isSchoolCollection ? "off" : "polite"} aria-atomic="true">{resultsAnnouncement}</p>

      {catalogueError ? (
        <div className="empty-state" role="alert">
          <h3>{activeCollection === 'back-to-school' ? "We couldn’t refresh Back to School." : activeCollection === 'just-added' ? "We couldn't load Just Added." : 'We couldn’t load the main catalogue.'}</h3>
          <p>{activeCollection === 'back-to-school' ? 'Your filters and basket are saved. Try again, or browse all products.' : 'Check your connection, then try again. Your search and basket are still here.'}</p>
          {isSchoolCollection ? <div className="school-state-actions">
            <button onClick={onRetryCatalogue} type="button">Retry Back to School</button>
            <button className="school-secondary-action" onClick={() => onShortcut('start')} type="button">Browse all products</button>
          </div> : <button onClick={onRetryCatalogue} type="button">{activeCollection === 'just-added' ? 'Retry Just Added' : 'Retry catalogue'}</button>}
        </div>
      ) : shouldShowSkeleton ? (
        <ProductGridSkeleton count={12} />
      ) : holdWhileEmptyLoading ? (
        <div aria-hidden="true" style={{ minHeight: '40vh' }} />
      ) : products.length === 0 && !instoreSearch.loading && !instoreSearch.error && instoreSearch.products.length === 0 ? (
        isSchoolCollection ? <div className="empty-state school-empty-state">
          <h3>{searchQuery ? 'No school supplies match your search.' : needsStockCheck ? 'No unavailable or unverified items in this selection.' : 'No confirmed stock in this selection.'}</h3>
          <p>{searchQuery ? 'Try a shorter name or stock code, or clear the search for this product type.' : needsStockCheck ? 'Switch to confirmed stock or choose another product type.' : 'Choose another product type or view unavailable or unverified items.'}</p>
          <div className="school-state-actions">
            {searchQuery ? <button type="button" onClick={onClearSearch}>Clear search</button> : <button type="button" onClick={() => onSchoolFilter('schoolAvailability', needsStockCheck ? 'available' : 'needs-checking')}>{needsStockCheck ? 'View confirmed stock' : 'View unavailable or unverified items'}</button>}
            <button className="school-secondary-action" type="button" onClick={onSchoolReset}>Reset school filters</button>
          </div>
        </div> : <div className="empty-state">
          <Search size={32} />
          <h3>{activeCollection === 'just-added' && !searchQuery ? 'No confirmed in-stock new arrivals in this selection.' : 'No products match your current filters.'}</h3>
          {searchQuery && <p>Try a shorter product name or an exact stock code.</p>}
          {activeCollection === 'just-added' && !searchQuery && <p>New arrivals appear when stock is verified. <a href="/#/">Browse all products</a>.</p>}
          {searchRecoveryTerms(searchQuery).length > 0 && <p>
            Suggested searches (availability may vary):{' '}
            {searchRecoveryTerms(searchQuery).map(term => <a key={term} href={`/#/?q=${encodeURIComponent(term)}`} style={{ marginRight: 12 }}>{term}</a>)}
          </p>}
          {searchQuery && <p><a href="/#/">Browse all products</a></p>}
          <button onClick={activeCollection === 'back-to-school' ? onSchoolReset : onResetFilters} type="button">
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          <div className={`product-grid${isGridMuted ? ' product-grid--muted' : ''}${isGridFadeIn ? ' product-grid--fade-in' : ''}`}>
            {productGroups
              ? productGroups.flatMap((group) => [
                  <div key={`hdr-${group.key}`} className="product-grid-section-header">{group.label}</div>,
                  ...group.products.map((product) => (
                    <ProductCard
                      schoolCollectionCard={isSchoolCollection}
                      key={product.id}
                      product={product}
                      addToCart={addToCart}
                      cartQty={cartQtyForProduct(product, cartQtyMap)}
                      onCartQtyChange={onCartQtyChange}
                      special={specialForProduct(product, specialsMap)}
                      priority={false}
                      onSearchEngage={null}
                      onProductPreview={onProductPreview}
                    />
                  )),
                ])
              : displayedProducts.map((product, idx) => (
                  <ProductCard
                    schoolCollectionCard={isSchoolCollection}
                    key={product.id}
                    product={product}
                    addToCart={addToCart}
                    cartQty={cartQtyForProduct(product, cartQtyMap)}
                    onCartQtyChange={onCartQtyChange}
                    special={specialForProduct(product, specialsMap)}
                    priority={idx < (activeCollection === 'just-added' ? 6 : 16)}
                    onSearchEngage={searchActive && onSearchProductClick ? () => onSearchProductClick(product, idx) : null}
                    onProductPreview={onProductPreview}
                  />
                ))
            }
          </div>

          {hasPartial && (
            <div className="catalog-progress-placeholder" aria-live="polite" aria-atomic="true">
              <ProductGridSkeleton count={skeletonCount || 4} />
            </div>
          )}

          {totalPages > 1 && (
            <div className="pagination-bar">
              <button onClick={() => onPageChange(Math.max(1, page - 1))} type="button" disabled={page <= 1} className="text-action" style={{ opacity: page <= 1 ? 0.4 : 1 }}>
                ← Previous
              </button>
              <span className="pagination-info">Page {page} of {totalPages}</span>
              <button onClick={() => onPageChange(Math.min(totalPages, page + 1))} type="button" disabled={page >= totalPages} className="text-action" style={{ opacity: page >= totalPages ? 0.4 : 1 }}>
                Next →
              </button>
            </div>
          )}
        </>
      )}

      {searchQuery && activeCollection !== 'back-to-school' && (
        <section className="catalog-instore-results" aria-labelledby="catalog-instore-title">
          <div className="catalog-instore-heading"><div><span>INSTORE PRODUCTS</span><h2 id="catalog-instore-title">More matching products across Proto</h2><p>{catalogueError ? 'Main catalogue unavailable' : loading ? 'Searching the main catalogue…' : `${resultsTotal.toLocaleString()} in the main catalogue`}{!instoreSearch.loading && <> · {instoreSearch.error ? 'Instore results unavailable' : `${instoreSearchTotal.toLocaleString()} additional Instore matches. Orders are requests; availability is confirmed when packing.`}</>}</p></div>{instoreSearchTotal > 0 && <button type="button" onClick={onViewAllInstore}>See all {instoreSearchTotal.toLocaleString()} Instore matches</button>}</div>
          {instoreSearch.loading && <div className="catalog-instore-status catalog-instore-status--searching" role="status" aria-live="polite" aria-atomic="true"><LoaderCircle className="catalog-instore-spinner" size={26} aria-hidden="true"/><div><strong>Searching Instore…</strong><p>Checking matches for “{searchQuery}”. Main catalogue results remain available.</p></div></div>}
          <div className="catalog-instore-results-content" aria-busy={instoreSearch.loading}>
          {!instoreSearch.loading && instoreSearch.error && <p className="catalog-instore-status catalog-instore-status--error">Instore results are temporarily unavailable. Main catalogue results above are unaffected.</p>}
          {!instoreSearch.loading && !instoreSearch.error && instoreSearch.total === 0 && <p className="catalog-instore-status">No additional Instore matches found.</p>}
          {!instoreSearch.loading && !instoreSearch.error && instoreSearch.products.length > 0 && <><p className="catalog-instore-preview-count">Showing the first {instoreSearch.products.length.toLocaleString()} matches.</p><div className="catalog-instore-grid">{instoreSearch.products.map((product, index) => <InstoreResultCard key={product.id} product={product} priority={index < 4} addToCart={addToCart} cartQty={cartQtyMap[product.id] || 0} />)}</div></>}
          {!instoreSearch.loading && !instoreSearch.error && instoreSearchTotal > instoreSearch.products.length && <button type="button" className="text-action" aria-label={`Browse all ${instoreSearchTotal.toLocaleString()} Instore matches`} onClick={onViewAllInstore}>See all {instoreSearchTotal.toLocaleString()} Instore matches →</button>}
          </div>
        </section>
      )}

      {searchKey && page === 1 && isAllProductsPage && !inStockOnly && !loading && !catalogueError &&
        !instoreSearch.loading && !instoreSearch.error && (products.length || instoreSearch.products.length) > 0 &&
        <SearchPairings query={searchQuery} hits={products.length ? products : instoreSearch.products}
          instore={!products.length} catalogue={instoreCatalogue()} />}
    </div>
  );
}
