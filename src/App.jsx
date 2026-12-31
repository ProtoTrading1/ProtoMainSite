import { accountPairings, PairingContext } from './lib/pairingContext';
import { requiresInstoreNote } from './lib/instoreNote';
import { parseHash } from './lib/hashRoute';
import { instoreQuantityLimit } from '../lib/sarongi-instore-requests.mjs';
import {AUTOMATIC_STOCK_REFRESH_MS,createStockRefreshGate} from './lib/stockRefreshPolicy.js';
import {excelStockConfirmed} from '../lib/supplier-stock-confirmation.mjs';
import usePersonalisedArrivals from './hooks/usePersonalisedArrivals';
import PersonalisedArrivalTip from './components/PersonalisedArrivalTip';
import { trackShoppingEvent, trackShoppingSearch, trackShoppingProduct, basketQuantityChanges, clearShoppingSearch, trackCatalogueVisit, shoppingSource } from './lib/shoppingAnalytics';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import Header from './components/Header';
import Sidebar from './components/Sidebar';
import MainContent from './components/MainContent';
import { requestJson, withDeadline } from './lib/requestDeadline.mjs';
import { clearPendingCheckout, readPendingCheckout, submittedBasketStillCurrent, writePendingCheckout } from './lib/pendingCheckout.mjs';
import MobileNav from './components/MobileNav';
import ExtendedRangePage from './components/ExtendedRangePage';
import { instoreAvailable } from './lib/instoreAvailability';
import useInstoreSearch from './hooks/useInstoreSearch';
import { instoreCatalogue,subscribeInstoreCatalogue } from './lib/extendedRange';
import { refreshInstoreBasketText } from '../lib/instore-website-content.mjs';
import Drawer from './components/Drawer';
import ProductCard from './components/ProductCard';
import CartFlyAnimation from './components/CartFlyAnimation';
import CustomerJourneyPrompt from './components/CustomerJourneyPrompt';

import lazyWithRetry from './lib/lazyWithRetry';

// Lazy-loaded: only fetched when the user actually triggers these interactions.
const OrderConfirmModal = lazyWithRetry(() => import('./components/OrderConfirmModal'), 'app-order-confirm-modal');
const ReorderModal = lazyWithRetry(() => import('./components/ReorderModal'), 'app-reorder-modal');
import { useHashNav, buildBreadcrumb } from './hooks/useHashNav';
import { instorePageFromRefinements, instorePageRefinements, instoreSearchQueryFromRefinements, instoreSearchRefinements, instoreSearchRoute } from './lib/instoreSearchRoute';
import { catalogueSearchQueryFromRoute, catalogueSearchRoute } from './lib/catalogueSearchRoute';
import { fetchCategoryCounts, fetchDistinctCategories, fetchIdentifierProducts, fetchProductPage, fetchProductsBySkus, DEFAULT_SORT, normalizeCatalogSort, refreshProductCache, refreshSchoolCollection, subscribeCatalogRefresh } from './lib/products';
import { groupProductsByBarcode, spotlightChristmasPenCode } from './lib/productGroups';
import { catalogueResultsForQuery } from './lib/catalogueResultQuery.js';
import { preloadProductImages } from './lib/imageUrl';
import { fetchLastOrder, makeClientRef } from './lib/orders';
import { fetchSpecials, buildSpecialsMap } from './lib/specials';
import { fetchBanner, invalidateBannerCache } from './lib/banner';
import { fetchPopupSpecial, shouldShowPopup, dismissPopup } from './lib/popupSpecial';
import PopupSpecialModal from './components/PopupSpecialModal';
import { authHeaders } from './lib/authHeaders';
import { trackEvent } from './lib/trackEvent';
import { logSearch, logSearchClick, logSearchCartAdd, logSearchOrder } from './lib/searchAnalytics';
import { useLiveTaxonomy } from './lib/useLiveTaxonomy';
import { scrollToTop, scrollToTopSmooth } from './lib/scrollToTop';
import { cartFingerprint, clearAccountCart, getAccountCart, mergeAccountCart, saveAccountCart } from './lib/accountCart';
import { cartSyncFailure } from './lib/cartSyncRecovery.mjs';
import { readPendingCart, writePendingCart, clearPendingCart, backupCartConflict } from './lib/cartSyncJournal.mjs';
import { itemPreferenceFields, normalizeItemPreference } from '../lib/item-preference.mjs';
import { TURTLE_BRACELET_COLOURS, withTurtleBraceletPhoto } from '../lib/kbra2013-colours.mjs';
import { reviewedColourOptions, withReviewedColourPhoto } from '../lib/reviewed-colour-options.mjs';
import { addBasketLine, basketLineKey, basketProductKey, newBasketProductKey, hasNewInvalidBasketIdentity, mergeBasketLines, removeBasketLine, updateBasketLineQuantity } from '../lib/basket-lines.mjs';
import { detectCartPriceChanges } from './lib/cartPriceChanges';
import { trackJourneyEvent } from './lib/journeyAnalytics';
import { isFestiveSeason } from './lib/festiveSeason';
import { startPresenceHeartbeat } from './lib/presence';
import { productDetailId } from './lib/productDetailUrl';
import { selectCustomerDashboardState } from './lib/customerDashboardState';
import { markPortalWelcomeSeen } from './lib/auth';
import { checkoutSnapshotForProduct, isLandedStockAvailable, isToOrderProduct, normaliseStockQty } from '../lib/order-stock-guard.mjs';
import './index.css';
import './festive.css';

const CATALOG_PAGE_SIZE = 60;
// Mirrors MAX_ORDER_LINES in api/send-order.js — the server rejects an order
// with more lines than this, so the cart must not be allowed to exceed it.
const MAX_CART_LINES = 250;
// Keep the add-to-cart confirmation brief so it does not cover the catalogue,
// but never retreat while the customer is inspecting or editing the basket.
// Includes the short slide-in transition. This leaves the completed basket
// preview visible for about one second: quick enough not to interrupt ordering,
// but long enough to notice it and move the pointer over it.
const DRAWER_PEEK_MS = 1200;
const IN_STOCK_ONLY_KEY = 'proto_in_stock_only';
const CATALOG_SORT_KEY = 'proto_catalog_sort';
const CART_STORAGE_KEY = 'proto_cart';
const CART_OWNER_KEY = 'proto_cart_owner';
const CART_LAST_ACTIVITY_KEY = 'proto_cart_last_activity_at';
const CART_INACTIVITY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const CART_EXPIRY_WARN_MS = 7 * 24 * 60 * 60 * 1000;
const CART_EXPIRY_DANGER_MS = 24 * 60 * 60 * 1000;
const CART_QTY_UNLIMITED = 9999;
const CUSTOMER_JOURNEY_SESSION_KEY_PREFIX = 'proto_customer_journey_session_v1';
const BASKET_REMINDER_SCROLL_DISMISS_PX = 96;
const CUSTOMER_JOURNEY_EXIT_MS = 180;

function customerFirstName(customer) {
  const candidate = customer?.first_name
    || customer?.contact_name
    || customer?.name
    || String(customer?.email || '').split('@')[0];
  return String(candidate || '').trim().split(/\s+/)[0] || 'there';
}

function customerJourneySessionKey(customerId, loginSessionKey) {
  if (!customerId || !loginSessionKey) return null;
  return `${CUSTOMER_JOURNEY_SESSION_KEY_PREFIX}:${customerId}:${loginSessionKey}`;
}

function hasShownJourneyThisLogin(customerId, loginSessionKey) {
  const key = customerJourneySessionKey(customerId, loginSessionKey);
  if (!key) return false;
  try {
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function rememberJourneyThisLogin(customerId, loginSessionKey) {
  const key = customerJourneySessionKey(customerId, loginSessionKey);
  if (!key) return;
  try {
    sessionStorage.setItem(key, '1');
  } catch { /* the in-memory guard still prevents repeats during this mount */ }
}

function isExplicitFirstPortalLogin(customer) {
  return Boolean(customer)
    && Object.prototype.hasOwnProperty.call(customer, 'portal_welcome_seen_at')
    && customer.portal_welcome_seen_at === null;
}

function readCartActivityAt() {
  try {
    const raw = Number(localStorage.getItem(CART_LAST_ACTIVITY_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  } catch {
    return null;
  }
}

function readInStockOnly() {
  // Unavailable products stay discoverable and are visually disabled instead
  // of disappearing. Clear the retired preference for returning customers.
  try { sessionStorage.removeItem(IN_STOCK_ONLY_KEY); } catch { /* ignore */ }
  return false;
}

function readInitialSort() {
  // Featured should be the consistent default on every visit/reload.
  return DEFAULT_SORT;
}

function productStockQtyForCart(product) {
  const qtyRaw = product?.stockOnHand ?? product?.stockQty ?? product?.available_stock ?? product?.stock_qty;
  if (qtyRaw === undefined || qtyRaw === null || qtyRaw === '') return null;
  const qty = Number(qtyRaw);
  return Number.isFinite(qty) ? qty : null;
}

function productCanOrderWhenOos(product) {
  // Transit/pre-order alone is insufficient; only confirmed arrived stock or
  // an explicit To order item may request more than recorded on-hand stock.
  return excelStockConfirmed(product) || isToOrderProduct(product) || isLandedStockAvailable(product);
}

function cartQtyCapForProduct(product) {
  if (!product) return 0;
  if (product.colourUnavailable) return 0;
  // Exact matched Sarongi families are picked before payment. Other Instore
  // products retain their recorded-stock ceiling.
  if (product.isExtendedRange === true) return instoreQuantityLimit(product);
  if (productCanOrderWhenOos(product)) return CART_QTY_UNLIMITED;

  const qty = productStockQtyForCart(product);
  // An unverified stock value is not safe to sell as an ordinary in-stock
  // product. The customer can refresh the catalogue; the server independently
  // rejects it until it can verify the live quantity.
  if (qty === null) return 0;
  // Regular catalogue lines may never exceed physical stock on hand. This is
  // duplicated by the authoritative server guard at submission time.
  return normaliseStockQty(qty) || 0;
}

function normalizeCartQtyInput(qty) {
  const numeric = Number(qty);
  if (!Number.isFinite(numeric) || numeric <= 0) return 1;
  return Math.max(1, Math.floor(numeric));
}

async function hydrateAccountCartItems(items) {
  const savedItems = mergeBasketLines(items);
  if (!savedItems.length) return [];
  try {
    const identifiedItems = savedItems.filter(item => newBasketProductKey(item.product));
    if (!identifiedItems.length) return savedItems;
    const bySku = await fetchProductsBySkus(identifiedItems.map((item) => (
      item.product?.id || item.product?.sku || item.product?.code
    )));
    const hydrated=savedItems.map((item) => {
      // Keep unresolved legacy identity evidence, not a guessed live match.
      if (!newBasketProductKey(item.product)) return item;
      const keys = [item.product?.id, item.product?.sku, item.product?.code]
        .map((value) => String(value || '').toUpperCase());
      const live = keys.map((key) => bySku.get(key)).find(Boolean);
      if (!live) return item;
      const galleryOptions=(item.preferenceId||item.preference)&&typeof reviewedColourOptions==='function'
        ?reviewedColourOptions(live):[];
      const hasStableId=Boolean(item.preferenceId);
      const matchingOption=hasStableId
        ?galleryOptions.find(option=>option.id===item.preferenceId)
        :galleryOptions.find(option=>[option.label,...(option.aliases||[])].some(label=>{
          const saved=String(item.preference||'').trim().toLowerCase(),candidate=String(label).trim().toLowerCase();
          return saved===candidate||saved.startsWith(`${candidate};`);
        }));
      if(hasStableId&&!matchingOption)return item;
      const hasColour = TURTLE_BRACELET_COLOURS.some(option => option.label === item.preference);
      const oldLabel=matchingOption&&item.preference
        ?[matchingOption.label,...(matchingOption.aliases||[])].find(label=>{
          const saved=item.preference.trim().toLowerCase(),candidate=String(label).trim().toLowerCase();
          return saved===candidate||saved.startsWith(`${candidate};`);
        }):null;
      const suffix=oldLabel?item.preference.slice(String(oldLabel).length):'';
      const nextLabel=matchingOption?.label||item.preference;
      const nextPreference=suffix?`${nextLabel}${suffix}`:nextLabel;
      const next={...item,product:withReviewedColourPhoto(hasColour?withTurtleBraceletPhoto(live,item.preference):live,
        matchingOption?.label||item.preference,matchingOption?.id||item.preferenceId)};
      if(matchingOption?.id){next.preferenceId=matchingOption.id;next.preference=nextPreference;}
      return next;
    });
    return mergeBasketLines(hydrated);
  } catch {
    return savedItems;
  }
}

function makeCartSyncOperation(accountId, items, activityAt, clearActivityAt = null, intent = 'normal') {
  const fingerprint = cartFingerprint(items);
  if (fingerprint === '[]') {
    return {
      accountId,
      type: 'clear',
      items: [],
      activityAt: clearActivityAt || activityAt || Date.now(),
      fingerprint,
      intent,
    };
  }
  return {
    accountId,
    type: 'save',
    items,
    activityAt: activityAt || Date.now(),
    fingerprint,
    intent: intent === 'restore' ? 'restore' : 'normal',
  };
}

function collectionLabel(collection) {
  if (collection === 'hot') return 'Hot Sellers';
  if (collection === 'clearance') return 'Clearance Stock';
  if (collection === 'specials') return "This Week's Specials";
  if (collection === 'back-to-school') return 'Back to School';
  if (collection === 'just-added') return 'Just Added';
  if (collection === 'instock') return 'In Stock';
  if (collection === 'soldout') return 'Out of Stock';
  return 'All Products';
}

export default function App({
  customer,
  loginSessionKey = '',
  onLogout,
  onViewProfile,
  onViewAdmin,
  requestedReorder = null,
  onRequestedReorderHandled,
}) {
  const profile = useMemo(() => accountPairings(customer?.id), [customer?.id]);
  const { path, refinements, navigate: hashNavigate, setRefinement } = useHashNav();
  const catalogueRefinements = useMemo(() => {
    const next = { ...refinements };
    delete next.product;
    delete next.q;
    delete next.collection;
    return next;
  }, [refinements]);
  const pathKey = path.join('/');
  // Live category tree — fetched from /api/taxonomy on mount so admin renames
  // and new subcategories show up without a redeploy of the bundled snapshot.
  const categories = useLiveTaxonomy();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  // `searchQuery` is the COMMITTED search term. The Header keeps the live input
  // value locally and only pushes here after a short debounce, so typing never
  // re-renders this component (and the whole product grid) per keystroke — that
  // was the "typing is extremely slow" cause.
  const routeSearchQuery = catalogueSearchQueryFromRoute(path, refinements);
  const [searchQuery, setSearchQuery] = useState(routeSearchQuery);
  const [searchResetKey, setSearchResetKey] = useState(0);
  const [inStockOnly, setInStockOnly] = useState(readInStockOnly);
  const [sort, setSort] = useState(readInitialSort);

  const handleSortChange = useCallback((next) => {
    const normalized = normalizeCatalogSort(next);
    setSort(normalized);
    try { sessionStorage.setItem(CATALOG_SORT_KEY, normalized); } catch { /* ignore */ }
  }, []);

  const navigate = useCallback((newPath, newRefinements) => {
    setSearchQuery('');
    const collection = refinements.collection;
    const next = newRefinements ?? (collection && !['instore-products', 'extended-range'].includes(newPath[0]) ? { collection } : {});
    hashNavigate(newPath, next, { scroll: true });
  }, [hashNavigate, refinements.collection]);

  const goAllProducts = useCallback(() => {
    navigate([], {});
  }, [navigate]);

  const navigateForSearch = useCallback((newPath, newRefinements) => {
    const collection = refinements.collection;
    const shouldClearCollection = Boolean(newRefinements?.q) && ['just-added', 'back-to-school', 'specials'].includes(collection);
    const next = collection && !shouldClearCollection && !['instore-products', 'extended-range'].includes(newPath[0])
      ? { ...newRefinements, collection, ...(collection === 'back-to-school' ? { schoolCategory: refinements.schoolCategory || 'all', schoolBookType: refinements.schoolBookType || 'all', schoolAvailability: refinements.schoolAvailability || 'available' } : {}) } : newRefinements;
    hashNavigate(newPath, next, { scroll: true });
  }, [hashNavigate, refinements.collection, refinements.schoolCategory, refinements.schoolBookType, refinements.schoolAvailability]);
  useEffect(() => {
    setSearchQuery((current) => (current === routeSearchQuery ? current : routeSearchQuery));
  }, [routeSearchQuery]);
  const [loading, setLoading] = useState(true);
  const [catalogProducts, setCatalogProducts] = useState([]);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogResultQuery, setCatalogResultQuery] = useState('');
  const [catalogError, setCatalogError] = useState(false);
  const visibleCatalogResults = useMemo(
    () => catalogueResultsForQuery(routeSearchQuery, catalogResultQuery, catalogProducts, catalogTotal),
    [routeSearchQuery, catalogResultQuery, catalogProducts, catalogTotal],
  );
  const catalogueResultsPending = loading || routeSearchQuery.trim() !== catalogResultQuery.trim();
  const instoreSearch = useInstoreSearch(searchQuery, { enabled: instoreAvailable && refinements.collection !== 'back-to-school' });
  const visibleInstoreSearch = useMemo(() => {
    if (instoreSearch.query.trim() === routeSearchQuery.trim()) return instoreSearch;
    return {
      query: routeSearchQuery.trim(),
      products: [],
      total: 0,
      loading: Boolean(routeSearchQuery.trim()),
      error: false,
    };
  }, [instoreSearch, routeSearchQuery]);
  const [counts, setCounts] = useState({ '': 0 });
  const [usingFallback, setUsingFallback] = useState(false);
  const [page, setPage] = useState(1);
  const [cartItems, setCartItems] = useState(() => {
    try {
      const owner = localStorage.getItem(CART_OWNER_KEY);
      if (owner && owner !== customer?.id) return [];
      const stored = JSON.parse(localStorage.getItem(CART_STORAGE_KEY) || '[]');
      return mergeBasketLines(stored);
    } catch { return []; }
  });
  const [cartAnnouncement, setCartAnnouncement] = useState('');
  const [instoreDisplayProducts,setInstoreDisplayProducts]=useState(()=>instoreCatalogue());
  useEffect(()=>subscribeInstoreCatalogue(setInstoreDisplayProducts),[]);
  const cartDisplayItems=useMemo(()=>refreshInstoreBasketText(cartItems,instoreDisplayProducts),[cartItems,instoreDisplayProducts]);
  const [cartPriceChanges, setCartPriceChanges] = useState([]);
  const [cartRevealRequest, setCartRevealRequest] = useState(null);
  const [cartScrollTop, setCartScrollTop] = useState(0);
  const [cartLastActivityAt, setCartLastActivityAt] = useState(readCartActivityAt);
  const [cartClock, setCartClock] = useState(0);
  const [cartSyncStatus, setCartSyncStatus] = useState('loading');
  const [cartSyncIssue, setCartSyncIssue] = useState(null);
  const [cartHasConflict, setCartHasConflict] = useState(false);
  const [cartHydrated, setCartHydrated] = useState(false);
  const [cartPreviewMode, setCartPreviewMode] = useState(false);
  const [flyAnim, setFlyAnim] = useState(null);
  const [drawerPeek, setDrawerPeek] = useState(false);
  const drawerTimerRef = useRef(null);
  const cartRevealSequenceRef = useRef(0);
  const cartTriggerRef = useRef(null);
  const desktopCartRef = useRef(null);
  const mobileCartDialogRef = useRef(null);
  const searchTrackRef = useRef({ rowId: null, searchedAt: null, term: '' });
  const instoreSearchInputRef = useRef(null);
  const lastSearchLogKeyRef = useRef('');
  const searchLogRequestRef = useRef(null);
  const hasInitializedCartAnnouncementRef = useRef(false);
  const prevCartSnapshotRef = useRef({ count: 0, total: 0 });
  const cartHydratedRef = useRef(false);
  // Account-cart persistence is intentionally disabled on Vercel Preview so a
  // reviewer cannot read or alter a real customer's saved basket. When the API
  // confirms that condition, this ref enables an on-device demo basket only.
  const cartPreviewModeRef = useRef(false);
  const cartRevisionRef = useRef(0);
  const lastSavedCartRef = useRef('');
  const cartAccountRef = useRef(customer?.id || null);
  const currentCartRef = useRef({ items: cartItems, activityAt: cartLastActivityAt });
  const pendingCartSyncRef = useRef(null);
  const cartSyncInFlightRef = useRef(false);
  const cartConflictRef = useRef(false);
  const cartAutomaticRetryBlockedRef = useRef(false);
  const cartUndoTokenRef = useRef(null);
  const cartSyncTimerRef = useRef(null);
  const cartSyncRetryCountRef = useRef(0);
  const cartSyncDrainRef = useRef(null);
  const cartHydrateRetryRef = useRef(null);
  // Focus, visibility and the 30-second safety poll can land in the same
  // event turn. Keep one read in flight so an intermittent connection cannot
  // create a burst of identical basket refresh failures.
  const cartRefreshInFlightRef = useRef(false);
  const cartClearActivityAtRef = useRef(null);
  const cartClearIntentRef = useRef('normal');
  const cartRestoreFingerprintRef = useRef(null);
  // An unresolved request survives basket edits and reloads. A new reference
  // must never replace an outcome that may already have committed on the server.
  const checkoutRefRef = useRef(null);
  const lastCheckoutOptionsRef = useRef(null);
  const lastCheckoutSubmissionRef = useRef(null);
  const pendingCheckoutRef = useRef(null);
  const pendingCheckoutStorageErrorRef = useRef(null);
  const checkoutSendingRef = useRef(false);
  const [clearedCartSnapshot, setClearedCartSnapshot] = useState(null);
  const activeCollection = ['hot', 'clearance', 'specials', 'just-added', 'back-to-school', 'instock', 'soldout'].includes(refinements.collection)
    ? refinements.collection : 'all';
  const [catalogRefreshKey, setCatalogRefreshKey] = useState(0);
  const [reorderModal, setReorderModal] = useState(false);
  const [lastOrder, setLastOrder] = useState(null);
  const [orderHistoryResolved, setOrderHistoryResolved] = useState(false);
  const [orderHistoryAvailable, setOrderHistoryAvailable] = useState(false);
  const [customerJourney, setCustomerJourney] = useState(null);
  const [journeyReady, setJourneyReady] = useState(false);
  const [loginBasketSnapshot, setLoginBasketSnapshot] = useState(null);
  const [browseCategories, setBrowseCategories] = useState([]);
  const [specialsMap, setSpecialsMap] = useState({});
  const [bannerConfig, setBannerConfig] = useState(null);
  const [popupConfig, setPopupConfig] = useState(null);
  const [showPopup, setShowPopup] = useState(false);
  const journeyAccountRef = useRef(null);
  const basketLinkOpened = useRef(false);

  useEffect(() => {
    journeyAccountRef.current = null;
    setJourneyReady(false);
    setCustomerJourney(null);
    setLoginBasketSnapshot(null);
  }, [customer?.id]);

  useEffect(() => {
    currentCartRef.current = { items: cartItems, activityAt: cartLastActivityAt };
  }, [cartItems, cartLastActivityAt]);

  const restoreCartTriggerFocus = useCallback(() => {
    const trigger = cartTriggerRef.current;
    cartTriggerRef.current = null;
    window.requestAnimationFrame(() => trigger?.focus());
  }, []);

  const closeDesktopCart = useCallback(({ restoreFocus = true } = {}) => {
    setCartDrawerOpen(false);
    setDrawerPeek(false);
    if (drawerTimerRef.current) clearTimeout(drawerTimerRef.current);
    if (restoreFocus) restoreCartTriggerFocus();
  }, [restoreCartTriggerFocus]);

  const pauseDrawerPeek = useCallback(() => {
    if (!drawerPeek || cartDrawerOpen) return;
    if (drawerTimerRef.current) {
      window.clearTimeout(drawerTimerRef.current);
      drawerTimerRef.current = null;
    }
  }, [cartDrawerOpen, drawerPeek]);

  const resumeDrawerPeek = useCallback(() => {
    if (!drawerPeek || cartDrawerOpen) return;
    if (drawerTimerRef.current) window.clearTimeout(drawerTimerRef.current);
    drawerTimerRef.current = window.setTimeout(() => {
      setDrawerPeek(false);
      drawerTimerRef.current = null;
    }, DRAWER_PEEK_MS);
  }, [cartDrawerOpen, drawerPeek]);

  const closeMobileCart = useCallback(({ restoreFocus = true } = {}) => {
    setMobileCartOpen(false);
    if (restoreFocus) restoreCartTriggerFocus();
  }, [restoreCartTriggerFocus]);

  const handleCartOpen = useCallback((event) => {
    const eventTrigger = event?.currentTarget;
    const persistentTrigger = eventTrigger?.closest?.('.customer-journey-prompt')
      ? document.querySelector(
        window.innerWidth <= 900
          ? '[data-cart-trigger="mobile"]'
          : '[data-cart-trigger="desktop"]',
      )
      : eventTrigger;
    cartTriggerRef.current = persistentTrigger || document.activeElement;
    setCustomerJourney(null);
    if (window.innerWidth > 1200) setCartDrawerOpen(true);
    else setMobileCartOpen(true);
  }, []);

  const goHome = useCallback(() => {
    try { sessionStorage.removeItem(IN_STOCK_ONLY_KEY); } catch { /* ignore */ }
    try { sessionStorage.removeItem(CATALOG_SORT_KEY); } catch { /* ignore */ }
    setSearchQuery('');
    setSort(DEFAULT_SORT);
    setInStockOnly(false);
    hashNavigate([], {}, { scroll: false });
    scrollToTopSmooth();
  }, [hashNavigate]);

  useEffect(() => {
    try {
      if (cartItems.length) localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
      else localStorage.removeItem(CART_STORAGE_KEY);
    } catch { /* ignore */ }
  }, [cartItems]);

  useEffect(() => {
    if (!cartItems.length) {
      if (cartLastActivityAt !== null) setCartLastActivityAt(null);
      try { localStorage.removeItem(CART_LAST_ACTIVITY_KEY); } catch { /* ignore */ }
      return;
    }
    if (cartLastActivityAt) return;
    const now = Date.now();
    setCartLastActivityAt(now);
    try { localStorage.setItem(CART_LAST_ACTIVITY_KEY, String(now)); } catch { /* ignore */ }
  }, [cartItems.length, cartLastActivityAt]);

  const scheduleCartSync = useCallback((delay = 0) => {
    if (cartSyncTimerRef.current) window.clearTimeout(cartSyncTimerRef.current);
    cartSyncTimerRef.current = window.setTimeout(() => {
      cartSyncTimerRef.current = null;
      void cartSyncDrainRef.current?.();
    }, delay);
  }, []);

  const drainCartSyncQueue = useCallback(async () => {
    if (cartPreviewModeRef.current || cartConflictRef.current || cartAutomaticRetryBlockedRef.current || cartSyncInFlightRef.current || !cartHydratedRef.current) return;
    const operation = pendingCartSyncRef.current;
    const accountId = cartAccountRef.current;
    if (!operation || !accountId || operation.accountId !== accountId) return;

    pendingCartSyncRef.current = null;
    cartSyncInFlightRef.current = true;
    const dispatchedItems = currentCartRef.current.items;
    const dispatchedActivityAt = currentCartRef.current.activityAt;
    operation.baseRevision ??= cartRevisionRef.current;
    writePendingCart(localStorage, accountId, operation, operation.baseRevision);
    setCartSyncStatus('saving');
    let acknowledged = false;
    let automaticRetryAllowed = true;
    try {
      const saved = operation.type === 'clear'
        ? await clearAccountCart(operation.baseRevision, operation.activityAt)
        : await saveAccountCart(operation.items, operation.activityAt, operation.baseRevision);
      if (cartAccountRef.current !== accountId) return;
      cartRevisionRef.current = Number(saved.revision || 0);
      lastSavedCartRef.current = cartFingerprint(saved.items);
      if (operation.type === 'clear') {
        cartClearActivityAtRef.current = null;
        cartClearIntentRef.current = 'normal';
      }
      if (operation.intent === 'restore') cartRestoreFingerprintRef.current = null;
      cartSyncRetryCountRef.current = 0;
      acknowledged = true;
    } catch (error) {
      if (cartAccountRef.current !== accountId) return;
      const restoreConflict = operation.intent === 'restore'
        && error.status === 409
        && Array.isArray(error.data?.items);
      const submittedClearConflict = operation.intent === 'submitted_clear'
        && error.status === 409
        && Array.isArray(error.data?.items);
      if (restoreConflict || submittedClearConflict) {
        const hasNewerLocalIntent = () => currentCartRef.current.items !== dispatchedItems
          || currentCartRef.current.activityAt !== dispatchedActivityAt;
        if (hasNewerLocalIntent()) {
          cartConflictRef.current = true;
          setCartHasConflict(true);
          setCartSyncIssue(cartSyncFailure(error));
          setCartSyncStatus('error');
          return;
        }
        const remoteItems = await hydrateAccountCartItems(error.data.items);
        if (cartAccountRef.current !== accountId) return;
        if (hasNewerLocalIntent()) {
          cartConflictRef.current = true;
          setCartHasConflict(true);
          setCartSyncIssue(cartSyncFailure(error));
          setCartSyncStatus('error');
          return;
        }
        const remoteActivityAt = error.data.activityAt || null;
        cartRevisionRef.current = Number(error.data.revision || 0);
        lastSavedCartRef.current = cartFingerprint(remoteItems);
        cartRestoreFingerprintRef.current = null;
        cartClearIntentRef.current = 'normal';
        setCartItems(remoteItems);
        setCartLastActivityAt(remoteActivityAt);
        currentCartRef.current = { items: remoteItems, activityAt: remoteActivityAt };
        setClearedCartSnapshot(null);
        setCartAnnouncement(submittedClearConflict
          ? 'Your order was received. A newer basket from another device has been kept.'
          : 'A newer basket was saved on another device, so the older cleared basket was not restored.');
      } else if (error.status === 409 && Array.isArray(error.data?.items)) {
        // A timeout may have committed already. A matching snapshot is an
        // acknowledgement; divergence is NOT authority to overwrite a device.
        if (cartFingerprint(error.data.items) === operation.fingerprint) {
          cartRevisionRef.current = Number(error.data.revision || 0);
          lastSavedCartRef.current = operation.fingerprint;
          cartSyncRetryCountRef.current = 0;
          acknowledged = true;
        } else {
          cartConflictRef.current = true;
          setCartHasConflict(true);
          pendingCartSyncRef.current ||= operation;
          setCartSyncIssue(cartSyncFailure(error));
          setCartSyncStatus('error');
        }
      } else {
        automaticRetryAllowed = ![400, 401, 403, 413, 422].includes(error?.status);
        cartAutomaticRetryBlockedRef.current = !automaticRetryAllowed;
        cartSyncRetryCountRef.current += 1;
        setCartSyncIssue(cartSyncFailure(error));
        setCartSyncStatus('error');
        trackJourneyEvent('basket_sync_failed', {
          journey: 'basket',
          step: operation.type,
          outcome: 'error',
          metadata: { retry: cartSyncRetryCountRef.current },
        });
      }
      if (!restoreConflict && !submittedClearConflict && !cartConflictRef.current) {
        const latest = currentCartRef.current;
        const latestFingerprint = cartFingerprint(latest.items);
        const nextOperation = makeCartSyncOperation(
          accountId,
          latest.items,
          latest.activityAt,
          cartClearActivityAtRef.current,
          cartRestoreFingerprintRef.current === latestFingerprint ? 'restore' : cartClearIntentRef.current,
        );
        if (nextOperation.type === 'clear') cartClearActivityAtRef.current = nextOperation.activityAt;
        pendingCartSyncRef.current = nextOperation;
      }
    } finally {
      cartSyncInFlightRef.current = false;
      if (cartAccountRef.current === accountId) {
        const latest = currentCartRef.current;
        const latestFingerprint = cartFingerprint(latest.items);
        if (latestFingerprint !== lastSavedCartRef.current && !pendingCartSyncRef.current) {
          const nextOperation = makeCartSyncOperation(
            accountId,
            latest.items,
            latest.activityAt,
            cartClearActivityAtRef.current,
            cartRestoreFingerprintRef.current === latestFingerprint ? 'restore' : cartClearIntentRef.current,
          );
          if (nextOperation.type === 'clear') cartClearActivityAtRef.current = nextOperation.activityAt;
          pendingCartSyncRef.current = nextOperation;
        }
        if (cartConflictRef.current) {
          setCartSyncStatus('error');
        } else if (pendingCartSyncRef.current) {
          if (acknowledged) {
            pendingCartSyncRef.current.baseRevision = cartRevisionRef.current;
            writePendingCart(localStorage, accountId, pendingCartSyncRef.current, cartRevisionRef.current);
          }
          const retryDelay = cartSyncRetryCountRef.current
            ? Math.min(30_000, 1000 * (2 ** Math.min(5, cartSyncRetryCountRef.current - 1)))
            : 0;
          if (automaticRetryAllowed) scheduleCartSync(retryDelay);
          else {
            if (cartSyncTimerRef.current) window.clearTimeout(cartSyncTimerRef.current);
            cartSyncTimerRef.current = null;
            setCartSyncStatus('error');
          }
        } else {
          clearPendingCart(localStorage, accountId);
          setCartSyncStatus('saved');
        }
      }
    }
  }, [scheduleCartSync]);
  useEffect(() => {
    cartSyncDrainRef.current = drainCartSyncQueue;
  }, [drainCartSyncQueue]);

  // Tell the admin dashboard this customer is browsing. Keyed on the account
  // id so signing out (or switching account) clears the previous row rather
  // than leaving a ghost in the live count until the window lapses.
  useEffect(() => {
    if (!customer?.id) return undefined;
    return startPresenceHeartbeat();
  }, [customer?.id]);

  // Merge this browser's basket into the account before allowing mutations.
  // Failed hydration is retried while the local basket remains safely visible.
  useEffect(() => {
    const uid = customer?.id || null;
    if (!uid) return;
    let cancelled = false;
    let hydrationRetryTimer = null;
    let hydrationFailures = 0;
    let hydrationInFlight = false;
    const previousUid = cartAccountRef.current;
    cartAccountRef.current = uid;
    cartHydratedRef.current = false;
    cartConflictRef.current = false;
    setCartHasConflict(false);
    cartAutomaticRetryBlockedRef.current = false;
    cartPreviewModeRef.current = false;
    setCartPreviewMode(false);
    setCartHydrated(false);
    setLoginBasketSnapshot(null);
    setCartSyncStatus('loading');
    setCartSyncIssue(null);
    pendingCartSyncRef.current = null;
    cartSyncRetryCountRef.current = 0;
    if (cartSyncTimerRef.current) window.clearTimeout(cartSyncTimerRef.current);

    let localItems = [];
    let localActivityAt = null;
    const pendingDraft = readPendingCart(localStorage, uid);
    try {
      const owner = localStorage.getItem(CART_OWNER_KEY);
      if (!owner || owner === uid) {
        const stored = JSON.parse(localStorage.getItem(CART_STORAGE_KEY) || '[]');
        localItems = mergeBasketLines(stored);
        localActivityAt = readCartActivityAt();
        if (localItems.length && !localActivityAt) {
          localActivityAt = Date.now();
          localStorage.setItem(CART_LAST_ACTIVITY_KEY, String(localActivityAt));
        }
      } else {
        // Never leave the previous account's basket under the new owner key.
        localStorage.removeItem(CART_STORAGE_KEY);
        localStorage.removeItem(CART_LAST_ACTIVITY_KEY);
      }
      localStorage.setItem(CART_OWNER_KEY, uid);
    } catch { /* use the in-memory fallback */ }
    if (pendingDraft) {
      localItems = mergeBasketLines(pendingDraft.items);
      localActivityAt = pendingDraft.activityAt;
    }

    if (previousUid && previousUid !== uid) {
      setCartItems([]);
      setCartPriceChanges([]);
      setCartLastActivityAt(null);
      currentCartRef.current = { items: [], activityAt: null };
    }

    const hydrate = async () => {
      // Manual retry and the backoff timer must not race account imports.
      if (cancelled || hydrationInFlight) return;
      hydrationInFlight = true;
      setCartSyncStatus('loading');
      try {
        // Unverified device-only legacy lines are retained for explicit review,
        // never imported as new invalid account lines or silently discarded.
        if (localItems.some(item => !newBasketProductKey(item.product))) {
          const remote = await getAccountCart();
          if (cancelled || cartAccountRef.current !== uid) return;
          if (hasNewInvalidBasketIdentity(localItems, remote.items)) {
            const backedUp = backupCartConflict(localStorage, uid,
              { items: localItems, activityAt: localActivityAt }, remote);
            cartRevisionRef.current = remote.revision;
            lastSavedCartRef.current = cartFingerprint(remote.items);
            currentCartRef.current = { items: localItems, activityAt: localActivityAt };
            setCartItems(localItems);
            setCartLastActivityAt(localActivityAt);
            setCartPriceChanges([]);
            cartConflictRef.current = true;
            setCartHasConflict(true);
            cartHydratedRef.current = true;
            setCartHydrated(true);
            setCartSyncIssue(backedUp ? cartSyncFailure({ code: 'cart_identity' }) : {
              code: 'cart_backup', detail: 'Your items are still here, but a recovery copy could not be saved on this device. Contact Proto before changing this basket.',
            });
            setCartSyncStatus('error');
            return;
          }
        }
        const accountCart = await mergeAccountCart(localItems, localActivityAt);
        if (pendingDraft && cartFingerprint(accountCart.items) !== cartFingerprint(pendingDraft.items)) {
          const draftItems = await hydrateAccountCartItems(pendingDraft.items);
          if (cancelled || cartAccountRef.current !== uid) return;
          cartRevisionRef.current = pendingDraft.baseRevision;
          lastSavedCartRef.current = cartFingerprint(accountCart.items);
          setCartItems(draftItems);
          setCartLastActivityAt(localActivityAt);
          currentCartRef.current = { items: draftItems, activityAt: localActivityAt };
          cartHydratedRef.current = true;
          setCartHydrated(true);
          if (accountCart.revision !== pendingDraft.baseRevision) {
            cartConflictRef.current = true;
            setCartHasConflict(true);
            setCartSyncIssue(cartSyncFailure({ status: 409 }));
            setCartSyncStatus('error');
          } else {
            cartClearActivityAtRef.current = pendingDraft.type === 'clear' ? pendingDraft.activityAt : null;
            cartClearIntentRef.current = pendingDraft.intent;
            setCartSyncStatus('saving');
          }
          return;
        }
        const hydratedItems = await hydrateAccountCartItems(accountCart.items);
        if (cancelled || cartAccountRef.current !== uid) return;
        cartRevisionRef.current = Number(accountCart.revision || 0);
        lastSavedCartRef.current = cartFingerprint(hydratedItems);
        setLoginBasketSnapshot({
          accountId: uid,
          fingerprint: cartFingerprint(hydratedItems),
          itemCount: hydratedItems.reduce(
            (count, item) => count + Math.max(0, Number(item.qty) || 0),
            0,
          ),
          totalInclVat: hydratedItems.reduce(
            (total, item) => total + (
              (Number(item.product.price) || 0) * Math.max(0, Number(item.qty) || 0)
            ),
            0,
          ),
        });
        setCartItems(hydratedItems);
        setCartPriceChanges(detectCartPriceChanges(accountCart.items, hydratedItems));
        setCartLastActivityAt(accountCart.activityAt || null);
        currentCartRef.current = { items: hydratedItems, activityAt: accountCart.activityAt || null };
        setCartClock(Date.now());
        cartHydratedRef.current = true;
        setCartHydrated(true);
        setCartSyncStatus('saved');
        clearPendingCart(localStorage, uid);
      } catch (error) {
        if (cancelled || cartAccountRef.current !== uid) return;
        // Preview deployments intentionally return 403 for account-cart so a
        // reviewer cannot read or alter a real customer's saved basket. Some
        // Vercel edge responses omit the JSON message, therefore the preview
        // host and status are the dependable boundary. Keep this strictly off
        // the live custom domain so a real account permission failure remains
        // visible rather than being hidden by local mode.
        const previewBasketBlocked = window.location.hostname.endsWith('.vercel.app')
          && error?.status === 403;
        if (previewBasketBlocked) {
          // This is the expected preview security boundary, not a failed
          // customer basket. Permit add/remove/quantity demonstration locally
          // without retrying or writing to the account service.
          cartPreviewModeRef.current = true;
          setCartPreviewMode(true);
          cartRevisionRef.current = 0;
          lastSavedCartRef.current = cartFingerprint(localItems);
          setCartItems(localItems);
          setCartPriceChanges([]);
          setCartLastActivityAt(localActivityAt);
          currentCartRef.current = { items: localItems, activityAt: localActivityAt };
          setCartClock(Date.now());
          cartHydratedRef.current = true;
          setCartHydrated(true);
          setCartSyncStatus('preview');
          return;
        }
        hydrationFailures += 1;
        setCartSyncIssue(cartSyncFailure(error));
        setCartItems(localItems);
        setCartLastActivityAt(localActivityAt);
        currentCartRef.current = { items: localItems, activityAt: localActivityAt };
        setCartSyncStatus('error');
        // Record only a safe failure category and avoid a three-second retry
        // loop during an outage. Basket contents are never included here.
        if (hydrationFailures === 1 || hydrationFailures % 5 === 0) {
          trackJourneyEvent('basket_sync_failed', {
            journey: 'basket',
            step: 'hydrate',
            outcome: 'error',
            metadata: {
              retry: true,
              attempt: hydrationFailures,
              status: Number.isInteger(error?.status) ? error.status : null,
            },
          });
        }
        const retryDelay = Math.min(30_000, 3000 * (2 ** Math.min(4, hydrationFailures - 1)));
        // Repeating an unchanged invalid basket or permission failure cannot
        // recover it. Leave the local basket intact and offer an explicit retry.
        if (![400, 401, 403, 413, 422].includes(error?.status)) {
          hydrationRetryTimer = window.setTimeout(hydrate, retryDelay);
        }
      } finally {
        hydrationInFlight = false;
      }
    };
    cartHydrateRetryRef.current = () => {
      if (hydrationRetryTimer) window.clearTimeout(hydrationRetryTimer);
      hydrationRetryTimer = null;
      return hydrate();
    };
    void hydrate();

    return () => {
      cancelled = true;
      if (hydrationRetryTimer) window.clearTimeout(hydrationRetryTimer);
      cartHydrateRetryRef.current = null;
    };
  }, [customer?.id]);

  useEffect(() => {
    if (!customer?.id || !cartHydratedRef.current || cartPreviewModeRef.current) return undefined;
    const fingerprint = cartFingerprint(cartItems);
    if (fingerprint === lastSavedCartRef.current && !cartSyncInFlightRef.current && !cartConflictRef.current) {
      if (cartSyncTimerRef.current) window.clearTimeout(cartSyncTimerRef.current);
      cartSyncTimerRef.current = null;
      pendingCartSyncRef.current = null;
      cartClearActivityAtRef.current = null;
      cartClearIntentRef.current = 'normal';
      cartRestoreFingerprintRef.current = null;
      clearPendingCart(localStorage, customer.id);
      setCartSyncStatus('saved');
      return undefined;
    }
    const nextOperation = makeCartSyncOperation(
      customer.id,
      cartItems,
      cartLastActivityAt,
      cartClearActivityAtRef.current,
      cartRestoreFingerprintRef.current === fingerprint ? 'restore' : cartClearIntentRef.current,
    );
    if (nextOperation.type === 'clear') cartClearActivityAtRef.current = nextOperation.activityAt;
    const existingDraft = readPendingCart(localStorage, customer.id);
    writePendingCart(localStorage, customer.id, nextOperation, existingDraft?.baseRevision ?? cartRevisionRef.current);
    pendingCartSyncRef.current = nextOperation;
    if (cartConflictRef.current) return undefined;
    cartAutomaticRetryBlockedRef.current = false;
    setCartSyncStatus('saving');
    scheduleCartSync(450);
    return undefined;
  }, [cartItems, cartLastActivityAt, customer?.id, scheduleCartSync]);

  const refreshAccountCart = useCallback(async () => {
    const accountId = cartAccountRef.current;
    if (cartPreviewModeRef.current || !accountId || !cartHydratedRef.current
        || cartSyncInFlightRef.current || cartRefreshInFlightRef.current
        || pendingCartSyncRef.current) return;
    cartRefreshInFlightRef.current = true;
    const beforeFingerprint = cartFingerprint(currentCartRef.current.items);
    if (beforeFingerprint !== lastSavedCartRef.current) {
      cartRefreshInFlightRef.current = false;
      return;
    }
    try {
      const remote = await getAccountCart();
      if (cartAccountRef.current !== accountId || cartSyncInFlightRef.current || pendingCartSyncRef.current) return;
      if (Number(remote.revision || 0) <= cartRevisionRef.current) {
        setCartSyncStatus('saved');
        return;
      }
      if (cartFingerprint(currentCartRef.current.items) !== beforeFingerprint) return;
      const hydratedItems = await hydrateAccountCartItems(remote.items);
      if (cartAccountRef.current !== accountId || cartSyncInFlightRef.current || pendingCartSyncRef.current) return;
      if (cartFingerprint(currentCartRef.current.items) !== beforeFingerprint) return;
      if (Number(remote.revision || 0) <= cartRevisionRef.current) return;
      cartUndoTokenRef.current = null;
      setClearedCartSnapshot(null);
      cartRevisionRef.current = Number(remote.revision || 0);
      lastSavedCartRef.current = cartFingerprint(hydratedItems);
      setCartItems(hydratedItems);
      setCartPriceChanges(detectCartPriceChanges(remote.items, hydratedItems));
      setCartLastActivityAt(remote.activityAt || null);
      currentCartRef.current = { items: hydratedItems, activityAt: remote.activityAt || null };
      setCartClock(Date.now());
      setCartSyncStatus('saved');
    } catch (error) {
      // Keep the device copy, but make the failed account sync visible.
      setCartSyncIssue(cartSyncFailure(error));
      setCartSyncStatus('error');
      trackJourneyEvent('basket_sync_failed', {
        journey: 'basket',
        step: 'refresh',
        outcome: 'error',
      });
    } finally {
      cartRefreshInFlightRef.current = false;
    }
  }, []);

  const cartConflictRecoveryRef = useRef(false);
  const resolveCartConflict = useCallback(async () => {
    const accountId = cartAccountRef.current;
    if (!accountId || !cartConflictRef.current || cartConflictRecoveryRef.current
      || cartSyncInFlightRef.current || cartPreviewModeRef.current) return;
    cartConflictRecoveryRef.current = true;
    setCartSyncStatus('saving');
    try {
      // Read the current revision immediately before the customer's chosen
      // replacement. The server still rejects any intervening write with 409.
      const remote = await getAccountCart();
      if (cartAccountRef.current !== accountId) return;
      const latest = currentCartRef.current;
      if (hasNewInvalidBasketIdentity(latest.items, remote.items)) {
        setCartSyncIssue(cartSyncFailure({ code: 'cart_identity' }));
        setCartSyncStatus('error');
        return;
      }
      const operation = makeCartSyncOperation(accountId, latest.items, latest.activityAt,
        cartClearActivityAtRef.current, 'normal');
      operation.baseRevision = remote.revision;
      if (!backupCartConflict(localStorage, accountId, latest, remote)
        || !writePendingCart(localStorage, accountId, operation, remote.revision)) {
        setCartSyncIssue({ code: 'cart_backup', detail: 'We could not keep a recovery copy on this device. Your items are still here. Free some browser storage, then try keeping these items again, or contact Proto.' });
        setCartSyncStatus('error');
        return;
      }
      cartRevisionRef.current = remote.revision;
      lastSavedCartRef.current = cartFingerprint(remote.items);
      pendingCartSyncRef.current = operation;
      cartRestoreFingerprintRef.current = null;
      cartClearIntentRef.current = 'normal';
      cartConflictRef.current = false;
      setCartHasConflict(false);
      cartAutomaticRetryBlockedRef.current = false;
      cartSyncRetryCountRef.current = 0;
      setCartSyncIssue(null);
      setCartAnnouncement('Both baskets have a recovery copy on this device. Saving the items shown here to your account.');
      scheduleCartSync(0);
    } catch (error) {
      if (cartAccountRef.current !== accountId) return;
      setCartSyncIssue(cartSyncFailure(error));
      setCartSyncStatus('error');
    } finally {
      cartConflictRecoveryRef.current = false;
    }
  }, [scheduleCartSync]);

  const retryCartSync = useCallback(() => {
    if (!customer?.id) return;
    if (cartConflictRef.current) {
      setCartSyncStatus('error');
      setCartSyncIssue(cartSyncFailure({ status: 409 }));
      return;
    }
    if (cartPreviewModeRef.current) {
      setCartSyncStatus('preview');
      return;
    }
    if (!cartHydratedRef.current) {
      setCartSyncStatus('loading');
      void cartHydrateRetryRef.current?.();
      return;
    }
    cartAutomaticRetryBlockedRef.current = false;
    setCartSyncStatus('saving');
    if (pendingCartSyncRef.current) scheduleCartSync(0);
    else void refreshAccountCart();
  }, [customer?.id, refreshAccountCart, scheduleCartSync]);

  useEffect(() => {
    if (!customer?.id) return undefined;
    const retryAndRefresh = () => {
      if (cartAutomaticRetryBlockedRef.current) return;
      if (pendingCartSyncRef.current) scheduleCartSync(0);
      else void refreshAccountCart();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') retryAndRefresh();
    };
    window.addEventListener('focus', retryAndRefresh);
    window.addEventListener('online', retryAndRefresh);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshAccountCart();
    }, 30_000);
    return () => {
      window.removeEventListener('focus', retryAndRefresh);
      window.removeEventListener('online', retryAndRefresh);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(pollTimer);
    };
  }, [customer?.id, refreshAccountCart, scheduleCartSync]);

  useEffect(() => {
    setCartClock(Date.now());
    const timer = window.setInterval(() => setCartClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!mobileCartOpen) return undefined;
    const dialog = mobileCartDialogRef.current;
    const previousBodyOverflow = document.body.style.overflow;
    const previousBodyOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    const focusFrame = window.requestAnimationFrame(() => dialog?.querySelector('[data-cart-close]')?.focus());
    const onGlobalEscape = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeMobileCart();
    };
    const onTrapFocus = (event) => {
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (!dialog.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onGlobalEscape);
    document.addEventListener('keydown', onTrapFocus);
    return () => {
      document.removeEventListener('keydown', onGlobalEscape);
      document.removeEventListener('keydown', onTrapFocus);
      window.cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousBodyOverflow;
      document.body.style.overscrollBehavior = previousBodyOverscroll;
    };
  }, [mobileCartOpen, closeMobileCart]);

  useEffect(() => {
    if (!cartDrawerOpen) return undefined;
    window.requestAnimationFrame(() => desktopCartRef.current?.querySelector('[data-cart-close]')?.focus());
    const onGlobalEscape = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeDesktopCart();
    };
    document.addEventListener('keydown', onGlobalEscape);
    return () => document.removeEventListener('keydown', onGlobalEscape);
  }, [cartDrawerOpen, closeDesktopCart]);

  useEffect(() => {
    setPage(1);
  }, [pathKey]);

  useEffect(() => {
    // Collection switches represent a new catalogue scope — restart pagination.
    setPage(1);
  }, [activeCollection, refinements.schoolCategory, refinements.schoolBookType, refinements.schoolAvailability]);

  // Graceful fallback for legacy/unknown category slugs (taxonomy changed):
  // if the first path segment isn't a known department, resolve to the
  // catalogue root instead of showing an empty/broken page.
  useEffect(() => {
    if (path.length && !['instore-products', 'extended-range'].includes(path[0]) && !categories.some((c) => c.id === path[0])) {
      hashNavigate([]);
    }
  }, [path, hashNavigate, categories]);

  const handlePageChange = useCallback((nextPage) => {
    scrollToTop();
    setPage(nextPage);
  }, []);

  const handleResetFilters = useCallback((keepSchoolCollection = false) => {
    setSearchQuery('');
    setSort(DEFAULT_SORT);
    setInStockOnly(false);
    setPage(1);
    if (keepSchoolCollection === true) {
      setSearchResetKey(key => key + 1);
      hashNavigate([], { collection: 'back-to-school' }, { scroll: false });
    } else if (Object.keys(refinements).length > 0) {
      hashNavigate(path, {}, { scroll: false });
    }
    try {
      sessionStorage.removeItem(IN_STOCK_ONLY_KEY);
      sessionStorage.setItem(CATALOG_SORT_KEY, DEFAULT_SORT);
    } catch { /* ignore */ }
  }, [hashNavigate, path, refinements]);

  useEffect(() => {
    if (!path.length) return;
    const crumbs = buildBreadcrumb(path, categories);
    const label = crumbs.map((c) => c.label).join(' › ') || path.join(' › ');
    trackEvent({
      eventType: 'category_view',
      entityId: path.join('/'),
      entityLabel: label,
      customerId: customer?.id,
    });
  }, [path, pathKey, categories, customer?.id]);

  useEffect(() => {
    if (!customer?.id) {
      setLastOrder(null);
      setOrderHistoryAvailable(true);
      setOrderHistoryResolved(true);
      return undefined;
    }

    let cancelled = false;
    setLastOrder(null);
    setOrderHistoryAvailable(false);
    setOrderHistoryResolved(false);
    fetchLastOrder(customer.id)
      .then((order) => {
        if (cancelled) return;
        setLastOrder(order);
        setOrderHistoryAvailable(true);
      })
      .catch(() => {
        if (!cancelled) setOrderHistoryAvailable(false);
      })
      .finally(() => { if (!cancelled) setOrderHistoryResolved(true); });
    return () => { cancelled = true; };
  }, [customer?.id]);

  useEffect(() => {
    fetchDistinctCategories().then(setBrowseCategories).catch(() => {});
  }, []);

  const loadBanner = useCallback(() => {
    invalidateBannerCache();
    return fetchBanner({ force: true })
      .then((data) => { if (data) setBannerConfig(data); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchSpecials().then((data) => setSpecialsMap(buildSpecialsMap(data))).catch(() => {});
    loadBanner();
    fetchPopupSpecial().then((data) => {
      setPopupConfig(data);
      if (!basketLinkOpened.current && shouldShowPopup(data)) setShowPopup(true);
    }).catch(() => {});
  }, [loadBanner]);

  useEffect(() => {
    const refresh = () => { void loadBanner(); };
    window.addEventListener('focus', refresh);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadBanner]);

  useEffect(() => {
    return subscribeCatalogRefresh(() => setCatalogRefreshKey((k) => k + 1));
  }, []);

  useEffect(() => {
    const admitRefresh = createStockRefreshGate({initialAt:Date.now()});
    const refreshCatalogue = () => {
      if (!admitRefresh()) return;
      void refreshProductCache().catch(() => {
        // Keep catalogue metadata/photos; expired stock is scrubbed to unknown.
      });
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') refreshCatalogue();
    };
    const interval = window.setInterval(refreshWhenVisible, AUTOMATIC_STOCK_REFRESH_MS);

    window.addEventListener('focus', refreshCatalogue);
    window.addEventListener('online', refreshCatalogue);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshCatalogue);
      window.removeEventListener('online', refreshCatalogue);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, []);

  // Category counts describe the catalogue scope, not the current browse
  // position. Keeping them in the page-loading effect made every department,
  // category, page, search and sort change repeat the full taxonomy count pass.
  // Refresh only when an input that can actually change a count changes.
  useEffect(() => {
    let cancelled = false;
    void fetchCategoryCounts({ collection: activeCollection, inStockOnly, schoolCategory: refinements.schoolCategory, schoolBookType: refinements.schoolBookType, schoolAvailability: refinements.schoolAvailability })
      .then((nextCounts) => {
        if (!cancelled) setCounts(nextCounts);
      })
      .catch(() => {
        // Counts are supporting navigation data. A transient count failure must
        // not clear otherwise valid counts or block the product page.
      });
    return () => { cancelled = true; };
  }, [activeCollection, categories, inStockOnly, catalogRefreshKey, refinements.schoolCategory, refinements.schoolBookType, refinements.schoolAvailability]);

  useEffect(() => {
    let cancelled = false;
    let cancelDeferredImageWarm = null;

    const warmPageImages = (products) => {
      const imageUrls = products
        .map((product) => product.image || product.localImage)
        .filter(Boolean);
      if (!imageUrls.length) return;

      // Prioritize the first visible rows, then warm the rest off the critical path.
      const immediateLimit = page === 1 ? 12 : 20;
      preloadProductImages(imageUrls, { limit: immediateLimit });

      const deferredUrls = imageUrls.slice(immediateLimit);
      if (!deferredUrls.length || typeof window === 'undefined') return;

      const runDeferredWarm = () => {
        if (cancelled) return;
        preloadProductImages(deferredUrls, { limit: deferredUrls.length });
      };

      if (typeof window.requestIdleCallback === 'function') {
        const idleId = window.requestIdleCallback(runDeferredWarm, { timeout: 1200 });
        cancelDeferredImageWarm = () => {
          if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleId);
        };
        return;
      }

      const timerId = window.setTimeout(runDeferredWarm, 250);
      cancelDeferredImageWarm = () => window.clearTimeout(timerId);
    };

    const load = async () => {
      setLoading(true);
      setCatalogError(false);
      try {
        const specialIds = activeCollection === 'specials' ? new Set(Object.keys(specialsMap)) : null;
        const pageData = await withDeadline(() => fetchProductPage({
          page,
          pageSize: CATALOG_PAGE_SIZE,
          searchQuery,
          categoryPath: path,
          collection: activeCollection,
          schoolCategory: refinements.schoolCategory,
          schoolBookType: refinements.schoolBookType,
          schoolAvailability: refinements.schoolAvailability,
          sort,
          specialIds,
          inStockOnly,
        }), { timeoutMs: activeCollection === 'back-to-school' ? 50_000 : 20_000 });

        if (cancelled) return;
        setUsingFallback(false);

        if (pageData.total > 0 && pageData.products.length === 0 && page > 1) {
          const maxPage = Math.max(1, Math.ceil(pageData.total / CATALOG_PAGE_SIZE));
          if (maxPage !== page) {
            setPage(maxPage);
            return;
          }
        }

        // If a deep subcategory returns nothing (e.g. out-of-stock leaf),
        // fall back to showing the top-level department so the page isn't empty.
        if (pageData.total === 0 && path.length > 1 && !searchQuery && activeCollection === 'all') {
          const l1Data = await withDeadline(() => fetchProductPage({
            page: 1,
            pageSize: CATALOG_PAGE_SIZE,
            searchQuery: '',
            categoryPath: path.slice(0, 1),
            collection: 'all',
            sort,
            inStockOnly,
          }), { timeoutMs: 20_000 });
          if (!cancelled && l1Data.total > 0) {
            setCatalogProducts(l1Data.products);
            setCatalogTotal(l1Data.total);
            setCatalogResultQuery(searchQuery);
            warmPageImages(l1Data.products);
            return;
          }
        }

        setCatalogProducts(pageData.products);
        setCatalogTotal(pageData.total);
        setCatalogResultQuery(searchQuery);
        // Just Added cards load the first rows eagerly. Let native lazy loading
        // schedule the rest instead of requesting an entire page at once.
        if (activeCollection !== 'just-added') warmPageImages(pageData.products);
      } catch {
        // Never fall back to a public catalogue file: trade pricing and stock
        // are available only through the approved-customer API.
        if (cancelled) return;
        setCatalogError(true);
        setUsingFallback(false);
        setCatalogTotal(0);
        setCatalogProducts([]);
        setCatalogResultQuery(searchQuery);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
      if (cancelDeferredImageWarm) cancelDeferredImageWarm();
    };
  }, [activeCollection, page, path, searchQuery, sort, categories, inStockOnly, catalogRefreshKey, specialsMap, refinements.schoolCategory, refinements.schoolBookType, refinements.schoolAvailability]);

  useEffect(() => {
    if (!routeSearchQuery.trim()) {
      searchTrackRef.current = { rowId: null, searchedAt: null, term: '' };
      lastSearchLogKeyRef.current = '';
      searchLogRequestRef.current = null;
      return;
    }
    if (catalogueResultsPending || catalogError) return;

    const term = routeSearchQuery.trim();
    if (term.length < 3) return;

    const logKey = `${term}|${pathKey}|${activeCollection}`;
    if (lastSearchLogKeyRef.current === logKey) return;

    let cancelled = false;
    const searchedAt = new Date();
    const filtersApplied = [];
    if (activeCollection !== 'all') filtersApplied.push(collectionLabel(activeCollection));
    if (path.length) filtersApplied.push(...path);

    const timer = setTimeout(() => {
      // One user search keeps its pending request across catalogue refreshes.
      // The current effect may adopt its row ID without submitting it again.
      if (searchLogRequestRef.current?.key !== logKey) {
        searchLogRequestRef.current = { key: logKey, searchedAt, promise: logSearch({
          searchTerm: term,
          resultsFound: visibleCatalogResults.total,
          customerId: customer?.id ?? null,
          customerEmail: customer?.email ?? null,
          filtersApplied,
        }) };
      }
      const request = searchLogRequestRef.current;
      void request.promise.then((id) => {
        if (!id && searchLogRequestRef.current === request) searchLogRequestRef.current = null;
        if (!cancelled && id) {
          lastSearchLogKeyRef.current = logKey;
          searchTrackRef.current = { rowId: id, searchedAt: request.searchedAt, term };
        }
      });
    }, 900);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [routeSearchQuery, visibleCatalogResults.total, catalogueResultsPending, catalogError, activeCollection, path, pathKey, customer?.id, customer?.email]);

  const rawBreadcrumb = buildBreadcrumb(categories, path);
  const breadcrumb = rawBreadcrumb.length > 0 ? rawBreadcrumb
    : path.map((seg, i) => ({ label: seg, path: path.slice(0, i + 1) }));
  const recommendationProducts = useMemo(() => visibleCatalogResults.products.slice(0, 4), [visibleCatalogResults.products]);

  // Resolve the category node for the current path (used by CategoryLanding)
  const categoryNode = useMemo(() => {
    if (!path.length) return null;
    let node = categories.find((c) => c.id === path[0]) || null;
    for (let i = 1; i < path.length && node; i++) {
      node = (node.children || []).find((c) => c.id === path[i]) || null;
    }
    return node;
  }, [path, categories]);

  const [modalOpen, setModalOpen] = useState(false);
  const [orderStatus, setOrderStatus] = useState('idle');
  const [orderError, setOrderError] = useState('');
  const [orderChanges, setOrderChanges] = useState([]);
  const [submittedOrderNumber, setSubmittedOrderNumber] = useState('');
  const [orderRecoveryNote, setOrderRecoveryNote] = useState('');

  useEffect(() => {
    pendingCheckoutRef.current = null;
    pendingCheckoutStorageErrorRef.current = null;
    checkoutRefRef.current = null;
    lastCheckoutOptionsRef.current = null;
    lastCheckoutSubmissionRef.current = null;
    if (!customer?.id) return;
    try {
      const pending = readPendingCheckout(localStorage, customer.id);
      if (!pending) return;
      pendingCheckoutRef.current = pending;
      checkoutRefRef.current = pending.payload.clientRef;
      lastCheckoutOptionsRef.current = pending.options;
      lastCheckoutSubmissionRef.current = pending;
      if (!pending.result && !pending.reviewRequired) {
        // A request the server never confirmed must not lock the basket. The
        // next checkout reuses its reference, so the server returns the earlier
        // order if it was captured and refuses a duplicate otherwise.
        setCartAnnouncement('An earlier order request was not confirmed. Sending your basket again will not create a duplicate order.');
        return;
      }
      setOrderStatus('error');
      setOrderError(pending.result
        ? 'Your earlier order was received. Use Try again to finish recovery without sending another order. Your current basket will be kept if it changed.'
        : 'An earlier order request needs confirmation. Use Try again to recover that same request. Your current basket will be kept if it changed. Check My Orders or contact Proto if it cannot be recovered.');
      setOrderChanges(pending.reviewChanges || []);
      setModalOpen(true);
    } catch (error) {
      pendingCheckoutStorageErrorRef.current = error;
      setOrderStatus('error');
      setOrderError(error.message);
      setOrderChanges([]);
      setModalOpen(true);
    }
  }, [customer?.id]);

  useEffect(() => () => {
    if (drawerTimerRef.current) window.clearTimeout(drawerTimerRef.current);
    if (cartSyncTimerRef.current) window.clearTimeout(cartSyncTimerRef.current);
  }, []);

  const shoppingCartIntent = useRef(false);
  const markCartActivity = useCallback(() => {
    shoppingCartIntent.current = true;
    const now = Date.now();
    currentCartRef.current = { ...currentCartRef.current, activityAt: now };
    setCartLastActivityAt(now);
    setCartClock(now);
    try { localStorage.setItem(CART_LAST_ACTIVITY_KEY, String(now)); } catch { /* ignore */ }
  }, []);

  const clearCart = useCallback(({ allowUndo = true, intent = 'normal' } = {}) => {
    if (!cartHydratedRef.current) return;
    shoppingCartIntent.current = intent === 'normal';
    const clearedAt = Date.now();
    if (allowUndo && cartItems.length) {
      setClearedCartSnapshot({
        accountId: cartAccountRef.current,
        items: cartItems.map((item) => ({ ...item })),
        clearedAt,
      });
      trackJourneyEvent('basket_cleared', {
        journey: 'basket',
        step: 'clear',
        outcome: 'success',
        metadata: { line_count: cartItems.length },
      });
    } else {
      setClearedCartSnapshot(null);
    }
    cartClearIntentRef.current = intent;
    cartClearActivityAtRef.current = clearedAt;
    cartUndoTokenRef.current = clearedAt;
    setCartItems([]);
    setCartLastActivityAt(null);
    currentCartRef.current = { items: [], activityAt: clearedAt };
    try {
      localStorage.removeItem(CART_STORAGE_KEY);
      localStorage.removeItem(CART_LAST_ACTIVITY_KEY);
    } catch { /* ignore */ }
  }, [cartItems]);

  const undoClearCart = useCallback(() => {
    const snapshot = clearedCartSnapshot;
    const belongsToAccount = snapshot?.accountId === cartAccountRef.current;
    const stillSameClear = snapshot?.clearedAt === cartUndoTokenRef.current;
    if (!snapshot || !belongsToAccount || !stillSameClear || currentCartRef.current.items.length) {
      setClearedCartSnapshot(null);
      setCartAnnouncement('This basket changed on another device and could not be restored.');
      return false;
    }
    const restoredAt = Date.now();
    const restoredItems = snapshot.items.map((item) => ({ ...item }));
    cartClearActivityAtRef.current = null;
    cartUndoTokenRef.current = null;
    cartClearIntentRef.current = 'normal';
    cartRestoreFingerprintRef.current = cartFingerprint(restoredItems);
    setCartItems(restoredItems);
    setCartLastActivityAt(restoredAt);
    currentCartRef.current = { items: restoredItems, activityAt: restoredAt };
    try { localStorage.setItem(CART_LAST_ACTIVITY_KEY, String(restoredAt)); } catch { /* ignore */ }
    setClearedCartSnapshot(null);
    setCartAnnouncement(`Order restored. ${restoredItems.length} product line${restoredItems.length === 1 ? '' : 's'}.`);
    trackJourneyEvent('basket_restored', {
      journey: 'basket',
      step: 'undo_clear',
      outcome: 'success',
      metadata: { line_count: restoredItems.length },
    });
    return true;
  }, [clearedCartSnapshot]);

  useEffect(() => {
    if (!clearedCartSnapshot) return undefined;
    const timeout = window.setTimeout(() => setClearedCartSnapshot(null), 30_000);
    return () => window.clearTimeout(timeout);
  }, [clearedCartSnapshot]);

  const addToCart = useCallback((product, qty, buttonPos = null, preference = undefined) => {
    if (!newBasketProductKey(product)) {
      setCartAnnouncement('This product option needs checking before it can be added. Please choose another option or contact Proto.');
      return false;
    }
    if (!cartHydratedRef.current) {
      setCartAnnouncement('Your account basket is still loading. Please try again in a moment.');
      return false;
    }
    const maxQty = cartQtyCapForProduct(product);
    if (maxQty <= 0) return false;
    const minimumQty = Math.max(1, Math.min(9999, Math.floor(Number(product?.minQty) || 1)));
    if (maxQty < minimumQty) {
      setCartAnnouncement(`Only ${maxQty} available for ${product.name}; its minimum order is ${minimumQty}.`);
      return false;
    }
    const requestedQty = Math.max(minimumQty, normalizeCartQtyInput(qty));
    const requestedPreference = typeof preference === 'string' ? normalizeItemPreference(preference)
      : preference&&typeof preference==='object'&&typeof preference.label==='string'?normalizeItemPreference(preference.label):undefined;
    const requestedPreferenceId=preference&&typeof preference==='object'&&typeof preference.id==='string'?preference.id:undefined;
    if (requiresInstoreNote(product) && !requestedPreference) {
      setCartAnnouncement('Enter a note before adding this In-store item.');
      return false;
    }
    const incomingLine = { product, qty: requestedQty, ...itemPreferenceFields({ preference: requestedPreference,preferenceId:requestedPreferenceId }) };
    const result = addBasketLine(currentCartRef.current.items, incomingLine, {
      quantityCapForProduct: cartQtyCapForProduct, maxLines: MAX_CART_LINES,
    });
    if (result.addedQty <= 0) {
      setCartAnnouncement(result.reason === 'line_limit'
        ? 'Your basket has reached its product line limit. Remove a line before adding another.'
        : 'The available quantity is already in your basket. No additional items were added.');
      return false;
    }
    // Reserve synchronously so rapid adds share the same latest basket. React
    // updaters may run later/replay; success effects must use the actual result.
    currentCartRef.current = { ...currentCartRef.current, items: result.items };
    setCartItems(result.items);
    markCartActivity();
    cartRevealSequenceRef.current += 1;
    setCartRevealRequest({ lineKey: basketLineKey(incomingLine), token: cartRevealSequenceRef.current });

    // Engagement capture for the admin dashboard. Privacy-safe by design: the
    // quantity is a number and nothing identifies the product, matching the
    // rest of the journey log. Fire-and-forget — analytics must never delay
    // adding to a basket.
    trackJourneyEvent('cart_item_added', {
      journey: 'basket',
      metadata: { qty: result.addedQty },
    });

    if (searchTrackRef.current.rowId && searchQuery.trim()) {
      void logSearchCartAdd(searchTrackRef.current.rowId);
    }

    if (buttonPos) setFlyAnim(buttonPos);

    setDrawerPeek(true);
    if (drawerTimerRef.current) clearTimeout(drawerTimerRef.current);
    drawerTimerRef.current = setTimeout(() => {
      setDrawerPeek(false);
      drawerTimerRef.current = null;
    }, DRAWER_PEEK_MS);
    return result.addedQty;
  }, [markCartActivity, searchQuery]);

  const handleCartRevealHandled = useCallback((token) => {
    setCartRevealRequest((current) => (current?.token === token ? null : current));
  }, []);

  const handleCartScrollPositionChange = useCallback((scrollTop) => {
    setCartScrollTop(scrollTop);
  }, []);

  const updateQty = useCallback((lineKey, qty) => {
    if (!cartHydratedRef.current) return;
    const requestedQty = normalizeCartQtyInput(qty);
    const items = updateBasketLineQuantity(currentCartRef.current.items, lineKey, requestedQty, cartQtyCapForProduct);
    currentCartRef.current = { ...currentCartRef.current, items };
    setCartItems(items);
    markCartActivity();
  }, [markCartActivity]);

  const removeFromCart = useCallback((lineKey) => {
    if (!cartHydratedRef.current) return;
    const items = removeBasketLine(currentCartRef.current.items, lineKey);
    currentCartRef.current = { ...currentCartRef.current, items };
    setCartItems(items);
    markCartActivity();
  }, [markCartActivity]);

  const cartQtyMap = useMemo(() => {
    const map = {};
    const totals = new Map();
    for (const item of cartItems) {
      const key = basketProductKey(item.product);
      totals.set(key, (totals.get(key) || 0) + item.qty);
    }
    for (const item of cartItems) map[item.product.id] = totals.get(basketProductKey(item.product));
    return map;
  }, [cartItems]);

  const handleCartQtyChange = useCallback((product, newQty) => {
    const lineKey = basketLineKey({ product });
    if (newQty <= 0) removeFromCart(lineKey);
    else updateQty(lineKey, newQty);
  }, [removeFromCart, updateQty]);

  const handleShortcut = (id) => {
    if (id === 'start') navigate([], {});
    else if (['hot', 'clearance', 'specials', 'just-added', 'back-to-school', 'instock', 'soldout'].includes(id)) {
      navigate([], { collection: id });
    }
  };

  const cartTotal = cartItems.reduce((acc, i) => acc + i.product.price * i.qty, 0);
  const totalItemCount = cartItems.reduce((acc, i) => acc + i.qty, 0);

  // Only open the normal, authenticated drawer. The link carries no basket data.
  useEffect(() => {
    if (!customer?.id || !cartHydrated || !cartHydratedRef.current ||
        window.location.hash !== '#/?basket=1') return;
    basketLinkOpened.current = true;
    journeyAccountRef.current = `${customer.id}:${loginSessionKey}`;
    setJourneyReady(true);
    setShowPopup(false);
    handleCartOpen();
    hashNavigate([], {}, { replace: true, scroll: false });
  }, [customer?.id, cartHydrated, refinements.basket, loginSessionKey, handleCartOpen, hashNavigate]);

  useEffect(() => {
    if (!customer?.id || !cartHydrated || !orderHistoryResolved) return;
    const journeyKey = `${customer.id}:${loginSessionKey}`;
    if (journeyAccountRef.current === journeyKey) return;
    journeyAccountRef.current = journeyKey;

    if (hasShownJourneyThisLogin(customer.id, loginSessionKey)) {
      setCustomerJourney(null);
      setJourneyReady(true);
      return;
    }

    const firstPortalLogin = isExplicitFirstPortalLogin(customer);
    const restoredBasketIsUntouched = loginBasketSnapshot?.accountId === customer.id
      && loginBasketSnapshot.itemCount > 0
      && loginBasketSnapshot.fingerprint === cartFingerprint(cartItems);
    const showInstoreIntro = false;
    const nextJourney = selectCustomerDashboardState({
      firstName: customerFirstName(customer),
      firstLogin: firstPortalLogin,
      onlineOrderCount: lastOrder ? 1 : 0,
      orderHistoryAvailable,
      basketRestoredAtLogin: restoredBasketIsUntouched,
      basketItemCount: restoredBasketIsUntouched ? loginBasketSnapshot.itemCount : 0,
      basketTotalInclVat: restoredBasketIsUntouched ? loginBasketSnapshot.totalInclVat : null,
      showInstoreIntro,
    });
    setCustomerJourney(nextJourney);
    setJourneyReady(true);
    rememberJourneyThisLogin(customer.id, loginSessionKey);
    if (firstPortalLogin) {
      void markPortalWelcomeSeen().catch(() => {
        // Keep the server value null so the customer gets one more chance on
        // their next authenticated login instead of silently losing welcome.
      });
    }
  }, [
    cartHydrated,
    customer,
    cartItems,
    lastOrder,
    loginBasketSnapshot,
    loginSessionKey,
    orderHistoryAvailable,
    orderHistoryResolved,
  ]);

  const journeyDismissTimerRef = useRef(null);

  const dismissCustomerJourney = useCallback((event, { animate = false } = {}) => {
    const restoreCartFocus = customerJourney?.presentation === 'basket' && (
      event?.key === 'Escape'
      || event?.currentTarget?.classList?.contains('customer-journey-prompt__close')
    );

    const finishDismissal = () => {
      journeyDismissTimerRef.current = null;
      setCustomerJourney(null);
      if (!restoreCartFocus) return;
      window.requestAnimationFrame(() => {
        document.querySelector(
          window.innerWidth <= 900
            ? '[data-cart-trigger="mobile"]'
            : '[data-cart-trigger="desktop"]',
        )?.focus();
      });
    };

    if (!animate) {
      if (journeyDismissTimerRef.current) window.clearTimeout(journeyDismissTimerRef.current);
      finishDismissal();
      return;
    }

    setCustomerJourney((current) => {
      if (!current || current.dismissing) return current;
      return { ...current, dismissing: true };
    });
    if (journeyDismissTimerRef.current) window.clearTimeout(journeyDismissTimerRef.current);
    journeyDismissTimerRef.current = window.setTimeout(finishDismissal, CUSTOMER_JOURNEY_EXIT_MS);
  }, [customerJourney?.presentation]);

  useEffect(() => () => {
    if (journeyDismissTimerRef.current) window.clearTimeout(journeyDismissTimerRef.current);
  }, []);

  useEffect(() => {
    if (!customerJourney || !Number.isFinite(customerJourney.dismissAfterMs)) return undefined;
    const timer = window.setTimeout(dismissCustomerJourney, customerJourney.dismissAfterMs);
    return () => window.clearTimeout(timer);
  }, [customerJourney, dismissCustomerJourney]);

  useEffect(() => {
    if (!customerJourney) return undefined;
    let outsideClickTimer = null;
    const dismissAfterOutsideInteraction = (event) => {
      if (event.target?.closest?.('.customer-journey-prompt')) return;
      if (outsideClickTimer !== null) window.clearTimeout(outsideClickTimer);
      outsideClickTimer = window.setTimeout(dismissCustomerJourney, 0);
    };
    // Let the clicked control handle its action before removing an inline
    // prompt. Dismissing on pointerdown moved "See all" between mouse-down
    // and mouse-up, so the browser never delivered the button's click.
    // Capture also observes popup/cart panels that stop bubbling. Deferral
    // keeps their own click action ahead of the reminder's layout change.
    window.addEventListener('click', dismissAfterOutsideInteraction, { capture: true, passive: true });
    return () => {
      window.removeEventListener('click', dismissAfterOutsideInteraction, true);
      if (outsideClickTimer !== null) window.clearTimeout(outsideClickTimer);
    };
  }, [customerJourney, dismissCustomerJourney]);

  useEffect(() => {
    if (customerJourney?.presentation !== 'basket' || customerJourney.dismissing) return undefined;

    const targets = [window, document.querySelector('.content-area')].filter(Boolean);
    const initialPositions = new Map(targets.map((target) => [
      target,
      target === window
        ? (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0)
        : target.scrollTop,
    ]));
    const dismissAfterMeaningfulScroll = (event) => {
      const target = event.currentTarget;
      const currentPosition = target === window
        ? (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0)
        : target.scrollTop;
      if (Math.abs(currentPosition - (initialPositions.get(target) || 0)) < BASKET_REMINDER_SCROLL_DISMISS_PX) return;
      dismissCustomerJourney(null, { animate: true });
    };

    targets.forEach((target) => target.addEventListener('scroll', dismissAfterMeaningfulScroll, { passive: true }));
    return () => targets.forEach((target) => target.removeEventListener('scroll', dismissAfterMeaningfulScroll));
  }, [customerJourney?.dismissing, customerJourney?.presentation, dismissCustomerJourney]);

  useEffect(() => {
    if (customerJourney?.presentation !== 'basket' || customerJourney.dismissing) return;
    if (!loginBasketSnapshot?.fingerprint) return;
    if (cartFingerprint(cartItems) === loginBasketSnapshot.fingerprint) return;
    dismissCustomerJourney(null, { animate: true });
  }, [cartItems, customerJourney?.dismissing, customerJourney?.presentation, dismissCustomerJourney, loginBasketSnapshot]);

  const handleCustomerJourneyPrimary = useCallback((event) => {
    if (customerJourney?.presentation === 'basket') handleCartOpen(event);
    else if (customerJourney?.action === 'instore') hashNavigate(['instore-products']);
    else goHome();
    dismissCustomerJourney();
  }, [customerJourney, dismissCustomerJourney, goHome, handleCartOpen, hashNavigate]);

  const handleCustomerJourneyInstore = useCallback(() => {
    hashNavigate(['instore-products']);
    dismissCustomerJourney();
  }, [dismissCustomerJourney, hashNavigate]);

  const cartExpiryRemainingMs = cartItems.length && cartLastActivityAt
    ? Math.max(0, cartLastActivityAt + CART_INACTIVITY_WINDOW_MS - cartClock)
    : null;
  const cartExpiryProgress = cartExpiryRemainingMs === null
    ? 0
    : Math.min(100, Math.max(0, ((CART_INACTIVITY_WINDOW_MS - cartExpiryRemainingMs) / CART_INACTIVITY_WINDOW_MS) * 100));
  const cartExpiryTone = cartExpiryRemainingMs === null
    ? 'ok'
    : cartExpiryRemainingMs <= CART_EXPIRY_DANGER_MS
      ? 'danger'
      : cartExpiryRemainingMs <= CART_EXPIRY_WARN_MS
        ? 'warn'
        : 'ok';

  useEffect(() => {
    const prev = prevCartSnapshotRef.current;
    const next = { count: totalItemCount, total: cartTotal };

    if (!hasInitializedCartAnnouncementRef.current) {
      hasInitializedCartAnnouncementRef.current = true;
      prevCartSnapshotRef.current = next;
      return;
    }
    if (prev.count === next.count && prev.total === next.total) return;

    if (next.count === 0) {
      setCartAnnouncement('Cart cleared.');
    } else {
      setCartAnnouncement(`Cart updated. ${next.count} item${next.count === 1 ? '' : 's'}. Total R${next.total.toFixed(2)}.`);
    }
    prevCartSnapshotRef.current = next;
  }, [totalItemCount, cartTotal]);

  const sendOrderEmail = async (opts = {}, retryPending = false) => {
    if (checkoutSendingRef.current || !cartHydratedRef.current) return { ok: false };
    const accountId = customer?.id;
    if (!accountId) return { ok: false };
    let pending = pendingCheckoutRef.current;
    try {
      // Another tab may have started checkout since this tab hydrated.
      pending = readPendingCheckout(localStorage, accountId);
      pendingCheckoutRef.current = pending;
      if (pending) checkoutRefRef.current = pending.payload.clientRef;
    } catch (error) {
      pendingCheckoutStorageErrorRef.current = error;
    }
    if (pendingCheckoutStorageErrorRef.current) {
      setOrderStatus('error');
      setOrderError(pendingCheckoutStorageErrorRef.current.message);
      setModalOpen(true);
      return { ok: false };
    }
    // Only an order the server already received (cleanup unfinished) blocks a
    // fresh checkout. An unconfirmed request simply lends its reference below.
    if (pending && !retryPending && pending.result) {
      setOrderStatus('error');
      setOrderError('Your earlier order was received. Use Try again to finish recovery without sending another order. Your current basket will be kept if it changed.');
      setOrderChanges([]);
      setModalOpen(true);
      return { ok: false, pending: true };
    }
    if (!pending && !cartItems.length) return { ok: false };
    if (cartPreviewModeRef.current) {
      setCartAnnouncement('Preview basket only — order requests are disabled here.');
      return { ok: false, preview: true };
    }
    if (!retryPending && (cartConflictRef.current || cartSyncInFlightRef.current || pendingCartSyncRef.current
      || cartSyncStatus !== 'saved' || cartFingerprint(cartItems) !== lastSavedCartRef.current)) {
      setCartAnnouncement('Please confirm account basket sync before submitting this order. Your items are kept.');
      return { ok: false, syncRequired: true };
    }
    const checkoutOptions = retryPending && pending ? pending.options : opts;
    const courierChoice = checkoutOptions?.courierChoice || null;
    const customerNotes = String(checkoutOptions?.customerNotes || '').trim();
    const deliveryMethod = courierChoice === 'own'
      ? "Customer's own courier"
      : courierChoice === 'proto'
        ? 'Proto Trading delivers'
        : courierChoice === 'pickup'
          ? 'In store pick up'
          : null;

    if (!deliveryMethod) {
      trackJourneyEvent('checkout_validation_failed', {
        journey: 'checkout',
        step: 'delivery',
        outcome: 'error',
        metadata: { error_code: 'delivery_required' },
      });
      setOrderError('Please choose a delivery option before submitting.');
      setOrderStatus('error');
      setModalOpen(true);
      return { ok: false };
    }

    const isRetry = Boolean(pending);
    const submittedItems = retryPending && pending
      ? pending.items
      : cartItems.map((item) => ({ ...item, product: { ...item.product } }));
    const submittedTotal = retryPending && pending ? pending.total : cartTotal;
    lastCheckoutOptionsRef.current = checkoutOptions;
    lastCheckoutSubmissionRef.current = {
      items: submittedItems,
      total: submittedTotal,
      fingerprint: cartFingerprint(submittedItems),
    };
    trackJourneyEvent('checkout_started', {
      journey: 'checkout',
      step: 'submit',
      outcome: 'started',
      metadata: {
        line_count: submittedItems.length,
        retry: isRetry,
        delivery_method: courierChoice,
      },
    });
    setOrderStatus('sending');
    setOrderError('');
    setOrderChanges([]);
    setSubmittedOrderNumber('');
    setOrderRecoveryNote('');
    setModalOpen(true);
    checkoutSendingRef.current = true;

    try {
      // Idempotency key for this checkout: generated once per cart and reused
      // across retries, so a human "try again" after an error recovers the
      // customer's existing server-side order rather than inserting a duplicate.
      if (!checkoutRefRef.current) checkoutRefRef.current = makeClientRef();
      const clientRef = checkoutRefRef.current;

      const payload = retryPending && pending ? pending.payload : {
        clientRef,
        promoCode: checkoutOptions.promo?.code || null,
        deliveryMethod,
        customerNotes,
        items: submittedItems.map((item) => ({
          qty: item.qty,
          ...itemPreferenceFields(item),
          product: {
            id: item.product.id,
            sku: item.product.sku,
            code: item.product.code,
            name: item.product.name,
            // The server decides whether a line is Instore from the catalogue
            // tables; this flag is only a hint and is sent when known.
            ...(item.product.isExtendedRange === true ? { isExtendedRange: true } : {}),
            checkoutSnapshot: checkoutSnapshotForProduct(item.product),
          },
        })),
      };

      // Read-back verification is required before POST. Storage denial cannot
      // leave a committed request whose reference disappears on a reload.
      const intent = writePendingCheckout(localStorage, accountId, {
        version: 1, customerId: accountId, payload,
        items: submittedItems, total: submittedTotal,
        fingerprint: cartFingerprint(submittedItems), options: checkoutOptions,
        ...(retryPending && pending?.result ? { result: pending.result } : {}),
      });
      pendingCheckoutRef.current = intent;

      // The secure API resolves the signed-in customer and every product price
      // from server-side data, then saves the order before confirming success.
      const sendHeaders = await withDeadline(() => authHeaders(), { timeoutMs: 10_000 });
      if (cartAccountRef.current !== accountId) throw new Error('The signed-in account changed. Your earlier order request is kept for recovery on its original account.');
      const body = JSON.stringify(payload);
      const submitOrder = () => requestJson('/api/send-order', {
        method: 'POST',
        headers: sendHeaders,
        body,
      }, {
        timeoutMs: 65_000,
        message: 'We could not confirm whether your order was received. Your basket is saved. Use Retry to check this same order request.',
      });

      const logConversion = (result) => {
        if (searchTrackRef.current.rowId) {
          void logSearchOrder({
            searchRowId: searchTrackRef.current.rowId,
            orderNumber: result?.orderId || '',
            orderValue: submittedTotal,
          });
        }
      };

      const result = intent.result || await submitOrder();
      if (result?.success !== true || !result.orderId) {
        const error = new Error('We could not confirm whether your order was received. Use Try again to recover this same request, or check My Orders.');
        error.code = 'INVALID_RESPONSE';
        throw error;
      }
      // Record acceptance before basket cleanup. A crash during cleanup can
      // finish recovery from this result without making another API request.
      pendingCheckoutRef.current = writePendingCheckout(localStorage, accountId, { ...intent, result });
      if (cartAccountRef.current !== accountId) return { ok: true, result };
      setSubmittedOrderNumber(result.orderNumber || '');
      setOrderStatus(result.emailDeliveryFailed ? 'saved' : 'sent');
      trackShoppingEvent('order_submitted', { orderId: result.orderId || null });
      trackJourneyEvent('order_submit_succeeded', {
        journey: 'checkout',
        step: 'submit',
        outcome: result.emailDeliveryFailed ? 'saved_delivery_pending' : 'success',
        metadata: {
          line_count: submittedItems.length,
          retry: isRetry,
          delivery_method: courierChoice,
        },
      });
      if (submittedBasketStillCurrent(intent, cartFingerprint(currentCartRef.current.items))) {
        clearCart({ allowUndo: false, intent: 'submitted_clear' });
      } else {
        setOrderRecoveryNote('Your current basket was kept because it changed. Check this received order before submitting it again.');
        setCartAnnouncement('Your earlier order was received. Your newer basket items have been kept. View the order before sending another request.');
      }
      setMobileCartOpen(false);
      setCartDrawerOpen(false);
      logConversion(result);
      if (customer?.id) fetchLastOrder(customer.id).then(setLastOrder).catch(() => {});
      lastCheckoutOptionsRef.current = null;
      lastCheckoutSubmissionRef.current = null;
      clearPendingCheckout(localStorage, accountId, intent.payload.clientRef);
      pendingCheckoutRef.current = null;
      checkoutRefRef.current = null;
      return { ok: true, result };
    } catch (err) {
      setOrderStatus('error');
      setOrderError(err.message || 'Order could not be sent');
      if (err?.code === 'ORDER_REVIEW_REQUIRED') {
        const changes = Array.isArray(err.changes) ? err.changes : [];
        setOrderChanges(changes);
        // Refresh only the price/stock snapshots returned by the authoritative
        // checkout check. We never auto-reduce a quantity: the customer must
        // explicitly decide which line to amend before resubmitting.
        setCartItems((previous) => previous.map((item) => {
          const change = changes.find((candidate) => {
            const key = String(candidate?.sku || '').toUpperCase();
            return key && [item.product.id, item.product.sku, item.product.code]
              .some((value) => String(value || '').toUpperCase() === key);
          });
          if (!change) return item;
          return {
            ...item,
            product: {
              ...item.product,
              ...(Number.isFinite(change.currentPrice) ? { price: change.currentPrice } : {}),
              ...(Number.isFinite(change.currentStockQty)
                ? { stockOnHand: change.currentStockQty, stockQty: change.currentStockQty }
                : {}),
            },
          };
        }));
        // A previous uncertain handler may still capture after this review.
        // Explicitly amended checkout keeps the reference so the server can
        // conflict with that earlier capture rather than create a second order.
        if (pendingCheckoutRef.current) {
          try {
            pendingCheckoutRef.current = writePendingCheckout(localStorage, accountId, {
              ...pendingCheckoutRef.current, reviewRequired: true, reviewChanges: changes,
            });
          } catch (storageError) {
            pendingCheckoutStorageErrorRef.current = storageError;
            setOrderError(storageError.message);
          }
        }
      }
      if (err?.code === 'ORDER_REFERENCE_CONFLICT') {
        setOrderError(`${err.message} Check My Orders or contact Proto to resolve this request before placing another order.`);
      }
      // A definitive rejection (4xx) is returned before any order is captured,
      // so nothing is left to recover: release the reference so the customer
      // can fix the basket and send again. Uncertain outcomes (network, 5xx,
      // 401) and server-directed review/conflict states keep it.
      const definitiveRejection = Number.isInteger(err?.status) && err.status >= 400 && err.status < 500 && err.status !== 401
        && !['ORDER_REVIEW_REQUIRED', 'ORDER_REFERENCE_CONFLICT', 'PROMO_REDEMPTION_IN_PROGRESS', 'CHECKOUT_RECOVERY_STORAGE'].includes(err?.code);
      if (definitiveRejection && pendingCheckoutRef.current && !pendingCheckoutRef.current.result) {
        try {
          clearPendingCheckout(localStorage, accountId, pendingCheckoutRef.current.payload.clientRef);
          pendingCheckoutRef.current = null;
          checkoutRefRef.current = null;
          lastCheckoutSubmissionRef.current = null;
        } catch { /* keep the recovery record when storage cannot be cleared */ }
      }
      trackJourneyEvent('order_submit_failed', {
        journey: 'checkout',
        step: 'submit',
        outcome: 'error',
        metadata: {
          line_count: submittedItems.length,
          retry: isRetry,
          delivery_method: courierChoice,
          error_code: err?.code || 'request_failed',
        },
      });
      return { ok: false };
    } finally {
      checkoutSendingRef.current = false;
    }
  };

  const retryLastOrderSubmission = () => {
    if (!pendingCheckoutRef.current || orderStatus === 'sending') return;
    void sendOrderEmail(pendingCheckoutRef.current.options, true);
  };

  const viewSubmittedOrder = () => {
    setModalOpen(false);
    onViewProfile?.();
  };

  const handleReorder = async (items) => {
    if (!cartHydratedRef.current) {
      return { added: 0, missing: items, overflow: 0 };
    }
    // Look products up by SKU through the API, NOT in catalogProducts — that is
    // only the current 60-product page, narrowed further by the active
    // category/search/in-stock filter. Matching against it meant a large
    // reorder silently added whatever happened to be on screen and dropped the
    // rest: a 160-line order added a handful of items with no error shown.
    const bySku = await fetchProductsBySkus(items.map((item) => item.productId || item.code));

    const resolved = [];
    const missing = [];
    for (const item of items) {
      const product = bySku.get(String(item.productId || '').toUpperCase())
        || bySku.get(String(item.code || '').toUpperCase())
        || catalogProducts.find((p) => p.id === item.productId || p.code === item.code);
      if (requiresInstoreNote(product) && !itemPreferenceFields(item).preference) {
        missing.push({ ...item, reason: 'note_required' });
        continue;
      }
      if (product) resolved.push({ product, qty: item.qty, ...itemPreferenceFields(item) });
      else missing.push(item);
    }

    // Build the next cart OUTSIDE the state updater. Deriving the counts inside
    // it would be unreliable — React may run the updater later, or twice in
    // StrictMode, so `added`/`overflow` could be wrong or double-counted in the
    // message shown to the customer.
    let nextCart = mergeBasketLines(currentCartRef.current.items);
    let added = 0;
    let overflow = 0;
    for (const item of resolved) {
      const result = addBasketLine(nextCart, item, {
        quantityCapForProduct: cartQtyCapForProduct, maxLines: MAX_CART_LINES,
      });
      nextCart = result.items;
      if (result.addedQty > 0) added += 1;
      if (result.reason === 'line_limit') overflow += 1;
      else if (result.addedQty < Number(item.qty)) missing.push({
        ...item, productId: item.product.id, reason: 'stock_limit',
      });
    }

    if (added) {
      currentCartRef.current = { ...currentCartRef.current, items: nextCart };
      setCartItems(nextCart);
      markCartActivity();
    }

    // The modal stays open when something could not be added, so the customer
    // sees which lines are no longer available rather than assuming the whole
    // order went back in the cart.
    if (!missing.length && !overflow) setReorderModal(false);
    return { added, missing, overflow };
  };

  useEffect(() => {
    if (!requestedReorder) return;
    setLastOrder(requestedReorder);
    setReorderModal(true);
    onRequestedReorderHandled?.();
  }, [requestedReorder, onRequestedReorderHandled]);

  const [previewProduct, setPreviewProduct] = useState(null);
  const [previewOptionsFirst, setPreviewOptionsFirst] = useState(false);
  const [previewBraceletColour, setPreviewBraceletColour] = useState(null);
  const productDetailKey = String(refinements.product || '').trim();
  const previewProductKey = productDetailId(previewProduct);
  useEffect(() => {
    if (previewProduct && previewProductKey === productDetailKey) profile?.view(previewProduct);
  }, [profile, previewProduct, previewProductKey, productDetailKey]);

  const handleProductPreview = useCallback((product, { focusOptions = false } = {}) => {
    setPreviewOptionsFirst(Boolean(focusOptions));
    setPreviewBraceletColour(TURTLE_BRACELET_COLOURS.find(option => option.image === product?.localImage)?.label || null);
    setPreviewProduct(product);
    const id = productDetailId(product);
    if (id) hashNavigate(path, { ...refinements, product: id }, { scroll: false });
  }, [hashNavigate, path, refinements]);

  const closeProductPreview = useCallback(() => {
    setPreviewProduct(null);
    setPreviewOptionsFirst(false);
    setPreviewBraceletColour(null);
    if (!refinements.product) return;
    const next = { ...refinements };
    delete next.product;
    hashNavigate(path, next, { scroll: false, replace: true });
  }, [hashNavigate, path, refinements]);

  useEffect(() => {
    if (!productDetailKey) {
      if (previewProductKey) setPreviewProduct(null);
      setPreviewOptionsFirst(false);
      return undefined;
    }
    const visible = visibleCatalogResults.products.find((product) => productDetailId(product) === productDetailKey);
    // A direct product lookup can resolve before the grouped catalogue. Once
    // the complete group arrives, replace that temporary single-SKU detail so
    // a refreshed link still offers all styles.
    if (previewProductKey === productDetailKey) {
      if (visible?.groupId === 'christmas-pens-8622000156' && visible.isVariantGroup && !previewProduct?.isVariantGroup) setPreviewProduct(visible);
      return undefined;
    }
    if (visible) {
      setPreviewProduct(visible);
      return undefined;
    }

    let cancelled = false;
    const isChristmasPen = /^86220001(?:5[4-9]|6[0-3])$/.test(productDetailKey);
    void (async () => {
      if (isChristmasPen) {
        const rows = await fetchIdentifierProducts(productDetailKey);
        const grouped = spotlightChristmasPenCode(groupProductsByBarcode(rows), productDetailKey)
          .find((item) => item.groupId === 'christmas-pens-8622000156' && item.isVariantGroup);
        if (grouped) return grouped;
      }
      const products = await fetchProductsBySkus([productDetailKey]);
      return products.get(productDetailKey.toUpperCase()) || null;
    })().then((product) => {
      if (cancelled) return;
      setPreviewProduct(product);
      if (!product) {
        // A temporary lookup failure must not destroy a shareable pen link.
        if (isChristmasPen) {
          setCartAnnouncement('This product could not be loaded. Please refresh and try again.');
          return;
        }
        const next = { ...refinements };
        delete next.product;
        setCartAnnouncement('That product is no longer available in the catalogue.');
        hashNavigate(path, next, { scroll: false, replace: true });
      }
    });
    return () => { cancelled = true; };
  }, [visibleCatalogResults.products, hashNavigate, path, previewProduct, previewProductKey, productDetailKey, refinements]);

  const handleSearchProductClick = useCallback((product, index) => {
    trackShoppingProduct('search_result_clicked', product, { position: index + 1 + (page - 1) * CATALOG_PAGE_SIZE });
    const track = searchTrackRef.current;
    if (!track.rowId || !searchQuery.trim()) return;
    void logSearchClick({
      searchRowId: track.rowId,
      clickedSku: product.code || product.id,
      position: index + 1 + (page - 1) * CATALOG_PAGE_SIZE,
      searchedAt: track.searchedAt,
    });
  }, [searchQuery, page]);

  const totalPages = Math.max(1, Math.ceil(visibleCatalogResults.total / CATALOG_PAGE_SIZE));
  const desktopDrawerVisible = cartDrawerOpen || drawerPeek;
  const viewingInstoreProducts = ['instore-products', 'extended-range'].includes(path[0]);
  const instoreRouteQuery = instoreSearchQueryFromRefinements(refinements);
  const instoreRoutePage = instorePageFromRefinements(refinements);
  const shoppingBrowseKey = useRef('');
  const shoppingSearchKey = useRef('');
  const previousShoppingBasket = useRef(null);
  const shoppingCheckoutBasket = useRef(null);
  const trackCheckoutReview = useCallback(() => {
    if (!customer?.id || !cartHydrated || !cartItems.length) return;
    const key = cartFingerprint(cartItems);
    if (shoppingCheckoutBasket.current === key) return;
    shoppingCheckoutBasket.current = key;
    trackShoppingEvent('checkout_started', { metadata: { reason: 'review_opened' } });
  }, [customer?.id, cartHydrated, cartItems]);
  const shoppingAccount = useRef(null);
  useEffect(() => {
    if (shoppingAccount.current === customer?.id) return;
    shoppingAccount.current = customer?.id;
    shoppingBrowseKey.current = ''; shoppingSearchKey.current = ''; previousShoppingBasket.current = null; shoppingCheckoutBasket.current = null;
    clearShoppingSearch('main'); clearShoppingSearch('instore');
  }, [customer?.id]);
  useEffect(() => {
    if (!customer?.id || viewingInstoreProducts) return;
    const key = JSON.stringify([pathKey, activeCollection]);
    if (shoppingBrowseKey.current === key) return;
    shoppingBrowseKey.current = key;
    trackCatalogueVisit(customer.id, 'main', { collection: activeCollection });
    if (path.length) trackShoppingEvent('department_viewed', {
      source: 'main', metadata: { department: path.join('/'), collection: activeCollection },
    });
  }, [customer?.id, pathKey, activeCollection, viewingInstoreProducts, path]);
  useEffect(() => {
    // A new submitted query cannot inherit attribution from the previous one.
    // The Instore page owns its independent query lifecycle.
    clearShoppingSearch('main');
    if (!viewingInstoreProducts) clearShoppingSearch('instore');
    shoppingSearchKey.current = '';
  }, [routeSearchQuery, pathKey, activeCollection, viewingInstoreProducts]);
  useEffect(() => {
    if (!customer?.id || viewingInstoreProducts) return;
    const term = routeSearchQuery.trim();
    if (!term) { shoppingSearchKey.current = ''; clearShoppingSearch('main'); clearShoppingSearch('instore'); return; }
    // Count completed successful results, never loading or failed requests as zero results.
    if (catalogueResultsPending || catalogError || visibleInstoreSearch.loading || visibleInstoreSearch.error) return;
    const key = JSON.stringify([term, pathKey, activeCollection]);
    if (shoppingSearchKey.current === key) return;
    const timer = window.setTimeout(() => {
      shoppingSearchKey.current = key;
      trackShoppingSearch({ source: 'main', searchTerm: term.slice(0, 200), resultsCount: visibleCatalogResults.total + visibleInstoreSearch.total,
        mainResultsCount: visibleCatalogResults.total, instoreResultsCount: visibleInstoreSearch.total,
        metadata: { department: path.join('/'), collection: activeCollection } });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [customer?.id, routeSearchQuery, pathKey, path, activeCollection, viewingInstoreProducts, catalogueResultsPending, catalogError, visibleInstoreSearch.loading, visibleInstoreSearch.error, visibleCatalogResults.total, visibleInstoreSearch.total]);
  useEffect(() => {
    if (!customer?.id || !cartHydrated) { previousShoppingBasket.current = null; return; }
    if (!cartItems.length || shoppingCheckoutBasket.current !== cartFingerprint(cartItems)) shoppingCheckoutBasket.current = null;
    const previous = previousShoppingBasket.current;
    const localChange = shoppingCartIntent.current;
    shoppingCartIntent.current = false;
    previousShoppingBasket.current = cartItems;
    if (!localChange || !previous) return;
    for (const change of basketQuantityChanges(previous, cartItems)) {
      trackShoppingProduct(change.eventType, change.product, { quantity: change.quantity });
    }
  }, [customer?.id, cartHydrated, cartItems, cartLastActivityAt]);
  const viewAllInstoreMatches = useCallback(() => {
    const route = instoreSearchRoute(searchQuery);
    hashNavigate(route.path, route.refinements, { scroll: true });
  }, [hashNavigate, searchQuery]);
  const clearCatalogueSearch = useCallback(() => {
    setSearchQuery('');
    const route = catalogueSearchRoute('');
    hashNavigate(route.path, refinements.collection ? { collection: refinements.collection } : route.refinements, { scroll: false });
  }, [hashNavigate, refinements.collection]);
  const customerJourneyPrompt = customerJourney ? (
    <CustomerJourneyPrompt
      state={customerJourney}
      onPrimary={handleCustomerJourneyPrimary}
      onSecondary={dismissCustomerJourney}
      onInstore={handleCustomerJourneyInstore}
      onDismiss={dismissCustomerJourney}
    />
  ) : null;
  const openPersonalisedProduct = useCallback(async (suggestion) => {
    const code = String(suggestion?.code || '').trim().toUpperCase();
    if (!code) return;
    const exact = (product) => product && [product.code, product.sku, product.id]
      .some(value => String(value || '').trim().toUpperCase() === code)
      && shoppingSource(product) === suggestion.source;
    const instore = instoreCatalogue();
    let product = [...catalogProducts, ...instoreSearch.products, ...(Array.isArray(instore) ? instore : [])].find(exact);
    if (!product) {
      try { product = (await fetchProductsBySkus([code])).get(code); } catch { return; }
    }
    if (exact(product)) handleProductPreview(product);
    else setCartAnnouncement('That product is no longer available in the catalogue.');
  }, [catalogProducts, instoreSearch.products, handleProductPreview]);
  const personalisedArrival = usePersonalisedArrivals({
    accountId: customer?.id,
    enabled: import.meta.env.DEV || import.meta.env.VITE_PERSONALISED_ARRIVALS_ENABLED === 'true',
    ready: cartHydrated && orderHistoryResolved && journeyReady,
    browsing: path.length === 0 || viewingInstoreProducts,
    blocked: Boolean(customerJourney || showPopup || mobileMenuOpen || desktopDrawerVisible || mobileCartOpen || modalOpen || reorderModal || previewProduct) || ['sending', 'sent', 'saved'].includes(orderStatus),
    onOpenProduct: openPersonalisedProduct,
  });

  return (
    <div className={`app-root${isFestiveSeason() ? ' festive' : ''}`} style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{cartAnnouncement}</p>
      <Header
        categories={categories}
        cartItemCount={totalItemCount}
        cartTotal={cartTotal}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        searchResetKey={searchResetKey}
        navigateForSearch={navigateForSearch}
        onMenuClick={() => setMobileMenuOpen(true)}
        onHome={goHome}
        customer={customer}
        onViewProfile={onViewProfile}
        onViewAdmin={onViewAdmin}
        onReorder={() => setReorderModal(true)}
        hasLastOrder={!!lastOrder}
        previousOrderItems={lastOrder?.items || []}
        onLogout={onLogout}
        onSpecials={Object.keys(specialsMap).length ? () => handleShortcut('specials') : undefined}
        onBackToSchool={() => handleShortcut('back-to-school')}
        onJustAdded={() => handleShortcut('just-added')}
        onInstoreProducts={() => navigate(['instore-products'])}
        onSearchAddToCart={(product, qty) => addToCart(product, qty)}
        onCartClick={handleCartOpen}
      />

      {personalisedArrival.state && <PersonalisedArrivalTip tip={personalisedArrival} />}
      {customerJourney?.presentation !== 'basket' ? customerJourneyPrompt : null}

      <div className="main-layout" style={{ flex: 1, minHeight: 0 }}>
        <aside className="sidebar-rail">
          <Sidebar
            categories={categories}
            path={path}
            navigate={navigate}
            onAllProducts={goAllProducts}
            onInstoreProducts={() => navigate(['instore-products'])}
            setRefinement={setRefinement}
            counts={counts}
            customer={customer}
          />
        </aside>

        <PairingContext.Provider value={profile}>
        <main className="content-area">
          {viewingInstoreProducts && !instoreAvailable ? <section style={{ padding: 32 }} aria-labelledby="instore-paused-title"><h1 id="instore-paused-title">Instore Products is temporarily unavailable</h1><p>We’re checking this collection before reopening it. You can still shop our main catalogue.</p><button type="button" onClick={goAllProducts}>Shop main catalogue</button></section> : viewingInstoreProducts ? <ExtendedRangePage
            analyticsCustomerId={customer?.id}
            initialQuery={instoreRouteQuery}
            initialPage={instoreRoutePage}
            searchInputRef={instoreSearchInputRef}
            addToCart={addToCart}
            cartQtyMap={cartQtyMap}
            specialsMap={specialsMap}
            browseCategory={String(refinements.browse || '')}
            onSearchQueryChange={(nextQuery) => {
              hashNavigate(path, instoreSearchRefinements(refinements, nextQuery), { scroll: false });
            }}
            onPageChange={(nextPage) => {
              hashNavigate(path, instorePageRefinements(refinements, nextPage), { scroll: false });
            }}
          /> : <MainContent
            products={visibleCatalogResults.products}
            resultsTotal={visibleCatalogResults.total}
            addToCart={addToCart}
            cartQtyMap={cartQtyMap}
            onCartQtyChange={handleCartQtyChange}
            specialsMap={specialsMap}
            path={path}
            navigate={navigate}
            breadcrumb={breadcrumb}
            searchQuery={routeSearchQuery}
            onClearSearch={clearCatalogueSearch}
            sort={sort}
            setSort={handleSortChange}
            onShortcut={handleShortcut}
            activeCollection={activeCollection}
            collectionLabel={collectionLabel(activeCollection)}
            recommendationProducts={recommendationProducts}
            loading={catalogueResultsPending}
            catalogueError={catalogError}
            onRetryCatalogue={() => {
              if (activeCollection === 'just-added') {
                setLoading(true);
                setCatalogError(false);
                void refreshProductCache({ maxAgeMs: 0 })
                  .then(() => setCatalogRefreshKey((key) => key + 1))
                  .catch(() => {
                    if (parseHash(window.location.hash).refinements.collection !== 'just-added') return;
                    setCatalogError(true);
                    setLoading(false);
                  });
                return;
              }
              if (activeCollection !== 'back-to-school') {
                setCatalogRefreshKey((key) => key + 1);
                return;
              }
              setLoading(true);
              setCatalogError(false);
              void refreshSchoolCollection()
                .then(() => setCatalogRefreshKey((key) => key + 1))
                .catch(() => {
                  if (parseHash(window.location.hash).refinements.collection !== 'back-to-school') return;
                  setCatalogError(true);
                  setLoading(false);
                });
            }}
            page={page}
            totalPages={totalPages}
            onPageChange={handlePageChange}
            bannerConfig={bannerConfig}
            usingFallback={usingFallback}
            browseCategories={browseCategories}
            categoryCounts={counts}
            categoryNode={categoryNode}
            categories={categories}
            onProductPreview={handleProductPreview}
            inStockOnly={inStockOnly}
            searchActive={Boolean(routeSearchQuery.trim())}
            onSearchProductClick={handleSearchProductClick}
            onSchoolFilter={(key, value) => {
              const current = parseHash(window.location.hash);
              const next = { ...current.refinements, [key]: value };
              const switchingType = key === 'schoolCategory' || key === 'schoolBookType';
              if (switchingType) {
                setSearchQuery('');
                setSearchResetKey(revision => revision + 1);
                delete next.q;
                if (key === 'schoolCategory') next.schoolBookType = 'all';
              }
              const nextPath = switchingType ? catalogueSearchRoute('').path : current.path;
              hashNavigate(nextPath, next, { scroll: false });
            }}
            onSchoolReset={() => handleResetFilters(true)}
            onResetFilters={handleResetFilters}
            refinements={catalogueRefinements}
            journeyPrompt={customerJourney?.presentation === 'basket' ? customerJourneyPrompt : null}
            instoreSearch={visibleInstoreSearch}
            onViewAllInstore={viewAllInstoreMatches}
          />}
        </main>
        </PairingContext.Provider>

        <aside
          ref={desktopCartRef}
          className={`cart-drawer${cartDrawerOpen ? ' open' : drawerPeek ? ' peek' : ''}`}
          aria-hidden={!desktopDrawerVisible}
          onMouseEnter={pauseDrawerPeek}
          onMouseLeave={resumeDrawerPeek}
        >
          {desktopDrawerVisible && <Drawer
            showCourierReminder={cartDrawerOpen}
            cartItems={cartDisplayItems}
            cartTotal={cartTotal}
            updateQty={updateQty}
            quantityCapForProduct={cartQtyCapForProduct}
            removeFromCart={removeFromCart}
            clearCart={clearCart}
            onUndoClear={undoClearCart}
            canUndoClear={Boolean(clearedCartSnapshot)}
            onCheckoutReview={trackCheckoutReview}
            sendOrderEmail={sendOrderEmail}
            customer={customer}
            autoCloseProgress={cartExpiryProgress}
            showAutoCloseBar={cartExpiryRemainingMs !== null}
            cartExpiryRemainingMs={cartExpiryRemainingMs}
            cartExpiryTone={cartExpiryTone}
            cartSyncStatus={cartSyncStatus}
            cartSyncIssue={cartSyncIssue}
            cartPreviewMode={cartPreviewMode}
            priceChanges={cartPriceChanges}
            onDismissPriceChanges={() => setCartPriceChanges([])}
            onRetryCartSync={retryCartSync}
            onResolveCartConflict={resolveCartConflict}
            cartConflict={cartHasConflict}
            cartReady={cartHydrated}
            onClose={() => closeDesktopCart({ restoreFocus: cartDrawerOpen })}
            onContinueShopping={() => closeDesktopCart({ restoreFocus: true })}
            revealItemRequest={cartRevealRequest}
            initialScrollTop={cartScrollTop}
            onRevealItemHandled={handleCartRevealHandled}
            onScrollPositionChange={handleCartScrollPositionChange}
            onEditDeliveryAddress={onViewProfile}
            orderStatus={orderStatus}
          />}
        </aside>
      </div>

      <Suspense fallback={null}>
        <OrderConfirmModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          orderStatus={orderStatus}
          orderError={orderError}
          orderChanges={orderChanges}
          orderNumber={submittedOrderNumber}
          orderRecoveryNote={orderRecoveryNote}
          onRetry={retryLastOrderSubmission}
          onReview={() => {
            setModalOpen(false);
            setOrderChanges([]);
            setCartAnnouncement('Your basket was refreshed with the latest price and stock. Review any highlighted changes before submitting again.');
            if (window.matchMedia?.('(max-width: 768px)').matches) setMobileCartOpen(true);
            else setCartDrawerOpen(true);
          }}
          onViewOrder={viewSubmittedOrder}
        />
      </Suspense>

      {reorderModal && <Suspense fallback={null}><ReorderModal lastOrder={lastOrder} onReorder={handleReorder} onClose={() => setReorderModal(false)} /></Suspense>}

      {flyAnim && <CartFlyAnimation from={flyAnim} onDone={() => setFlyAnim(null)} />}

      {/* Global product preview — triggered from strip cards in category landings */}
      {previewProduct && (
        <div style={{ position: 'fixed', left: '-9999px', top: '-9999px' }}>
          <ProductCard
            product={previewProduct}
            addToCart={addToCart}
            cartQty={cartQtyMap[previewProduct.id] || 0}
            onCartQtyChange={handleCartQtyChange}
            special={specialsMap[previewProduct.id] || null}
            initialZoomOpen={true}
            initialFocusOptions={previewOptionsFirst}
            initialBraceletColour={previewBraceletColour}
            onZoomClose={closeProductPreview}
          />
        </div>
      )}

      <MobileNav
        isOpen={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        categories={categories}
        path={path}
        navigate={(p) => { navigate(p); setMobileMenuOpen(false); }}
        counts={counts}
        breadcrumb={breadcrumb}
        customer={customer}
        onViewProfile={onViewProfile}
        onViewAdmin={onViewAdmin}
        onLogout={onLogout}
        onHome={() => { goHome(); setMobileMenuOpen(false); }}
        onSpecials={() => { handleShortcut('specials'); setMobileMenuOpen(false); }}
        onBackToSchool={() => { handleShortcut('back-to-school'); setMobileMenuOpen(false); }}
        onJustAdded={() => { handleShortcut('just-added'); setMobileMenuOpen(false); }}
        onReorder={lastOrder ? () => { setReorderModal(true); setMobileMenuOpen(false); } : null}
        onInstoreProducts={() => { navigate(['instore-products']); setMobileMenuOpen(false); }}
      />

      {/* Mobile cart — opened from bottom tab bar */}
      {mobileCartOpen && (
        <div className="mobile-cart-backdrop" onClick={() => closeMobileCart()}>
          <div
            ref={mobileCartDialogRef}
            className="mobile-cart-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-cart-sheet-title"
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mobile-cart-sheet-handle" />
            <div className="mobile-cart-sheet-header">
              <span className="mobile-cart-sheet-title" id="mobile-cart-sheet-title">Your Order</span>
              <button
                type="button"
                className="mobile-cart-sheet-close"
                onClick={() => closeMobileCart()}
                aria-label="Close cart"
                data-cart-close
              >
                <X size={16} />
              </button>
            </div>
            <div className="mobile-cart-sheet-body">
              <Drawer
                cartItems={cartDisplayItems}
                cartTotal={cartTotal}
                updateQty={updateQty}
                quantityCapForProduct={cartQtyCapForProduct}
                removeFromCart={removeFromCart}
                clearCart={clearCart}
                onUndoClear={undoClearCart}
                canUndoClear={Boolean(clearedCartSnapshot)}
                onCheckoutReview={trackCheckoutReview}
                sendOrderEmail={sendOrderEmail}
                customer={customer}
                autoCloseProgress={cartExpiryProgress}
                showAutoCloseBar={cartExpiryRemainingMs !== null}
                cartExpiryRemainingMs={cartExpiryRemainingMs}
                cartExpiryTone={cartExpiryTone}
                cartSyncStatus={cartSyncStatus}
                cartSyncIssue={cartSyncIssue}
                cartPreviewMode={cartPreviewMode}
                priceChanges={cartPriceChanges}
                onDismissPriceChanges={() => setCartPriceChanges([])}
                onRetryCartSync={retryCartSync}
                onResolveCartConflict={resolveCartConflict}
                cartConflict={cartHasConflict}
                cartReady={cartHydrated}
                onContinueShopping={() => setMobileCartOpen(false)}
                revealItemRequest={cartRevealRequest}
                initialScrollTop={cartScrollTop}
                onRevealItemHandled={handleCartRevealHandled}
                onScrollPositionChange={handleCartScrollPositionChange}
                onEditDeliveryAddress={onViewProfile}
                orderStatus={orderStatus}
              />
            </div>
          </div>
        </div>
      )}

      {showPopup && popupConfig?.imageUrl && (
        <PopupSpecialModal
          imageUrl={popupConfig.imageUrl}
          onDismiss={() => {
            dismissPopup(popupConfig);
            setShowPopup(false);
          }}
        />
      )}
    </div>
  );
}
