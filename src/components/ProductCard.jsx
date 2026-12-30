import { readShowroomStock } from '../lib/readShowroomStock';
import { PairingContext } from '../lib/pairingContext';
import InstoreNote from './InstoreNote';
import { instoreNoteState, requiresInstoreNote } from '../lib/instoreNote';
import { isSarongiInstoreRequest, sarongiRequestAvailability, instoreQuantityLimit } from '../../lib/sarongi-instore-requests.mjs';
import {customerProductDescription} from '../../lib/instore-website-content.mjs';
import {excelStockConfirmed} from '../../lib/supplier-stock-confirmation.mjs';
import ShowroomStockReadout from './ShowroomStockReadout.jsx';
import {colourControlFor,selectedColourDetails} from '../../lib/catalogue-colour-controls.mjs';
import { trackShoppingPreview, closeShoppingPreview, releaseUnmountedPreview } from '../lib/shoppingAnalytics';
import { memo, useContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ImageOff, Link, Loader2, Minus, PackageSearch, Plus, ShoppingCart, X, ZoomIn } from 'lucide-react';
import { buildImageCandidates, optimizedImageUrl } from '../lib/imageUrl';
import { trackEvent } from '../lib/trackEvent';
import { stockAdvisoryForQty } from '../lib/stockAdvisory';
import { displayProductText } from '../lib/productText';
import { schoolPriceUnitSuffix, schoolSellingUnitLabel } from '../lib/schoolSellingUnit';
import { authenticatedGetJson } from '../lib/authHeaders';
import { scheduleInstoreStockCheck } from '../lib/instoreStockQueue';
import { buildProductDetailUrl } from '../lib/productDetailUrl';
import { hasVerifiedInstoreUnit, productSellingUnit, withPositillObservation } from '../../lib/positill-selling-unit.mjs';
import { customerAvailabilityLabel, formatIncomingEta, resolveProductAvailability } from '../../lib/product-availability.mjs';
import { showroomAvailabilityGuidance, showroomAvailabilityLabel } from '../../lib/showroom-availability-copy.mjs';
import { isLandedStockAvailable } from '../../lib/order-stock-guard.mjs';
import { TURTLE_BRACELET_COLOURS, isTurtleBracelet, withTurtleBraceletPhoto } from '../../lib/kbra2013-colours.mjs';
import { reviewedColourOptions, withReviewedColourPhoto, sarongiStockAvailable, supplierStockAvailable, supplierNamedOptionAvailable } from '../../lib/reviewed-colour-options.mjs';
import { withReviewedPlateGallery } from '../../lib/reviewed-plate-gallery.mjs';
import {ballsCustomerOptions} from '../../lib/834-customer-gallery.mjs';
import {cat07CustomerOptions} from '../../lib/cat07-customer-gallery.mjs';
import {showroomStockTarget,showroomStockTargets,applyShowroomStock,showroomStockPending,clearCancelledShowroomChecks,SHOWROOM_STOCK_MAX_AGE} from '../lib/showroomStockObservation.js';
import {createStockRefreshGate} from '../lib/stockRefreshPolicy.js';
import './ProductCard.css';

function productBarcode(product) {
  const explicitBarcode = String(
    product?.barcode
    || product?.ean
    || product?.upc
    || product?.gtin
    || '',
  ).trim();
  if (explicitBarcode) return explicitBarcode;

  const code = String(product?.code || '').trim();
  const sku = String(product?.sku || product?.websiteSku || '').trim();
  if (code && (!sku || code !== sku)) return code;
  return '';
}

function productSku(product) {
  return String(
    product?.sku
    || product?.websiteSku
    || product?.code
    || product?.id
    || '',
  ).trim();
}

function productSkuLabel(product, compact = false) {
  const sku = productSku(product) || '—';
  return compact ? `SKU ${sku}` : `SKU: ${sku}`;
}

function productBarcodeLabel(product, compact = false) {
  const barcode = productBarcode(product) || '—';
  return compact ? `Barcode ${barcode}` : `Barcode: ${barcode}`;
}

function initialVariantForProduct(product) {
  if (!product?.isVariantGroup || !Array.isArray(product.variants)) return null;
  // Distinct Christmas pen styles have distinct stock and SKUs. The grouped
  // card's representative is not a customer selection, even on a SKU search.
  if (product.groupId === 'christmas-pens-8622000156') return null;
  const keys = [product.primaryVariantId, product.sku, product.websiteSku, product.code, product.barcode]
    .map((value) => String(value || '').trim().toUpperCase())
    .filter(Boolean);
  return product.variants.find((variant) => {
    const variantKeys = [variant.id, variant.sku, variant.websiteSku, variant.code, variant.barcode]
      .map((value) => String(value || '').trim().toUpperCase());
    return keys.some((key) => variantKeys.includes(key));
  }) || null;
}

// Short name for a variant in the image-panel nav label: its colour when the
// catalogue has one, otherwise the words of its name that set it apart from
// the rest of the group. A word counts as shared when more than half the
// variants carry it (METAL and METALLIC count as the same word), so
// "CRAFT PAINT METALLIC 50ML RED" in a craft-paint group becomes "RED".
function nameWords(name) {
  return String(name || '').split(/[\s|,/·–-]+/).map((word) => word.trim()).filter(Boolean);
}

function sameWord(a, b) {
  if (a === b) return true;
  return a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a));
}

function variantShortLabel(variant, variants) {
  const colour = String(variant?.colour || '').trim();
  if (colour) return displayProductText(colour);
  const fullName = displayProductText(variant?.name || '');
  const words = nameWords(variant?.name);
  const others = (variants || []).map((v) => nameWords(v.name).map((w) => w.toUpperCase()));
  if (others.length < 2 || !words.length) return fullName;
  const distinct = words.filter((word) => {
    const upper = word.toUpperCase();
    const carriers = others.filter((list) => list.some((w) => sameWord(w, upper))).length;
    return carriers * 2 <= others.length;
  });
  return distinct.length ? displayProductText(distinct.join(' ')) : fullName;
}

function productReferenceLabel(product) {
  const sku = productSku(product);
  const barcode = productBarcode(product);
  if (!barcode || barcode === sku) return `SKU: ${sku || '—'}`;
  return `SKU: ${sku || '—'} | BARCODE: ${barcode}`;
}

function catalogStockQty(product) {
  if (!product) return null;
  const raw = product.stockOnHand ?? product.stockQty;
  if (raw === undefined || raw === null) return null;
  return Number(raw) || 0;
}

function availabilityForProduct(product) {
  if(product?.colourUnavailable)return {state:'out_of_stock',label:`${product.selectedColourLabel||'This colour'} unavailable`,guidance:'Choose another colour',canOrder:false};
  const availability = product?.availability?.state
    ? product.availability
    : resolveProductAvailability({
    stockQty: catalogStockQty(product),
    toOrder: !!(product?.toOrder || product?.orderableWhenOutOfStock),
    incoming: product,
  });
    // Confirmed arrived stock is requestable without inventing an on-hand
    // quantity. Transit and partial receipts retain the physical-stock cap.
  const isToOrder = !!(product?.toOrder || product?.to_order || product?.orderableWhenOutOfStock || product?.orderable_when_out_of_stock);
  const stockQty = catalogStockQty(product);
  if (excelStockConfirmed(product)) return {...availability,label:'Stock available',canOrder:product.isExtendedRange?hasVerifiedInstoreUnit(product):product.stockUnitConfigured!==false};
    if (!isToOrder && !isSarongiInstoreRequest(product) && !isLandedStockAvailable({ ...product, availability }) && (stockQty === null || stockQty <= 0)) {
    return { ...availability, canOrder: false };
  }
  return product.isExtendedRange && !hasVerifiedInstoreUnit(product) ? {...availability,canOrder:false}
    : isSarongiInstoreRequest(product) ? sarongiRequestAvailability(product.sku || product.id, availability, stockQty) : availability;
}

function groupedAvailability(product) {
  if (product?.isVariantGroup && Array.isArray(product.variants) && product.variants.length > 1) {
    const options = product.variants.map(availabilityForProduct);
    const canOrder = options.some((item) => item.canOrder);
    return canOrder
      ? {
        state: 'options',
        label: 'Stock varies by option',
        guidance: 'Choose an option for live availability',
        canOrder: true,
      }
      : {
        state: 'out_of_stock',
        label: showroomStockPending(product) ? 'Stock not checked yet' : 'Currently unavailable',
        guidance: 'Choose an option for details',
        canOrder: false,
      };
  }
  return availabilityForProduct(product);
}

function catalogStockState(product) {
  if (!product) return resolveProductAvailability();
  return groupedAvailability(product);
}

const STOCK_BADGE_CLASS = {
  in_stock: 'in',
  low_stock: 'low',
  landed: 'landed',
  to_order: 'toorder',
  incoming_preorder: 'incoming',
  incoming: 'incoming',
  options: 'options',
  out_of_stock: 'out',
};

function orderQuantityLabel(product) {
  const minimum = Math.max(1, Number(product?.minQty) || 1);
  const unit = productSellingUnit(product);
  const parts = [`Minimum ${minimum}`];
  parts.push(unit.label);
  return parts.join(' · ');
}

function StockBadge({ product, onVerifiedUnit, onShowroomRetry }) {
  const sku = product?.code || product?.barcode || product?.sku || product?.id;
  if (!product) return null;
  const availability = catalogStockState(product);
  const guidance = showroomAvailabilityGuidance(product, availability);
  const supplierAvailable = !product.colourUnavailable && sarongiStockAvailable(product);
  const badgeClass = supplierAvailable ? 'in' : STOCK_BADGE_CLASS[availability.state] || 'out';

  return (
    <div className={`pc-stock-slot${product.isVariantGroup ? ' pc-stock-slot--options' : ''}`}>
      <div className={`pc-orderability pc-orderability--${badgeClass}`}>
        <span>{supplierAvailable ? 'Stock available' : showroomAvailabilityLabel(product, availability)}</span>
        {!supplierAvailable && guidance && <small>{guidance}</small>}
      </div>
      {showroomStockTarget(product)?(!supplierAvailable && <ShowroomStockReadout product={product} onRetry={onShowroomRetry}/>):!product.isVariantGroup && sku ? <StockCheck
        sku={sku}
        source={product.imageSource === 'isolated-preview' ? 'instore-preview' : ''}
        isInstore={Boolean(product.isExtendedRange)}
        supplierAvailable={supplierAvailable}
        autoVisible={Boolean(product.isExtendedRange)}
        currentQty={catalogStockQty(product)}
        currentUnitVerified={hasVerifiedInstoreUnit(product)}
        onVerifiedUnit={onVerifiedUnit}
      /> : null}
    </div>
  );
}

// The same authenticated, no-store lookup serves automatic and manual checks.
export function InstoreSearchStock({ product }) {
  if (!product.colourUnavailable && sarongiStockAvailable(product)) {
    return <p className="instore-result-stock">Stock available</p>;
  }
  const sku = product.code || product.barcode || product.sku || product.id;
  const source = product.imageSource === 'isolated-preview' ? 'instore-preview' : '';
  return <StockCheck key={source + ':' + sku} sku={sku} source={source} isInstore autoVisible searchResult />;
}

function StockCheck({ sku, autoCheck = false, autoVisible = false, searchResult = false, source = '', isInstore = false, supplierAvailable = false, currentQty, currentUnitVerified, onVerifiedUnit }) {
  const [state, setState] = useState({ status: 'idle', qty: null, availability: null });
  const requestRef = useRef(null);
  const containerRef = useRef(null);

  const check = useCallback(async () => {
    if (!sku) return;
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setState({ status: 'loading', qty: null, availability: null });
    if (isInstore) onVerifiedUnit?.(null);
    try {
      const sourceQuery = source === 'instore-preview' ? '&source=instore-preview' : '';
      const read = () => authenticatedGetJson(`/api/stock?sku=${encodeURIComponent(sku)}${sourceQuery}`, {
        cache: 'no-store',
        signal: controller.signal,
        // Instore includes a fresh SQL bridge read (up to 15 seconds) after
        // authentication and product verification. Allow that read to finish.
        timeoutMs: isInstore ? 25000 : 10000,
      });
      const { response, data } = await (isInstore
        ? scheduleInstoreStockCheck(read, { signal: controller.signal })
        : read());
      if (!response.ok) throw new Error(String(response.status));
      if (requestRef.current !== controller) return;
      if (isInstore && (!hasVerifiedInstoreUnit(data)
        || String(data.sku || '').trim().toUpperCase() !== String(sku).trim().toUpperCase())) throw new Error('Unverified selling unit');
      if (searchResult && (data.qty == null || !Number.isFinite(Number(data.qty))
        || !String(data.qty).trim() || !['string', 'number'].includes(typeof data.qty))) {
        throw new Error('Missing live quantity');
      }
      if (isInstore) onVerifiedUnit?.(data);
      setState({
        status: 'done',
        qty: data.qty === null ? null : Number(data.qty) || 0,
        availability: data.availability || null,
      });
    } catch {
      if (requestRef.current !== controller) return;
      setState({ status: 'error', qty: null, availability: null });
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
    }
  }, [sku, source, isInstore, onVerifiedUnit, searchResult]);

  useEffect(() => () => {
    requestRef.current?.abort();
    requestRef.current = null;
  }, []);

  // A customer opening the detail view is already evaluating the product.
  // Start the same authenticated, no-store live lookup immediately so the
  // number is usually ready before they reach the quantity controls. Product
  // cards check as they approach the viewport, through a bounded read queue.
  useEffect(() => {
    if (autoCheck) void check();
  }, [autoCheck, check]);

  useEffect(() => {
    if (!autoVisible || autoCheck || !sku) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      void check();
      return undefined;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        void check();
      }
    }, { rootMargin: '160px' });
    const target = containerRef.current?.closest('.product-card') || containerRef.current;
    if (target) observer.observe(target);
    return () => observer.disconnect();
  }, [autoVisible, autoCheck, sku, check]);

  // A modal can replace the card's live observation. Do not leave its older
  // successful quantity beside a newer zero/unverified availability badge.
  const displayState = !autoCheck && isInstore && !searchResult && state.status === 'done'
    && (!currentUnitVerified || currentQty !== state.qty) ? { status: 'idle' } : state;
  let readout = null;
  if (displayState.status === 'done' && !supplierAvailable) {
    const qty = state.qty;
    const live = state.availability || resolveProductAvailability({ stockQty: qty });
    if (live.state === 'in_stock') {
      readout = <span className="stock-readout stock-readout--in">In stock: {qty}</span>;
    } else if (live.state === 'low_stock') {
      readout = <span className="stock-readout stock-readout--low">Low stock: {qty} left</span>;
    } else {
      readout = <span className={`stock-readout stock-readout--${live.canOrder ? 'in' : 'out'}`}>{customerAvailabilityLabel(live)}</span>;
    }
  } else if (displayState.status === 'error') {
    readout = (
      <span className="stock-readout stock-readout--error">
        {supplierAvailable ? 'Could not verify selling unit' : isInstore ? 'Could not verify stock and selling unit' : 'Could not check stock'}{' '}
        <button type="button" className="stock-retry" onClick={check}>Retry</button>
      </span>
    );
  }

  return (
    <div className="stock-check" ref={containerRef}>
      {displayState.status === 'idle' || displayState.status === 'loading' ? (
        <button
          type="button"
          className="check-stock-btn"
          onClick={check}
          disabled={displayState.status === 'loading' || !sku}
        >
          {displayState.status === 'loading'
            ? <><Loader2 size={14} className="stock-spin" /> Checking…</>
            : <><PackageSearch size={14} /> {supplierAvailable ? 'Verify selling unit' : source === 'instore-preview' ? 'Confirm preview stock' : isInstore ? 'Check stock and unit' : 'Check live stock'}</>}
        </button>
      ) : null}
      <span className="stock-result" role="status" aria-live="polite">{readout}</span>
    </div>
  );
}

function ProductImage({ src, alt, priority = false, className = '', variant = 'card', imageStatus = 'visible' }) {
  const candidates = buildImageCandidates(src, { variant });
  const [imageIdx, setImageIdx] = useState(0);

  useEffect(() => {
    setImageIdx(0);
  }, [src]);

  if (imageStatus === 'hidden') {
    return (
      <div className="pc-image-unavailable" role="img" aria-label={`${alt}: image being updated`}>
        <ImageOff size={28} aria-hidden="true" />
        <span>Image being updated</span>
      </div>
    );
  }

  if (!candidates.length || !candidates[imageIdx]) {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#ffffff', color: '#d1d5db' }}>
        <ImageOff size={28} />
      </div>
    );
  }

  return (
    <img
      className={className || undefined}
      src={candidates[imageIdx]}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      fetchpriority={priority ? 'high' : 'auto'}
      decoding="async"
      onError={() => setImageIdx((idx) => idx + 1)}
    />
  );
}

function SpecialRibbon({ special }) {
  if (!special) return null;
  let text = "This Week's Special";
  if (special.deal === 'discount' && special.discountPct) text = `${special.discountPct}% OFF`;
  if (special.deal === 'bogo') text = `Buy ${special.bogoX || 1} Get ${special.bogoY || 1} Free`;
  return (
    <div className="pc-special-corner" aria-label={text}>
      <span className="pc-special-ribbon">{text}</span>
    </div>
  );
}

function ProductQtyInput({ qty, setQty, minQty, maxQty = 9999 }) {
  const [draft, setDraft] = useState(String(qty));
  useEffect(() => { setDraft(String(qty)); }, [qty]);
  const commit = () => {
    const next = Math.max(minQty || 1, Math.min(maxQty, Number(draft) || minQty || 1));
    setDraft(String(next));
    setQty(next);
  };
  return (
    <input
      aria-label="Quantity"
      inputMode="numeric"
      min={minQty || 1}
      max={maxQty}
      type="number"
      value={draft}
      onBlur={commit}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
}

function useShowroomStock(sourceProduct,modalOpen){
  const articleRef=useRef(null),[visible,setVisible]=useState(false),[records,setRecords]=useState({}),[revision,setRevision]=useState(0),[expiryClock,setExpiryClock]=useState(()=>Date.now());
  const targetKey=JSON.stringify(showroomStockTargets(sourceProduct));
  const targets=useMemo(()=>JSON.parse(targetKey),[targetKey]);
  const automaticRead=useRef(null);
  const handledRetry=useRef(0);
  const onRetry=useCallback(()=>setRevision(value=>value+1),[]);
  useEffect(()=>{
    const element=articleRef.current;if(!element||!targets.length)return undefined;
    if(typeof IntersectionObserver==='undefined'){setVisible(true);return undefined;}
    const observer=new IntersectionObserver(entries=>setVisible(entries.some(entry=>entry.isIntersecting)),{rootMargin:'160px'});observer.observe(element);return()=>observer.disconnect();
  },[targets]);
  useEffect(()=>{
    if((!visible&&!modalOpen)||!targets.length){
      // A scroll-away abort is not a failed lookup, and must not leave a
      // perpetual checking spinner on an offscreen card.
      setRecords(previous=>clearCancelledShowroomChecks(previous,targets));
      return undefined;
    }
    let disposed=false,controller,pendingReads=0;
    if(automaticRead.current?.key!==targetKey)automaticRead.current={key:targetKey,admit:createStockRefreshGate()};
    const run=(force=false)=>{if(disposed||document.visibilityState==='hidden'||!automaticRead.current.admit({force}))return;setExpiryClock(Date.now());controller?.abort();controller=new AbortController();const current=controller;
      setRecords(previous=>({...previous,...Object.fromEntries(targets.map(target=>[target.pool,{status:'checking',sourceCode:target.sourceCode,qty:null}]))}));
      pendingReads=targets.length;
      for(const target of targets)readShowroomStock(target,{signal:current.signal,force}).then(value=>{if(!disposed&&!current.signal.aborted){setExpiryClock(Date.now());setRecords(previous=>({...previous,[target.pool]:value}));}},()=>{if(!disposed&&!current.signal.aborted)setRecords(previous=>({...previous,[target.pool]:{status:'unavailable',sourceCode:target.sourceCode,qty:null,checkedAt:null}}));}).finally(()=>{pendingReads--;});
    };
    const manualRetry=revision>handledRetry.current;handledRetry.current=revision;
    run(manualRetry);const focus=()=>run(),visibility=()=>{if(document.visibilityState==='visible')run();};const timer=window.setInterval(()=>run(),SHOWROOM_STOCK_MAX_AGE);
    window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visibility);
    return()=>{disposed=true;controller?.abort();if(pendingReads>0)automaticRead.current=null;window.clearInterval(timer);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visibility);};
  },[visible,modalOpen,targets,targetKey,revision]);
  useEffect(()=>{
    const now=Date.now(),deadlines=Object.values(records).filter(record=>record.status==='verified').map(record=>Date.parse(record.checkedAt)+SHOWROOM_STOCK_MAX_AGE).filter(deadline=>deadline>now);
    if(!deadlines.length)return undefined;
    const timer=window.setTimeout(()=>setExpiryClock(Date.now()),Math.min(...deadlines)-now);
    return()=>window.clearTimeout(timer);
  },[records,expiryClock]);
  const product=useMemo(()=>applyShowroomStock(sourceProduct,records,expiryClock),[sourceProduct,records,expiryClock]);
  return {product,articleRef,onRetry};
}

import {displayPhoto} from '../../lib/display-photos.mjs';
function ProductCard({ product: sourceProduct, addToCart, cartQty = 0, special, priority = false, initialZoomOpen = false, initialFocusOptions = false, initialBraceletColour = null, onZoomClose, onSearchEngage = null, onProductPreview = null, instoreNote, onInstoreNote, schoolCollectionCard = false }) {
  const profile = useContext(PairingContext);
  const [zoomOpen, setZoomOpen] = useState(initialZoomOpen);
  const {product:observedSourceProduct,articleRef:showroomArticleRef,onRetry:onShowroomRetry}=useShowroomStock(sourceProduct,zoomOpen);
  const [unitObservation,setUnitObservation]=useState(null);
  const [requestedBracelet, setBraceletColour] = useState(() => TURTLE_BRACELET_COLOURS.find(option => option.label === initialBraceletColour || option.image === sourceProduct?.localImage)?.label || 'Brown');
  const [requestedChoice, setColourChoice] = useState('');
  const {product,braceletOptions,braceletColour,colourChoice}=useMemo(()=>{
  const braceletOptions=TURTLE_BRACELET_COLOURS.filter(o=>!colourControlFor(observedSourceProduct,o.image)?.unavailable);
  const braceletColour=braceletOptions.find(o=>o.label===requestedBracelet)?.label||braceletOptions[0]?.label||'';

  const colourChoice=observedSourceProduct.colourControls?.some(c=>c.unavailable)
    ? reviewedColourOptions(withReviewedPlateGallery(observedSourceProduct)).find(o=>(o.label===requestedChoice||o.aliases?.includes(requestedChoice))&&!o.unavailable)?.label||''
    : reviewedColourOptions(withReviewedPlateGallery(observedSourceProduct)).find(o=>(o.label===requestedChoice||o.aliases?.includes(requestedChoice))&&!o.unavailable)?.label||requestedChoice;
  const p=withReviewedColourPhoto(withTurtleBraceletPhoto(withReviewedPlateGallery(withPositillObservation(observedSourceProduct,unitObservation)), braceletColour),colourChoice);
  return {product:isTurtleBracelet(p)?selectedColourDetails(p,braceletColour):p,braceletOptions,braceletColour,colourChoice};
  },[observedSourceProduct,unitObservation,requestedBracelet,requestedChoice]);
  const allColours = reviewedColourOptions(product);
  const colourOptions = allColours.filter(o=>!o.unavailable);
  const hiddenImages=new Set(allColours.filter(o=>o.unavailable).flatMap(o=>[o.image,...(o.images||[])]));
  const shown=image=>!hiddenImages.has(image)&&!colourControlFor(product,image)?.unavailable;
  const hasChoices=allColours.length>1;
  const selectedColour = colourOptions.find(option => option.label === colourChoice);
  const needsColourChoice = hasChoices && !selectedColour;
  const isBracelet = isTurtleBracelet(product);
  const soldOut=isBracelet?!braceletOptions.length:hasChoices&&!colourOptions.length;
  const soldMessage=<p role="status" className="product-stock-policy">All colours or designs are sold out.</p>;
  const colourSelector = isBracelet && (soldOut?soldMessage:
    <label style={{ display: 'block', margin: '12px 0' }}>
      Preferred colour
      <select aria-label="Preferred bracelet colour" value={braceletColour} onChange={event => setBraceletColour(event.target.value)} style={{ display: 'block', width: '100%', marginTop: 4 }}>
        {braceletOptions.map(option => <option key={option.label} value={option.label}>{option.label}{colourControlFor(product,option.image)?.unavailable?' — Unavailable':supplierNamedOptionAvailable('KBRA2013',option.label) ? ' — Stock available' : ''}</option>)}
      </select>
      <small>Colour is subject to availability. All colours share one stock balance.</small>
    </label>
  );
  const onVerifiedUnit=useCallback(observation=>setUnitObservation(observation),[]);
  const isVariantGroup = product?.isVariantGroup === true;
  const variants = product?.variants || [];
  const variantCount = product?.variantCount || variants.length;
  const baseTags = Array.isArray(product?.tags) ? product.tags : [];
  const safeTags = isVariantGroup
    ? [{ label: variantCount > 1 ? `${variantCount} variants` : 'Multiple Variants', bg: '#7F1D1D', color: '#fff' }, ...baseTags]
    : baseTags;
  const [qty, setQty] = useState(product.minQty || 1);
  const analyticsViewed = useRef(false);
  useEffect(() => {
    if (!zoomOpen) { analyticsViewed.current = false; return undefined; }
    if (analyticsViewed.current) return undefined;
    const timer = window.setTimeout(() => {
      analyticsViewed.current = true;
      trackShoppingPreview(product);
    }, 100);
    return () => { window.clearTimeout(timer); releaseUnmountedPreview(product); };
  }, [zoomOpen, product]);
  const [focusOptionsOnOpen, setFocusOptionsOnOpen] = useState(initialFocusOptions);
  const [selectedVariant, setSelectedVariant] = useState(() => initialVariantForProduct(product));
  const [activeImageIdx, setActiveImageIdx] = useState(null);
  const reviewedColourSelector = hasChoices && (soldOut?soldMessage:
    <fieldset className="pc-colour-options">
      <legend>{/sachet|fragrance|perfume/i.test(product.name) ? 'Choose a fragrance' : 'Choose a colour or design'}</legend>
      <p>Your choice is subject to availability. All options share one stock balance.</p>
      <div className="pc-colour-options-list" role="group" aria-label={/sachet|fragrance|perfume/i.test(product.name) ? "Fragrance options" : "Colour or design options"}>
        {colourOptions.map(option => <button type="button" key={option.label}
          aria-pressed={selectedColour?.label === option.label}
          className={`pc-colour-option${selectedColour?.label === option.label ? ' pc-colour-option--selected' : ''}`}
          onClick={() => { setColourChoice(option.label); setActiveImageIdx(null); }}>
          <img src={optimizedImageUrl(displayPhoto(product,option.image))} alt="" loading="lazy" />
          <span>{option.label}{option.unavailable?' — Unavailable':''}</span>
          {option.stockAvailable && <small className="pc-supplier-stock">Stock available</small>}
        </button>)}
      </div>
      {sourceProduct.sku==='8-34'&&<small>All colours share one stock balance. Each tube contains 10 baubles. Your preferred colour is subject to availability.</small>}
      {sourceProduct.sku==='8640000274'&&<small>All styles share one stock balance. Your preferred style is subject to availability.</small>}
    </fieldset>
  );
  const supplierBadge = !sarongiStockAvailable(product) && supplierStockAvailable(product) && <p className="pc-supplier-stock-note"><strong>Stock available</strong></p>;
  const [justAdded, setJustAdded] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const addButtonRef = useRef(null);
  const modalRef = useRef(null);
  const closeButtonRef = useRef(null);
  const variantsRef = useRef(null);
  const lastFocusedElementRef = useRef(null);

  const currentVariant=selectedVariant&&variants.find(variant=>variant.id===selectedVariant.id);
  const activeProduct = currentVariant || product;
  const priceUnitSuffix = schoolCollectionCard ? schoolPriceUnitSuffix(activeProduct) : productSellingUnit(activeProduct).priceSuffix;
  const sharedGallery = activeProduct.publicationColourGallery;
  const managedGallery = sharedGallery?.anchor && Array.isArray(sharedGallery.options) ? sharedGallery : null;
  const originalImages = activeProduct.images || [];
  const orderedImages = managedGallery
    ? [...new Set([...managedGallery.options.map(option => option.image), ...originalImages])]
    : originalImages;
  const visibleImages = orderedImages.filter(shown);
  const galleryImages = visibleImages.length > 1 ? visibleImages : null;
  const primaryImage = activeProduct.localImage || activeProduct.image;
  const defaultImageIdx = managedGallery ? Math.max(0, visibleImages.indexOf(primaryImage)) : 0;
  const requestedImageIdx = activeImageIdx ?? defaultImageIdx;
  const visibleIndex = requestedImageIdx < visibleImages.length ? requestedImageIdx : defaultImageIdx;
  const visiblePhoto=(item,img,main)=>{
    const source=shown(img)?img:visibleImages[0];
    if(!source)return '';
    return displayPhoto(item,source,main&&shown(img)&&(!hiddenImages.size||source===(item.images?.[0]||item.localImage||item.image)));
  };
  const inCart = cartQty > 0;
  const variantIdentity=useRef({id:product?.id,primaryVariantId:product?.primaryVariantId});
  const cardAvailability = catalogStockState(product);
  const modalAvailability = catalogStockState(activeProduct);
  const cat07Held=(sourceProduct.sku==='8640000274'&&!cat07CustomerOptions(sourceProduct).length)||(sourceProduct.sku==='8-34'&&!ballsCustomerOptions(sourceProduct).length);
  const cat07Full=(sourceProduct.sku==='8640000274'&&cartQty>=instoreQuantityLimit(product))||(sourceProduct.sku==='8-34'&&cartQty>=Math.max(0,Number(product.stockOnHand??product.stockQty)||0));
  const cardCanOrder = cardAvailability.canOrder&&!soldOut&&!cat07Held&&!cat07Full;
  const modalCanOrder = modalAvailability.canOrder&&!soldOut&&!cat07Held&&!cat07Full;
  const cardAdvisory = stockAdvisoryForQty(product, qty);
  const modalAdvisory = stockAdvisoryForQty(activeProduct, qty);

  useEffect(() => {
    const previous=variantIdentity.current;
    if (previous.id===product?.id && previous.primaryVariantId===product?.primaryVariantId) return;
    variantIdentity.current={id:product?.id,primaryVariantId:product?.primaryVariantId};
    setSelectedVariant(initialVariantForProduct(product));
    setActiveImageIdx(null);
    setColourChoice('');
  }, [product]);

  const selectVariant = (variant) => {
    if (!variant) return;
    setSelectedVariant(variant);
    setQty(variant.minQty || 1);
    setActiveImageIdx(null);
  };

  // Image-panel arrows: step through the group's variants, wrapping at either end.
  const hasVariantNav = isVariantGroup && variants.length > 1;
  const selectedVariantIdx = selectedVariant ? variants.findIndex((v) => v.id === selectedVariant.id) : -1;
  const stepVariant = (direction) => {
    if (!hasVariantNav) return;
    const nextIdx = selectedVariantIdx < 0
      ? (direction > 0 ? 0 : variants.length - 1)
      : (selectedVariantIdx + direction + variants.length) % variants.length;
    const next = variants[nextIdx];
    selectVariant(next);
    window.requestAnimationFrame(() => {
      const row = variantsRef.current?.querySelector(`[data-variant-id="${CSS.escape(String(next.id))}"]`);
      row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  };
  const stepVariantRef = useRef(stepVariant);
  useEffect(() => { stepVariantRef.current = stepVariant; });
  const swipeStartRef = useRef(null);
  const onImageTouchStart = (e) => {
    if (!hasVariantNav || e.touches.length !== 1) return;
    swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onImageTouchEnd = (e) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    stepVariantRef.current(dx < 0 ? 1 : -1);
  };

  const showPreview = (focusOptions = false) => {
    if (!onProductPreview) profile?.view(product);
    setFocusOptionsOnOpen(Boolean(focusOptions));
    onSearchEngage?.();
    trackEvent({
      eventType: 'product_view',
      entityId: product?.id || product?.code,
      entityLabel: product?.name || product?.code,
    });
    if (onProductPreview) {
      onProductPreview(product, { focusOptions });
      return;
    }
    setZoomOpen(true);
  };
  const openPreview = () => showPreview(false);
  const openOptions = () => showPreview(true);
  const latestPreview=useRef({product,onZoomClose});
  useEffect(()=>{latestPreview.current={product,onZoomClose};},[product,onZoomClose]);
  const closePreview = useCallback(() => {
    closeShoppingPreview(latestPreview.current.product);
    setZoomOpen(false);
    setFocusOptionsOnOpen(false);
    setSelectedVariant(null);
    latestPreview.current.onZoomClose?.();
  }, []);

  const [localNote, setLocalNote] = useState('');
  const note = instoreNote ?? localNote;
  const setNote = onInstoreNote ?? setLocalNote;
  const showNote = Boolean(activeProduct.isExtendedRange || sourceProduct.isExtendedRange || onInstoreNote);
  const choice = selectedColour?.label || (isBracelet ? braceletColour : undefined);
  const { preference, excess } = instoreNoteState(note, choice);
  const requiresNote = requiresInstoreNote(activeProduct) || requiresInstoreNote(sourceProduct);
  const missingNote = showNote && (excess > 0 || (requiresNote && !preference));
  const modalNoteRef = useRef(null);
  const preferenceSlot = showNote && <InstoreNote required={requiresNote} value={note} onChange={setNote} excess={excess} />;
  const focusModalNote = () => {
    modalNoteRef.current?.focus({ preventScroll: true });
    modalNoteRef.current?.scrollIntoView({ block: 'center', inline: 'nearest' });
  };
  const addSelection = point => {
    if (missingNote) return false;
    const selectedOption=selectedColour&&product.publicationColourGallery
      ?{label:selectedColour.label,id:selectedColour.id}:null;
    const accepted = addToCart(activeProduct, qty, point, showNote && preference
      ?(selectedOption?{label:preference,id:selectedOption.id}:preference):(selectedOption||choice));
    if (showNote && accepted !== false) setNote('');
    return accepted;
  };

  const handleAdd = () => {
    if (isVariantGroup) {
      openOptions();
      return;
    }
    if (!cardCanOrder || needsColourChoice) return;
    const rect = addButtonRef.current?.getBoundingClientRect();
    const pos = rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
    addSelection(pos);
  };

  const shareProduct = async () => {
    const url = buildProductDetailUrl(activeProduct);
    if (!url) return;
    try {
      if (navigator.share) {
        await navigator.share({ title: activeProduct.name, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1800);
    } catch (error) {
      if (error?.name !== 'AbortError') setLinkCopied(false);
    }
  };

  useEffect(() => {
    if (!zoomOpen) return;
    lastFocusedElementRef.current = document.activeElement;
    const contentArea = document.querySelector('.content-area');
    const savedScroll = {
      windowX: window.scrollX || 0,
      windowY: window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0,
      contentLeft: contentArea?.scrollLeft || 0,
      contentTop: contentArea?.scrollTop || 0,
    };
    const previousBodyOverflow = document.body.style.overflow;
    const restoreBrowsePosition = () => {
      if (contentArea) {
        contentArea.scrollTo({
          top: savedScroll.contentTop,
          left: savedScroll.contentLeft,
          behavior: 'auto',
        });
      }
      window.scrollTo({
        top: savedScroll.windowY,
        left: savedScroll.windowX,
        behavior: 'auto',
      });
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closePreview();
        return;
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const target = e.target;
        const typing = target instanceof HTMLElement
          && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
        if (!typing) {
          e.preventDefault();
          stepVariantRef.current(e.key === 'ArrowRight' ? 1 : -1);
        }
        return;
      }
      if (e.key !== 'Tab') return;
      const modal = modalRef.current;
      if (!modal) return;
      const focusable = modal.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !modal.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
        return;
      }
      if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousBodyOverflow;
      if (lastFocusedElementRef.current instanceof HTMLElement) {
        lastFocusedElementRef.current.focus({ preventScroll: true });
      }
      restoreBrowsePosition();
      // Safari can apply its body-unlock layout one frame late. Reassert the
      // saved catalogue position after that layout without a visible animation.
      window.requestAnimationFrame(restoreBrowsePosition);
    };
  }, [closePreview, zoomOpen]);

  useEffect(() => {
    if (!zoomOpen || !focusOptionsOnOpen || !isVariantGroup) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const variants = variantsRef.current;
      variants?.scrollIntoView({ block: 'start', behavior: 'auto' });
      const option = variants?.querySelector('[aria-checked="true"]')
        || variants?.querySelector('[role="radio"]');
      option?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusOptionsOnOpen, isVariantGroup, zoomOpen]);

  return (
    <>
      <article ref={showroomArticleRef} className={`product-card${schoolCollectionCard ? ' product-card--school' : ''}${cardCanOrder || showroomStockPending(product) ? '' : ' product-card--unavailable'}`}>
        {/* Image */}
        <button
          className="product-image product-image-button"
          onClick={openPreview}
          type="button"
          aria-label={`View ${product.name}`}
        >
          {safeTags.length > 0 && (
            <div className="tag-row">
              {safeTags.map((tag) => {
                const label = tag.label || tag;
                return (
                  <span key={label} style={tag.bg ? { backgroundColor: tag.bg, color: tag.color } : undefined}>
                    {label}
                  </span>
                );
              })}
            </div>
          )}
          <div className="pc-image-frame">
            <ProductImage
              className="pc-product-img"
              src={visiblePhoto(product,product.localImage || product.image,!selectedColour && !isBracelet&&!product.sharedGalleryMainPromoted)}
              alt={product.name}
              priority={priority}
              imageStatus={product.imageStatus}
            />
          </div>
          <SpecialRibbon special={special} />
          <span className="zoom-cue"><ZoomIn size={13} /> View</span>
        </button>

        {/* Body */}
        <div className="product-body">
          <button className="product-title-button" onClick={openPreview} type="button">
            <h3>{displayProductText(product.name)}</h3>
          </button>

          <div className="pc-sku">
            <div className="pc-sku-top">
              <span className="pc-sku-code">{productReferenceLabel(product)}</span>
              {isVariantGroup && variantCount > 1 && (
                <span className="pc-variant-count">{variantCount} options</span>
              )}
            </div>
            <span className="pc-order-quantity">{schoolCollectionCard ? schoolSellingUnitLabel(isVariantGroup ? product : activeProduct) : orderQuantityLabel(activeProduct)}</span>
          </div>

          <div className="pc-price-block">
            {activeProduct.price > 0 ? (
              <>
                <strong className="pc-price-amount">R{Number(activeProduct.price).toFixed(2)}</strong>
                <span className="pc-price-vat">Incl. VAT{priceUnitSuffix && ` · ${priceUnitSuffix}`}</span>
              </>
            ) : null}
          </div>

          <StockBadge product={product} onVerifiedUnit={onVerifiedUnit} onShowroomRetry={onShowroomRetry} />

          {preferenceSlot}
          {colourSelector}
          {reviewedColourSelector}
          {product.colourDescription&&<p className="product-stock-policy">{product.colourDescription}{product.colourUnavailable?' — Currently unavailable':''}</p>}
          {supplierBadge}
          <div className={`buy-row${isVariantGroup ? ' buy-row--options' : ''}`}>
            {isVariantGroup ? (
              <button
                ref={addButtonRef}
                className="add-button add-button--choose"
                onClick={openOptions}
                type="button"
              >
                <PackageSearch size={16} />
                Choose option
              </button>
            ) : (
              <>
                <div className="qty-stepper" aria-label="Quantity">
                  <button
                    onClick={() => setQty((current) => Math.max(product.minQty || 1, current - 1))}
                    type="button"
                    aria-label={`Decrease quantity from ${qty}`}
                    disabled={qty <= (product.minQty || 1)}
                  >
                    <Minus size={14} />
                  </button>
                  <ProductQtyInput qty={qty} setQty={setQty} minQty={product.minQty || 1} maxQty={Math.max(1, instoreQuantityLimit(product))} />
                  <button
                    onClick={() => setQty((current) => Math.min(Math.max(1, instoreQuantityLimit(product)), current + 1))}
                    type="button"
                    aria-label={`Increase quantity from ${qty}`}
                    disabled={qty >= (Math.max(1, instoreQuantityLimit(product)))}
                  >
                    <Plus size={14} />
                  </button>
                </div>
                <button
                  ref={addButtonRef}
                  className="add-button"
                  onClick={handleAdd}
                  type="button"
                  disabled={!cardCanOrder || needsColourChoice || missingNote}
                >
                  <ShoppingCart size={16} />
                  Add to Cart
                </button>
              </>
            )}
          </div>
          {!isVariantGroup && cardAdvisory.isOverOrder && (
            <p className="pc-stock-advisory">Only {cardAdvisory.availableStock} in stock &mdash; we&rsquo;ll confirm the extra {cardAdvisory.shortfall} with you.</p>
          )}
          <span className={`pc-in-order${inCart ? '' : ' pc-in-order--empty'}`}>
            {inCart ? `In Your Order: ${cartQty}` : '\u00A0'}
          </span>
        </div>
      </article>

      {/* Zoom modal — rendered at document.body to escape any CSS transform stacking context */}
      {zoomOpen && createPortal(
        <div className="pz-backdrop" onClick={closePreview}>
          <div
            ref={modalRef}
            className="pz-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`pz-name-${activeProduct.id || product.id}`}
            onClick={(e) => e.stopPropagation()}
          >

            {/* Dark image panel */}
            <div className={`pz-image-panel${hasVariantNav ? ' pz-image-panel--variant-nav' : ''}`}>
              <button ref={closeButtonRef} className="pz-close" onClick={closePreview} type="button" aria-label="Close">
                <X size={18} />
              </button>
              {safeTags.length > 0 && (
                <div className="pz-tags">
                  {safeTags.map((tag) => {
                    const label = tag.label || tag;
                    return <span key={label}>{label}</span>;
                  })}
                </div>
              )}
              {hasVariantNav && (
                <div className="pz-variant-nav-label" aria-live="polite">
                  <span className="pz-variant-nav-count">
                    {selectedVariantIdx >= 0
                      ? `Variant ${selectedVariantIdx + 1} of ${variants.length}`
                      : `${variants.length} variants`}
                  </span>
                  <span className="pz-variant-nav-name">
                    {selectedVariantIdx >= 0 ? variantShortLabel(selectedVariant, variants) : 'Use the arrows to browse'}
                  </span>
                </div>
              )}
              <div
                className="pz-main-image"
                onTouchStart={onImageTouchStart}
                onTouchEnd={onImageTouchEnd}
              >
                {hasVariantNav && (
                  <>
                    <button
                      type="button"
                      className="pz-variant-arrow pz-variant-arrow--prev"
                      onClick={(e) => { e.stopPropagation(); stepVariant(-1); }}
                      aria-label="Previous variant"
                    >
                      <ChevronLeft size={22} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="pz-variant-arrow pz-variant-arrow--next"
                      onClick={(e) => { e.stopPropagation(); stepVariant(1); }}
                      aria-label="Next variant"
                    >
                      <ChevronRight size={22} aria-hidden="true" />
                    </button>
                  </>
                )}
                <ProductImage
                  className="pz-main-image-img"
                  variant="modal"
                  src={optimizedImageUrl(visiblePhoto(activeProduct,galleryImages ? galleryImages[visibleIndex] : (activeProduct.localImage || activeProduct.image),!selectedColour && !isBracelet&&!activeProduct.sharedGalleryMainPromoted && visibleIndex===defaultImageIdx))}
                  alt={activeProduct.name}
                  imageStatus={activeProduct.imageStatus}
                />
              </div>
              {galleryImages && (
                <div className="pz-gallery-strip">
                  {galleryImages.map((img, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`pz-gallery-thumb${idx === visibleIndex ? ' pz-gallery-thumb--active' : ''}`}
                      onClick={(e) => { e.stopPropagation(); const option = colourOptions.find(p => p.image === img || p.images?.includes(img)); if (option) { setColourChoice(option.label); setActiveImageIdx(null); } else if (colourOptions.length) { setColourChoice(''); setActiveImageIdx(managedGallery ? idx : Math.max(0,sourceProduct.images?.filter(shown).indexOf(img)??0)); } else setActiveImageIdx(idx); }}
                      aria-label={colourOptions.find(p => p.image === img || p.images?.includes(img))?.label ? `View ${colourOptions.find(p => p.image === img || p.images?.includes(img)).label}` : `View image ${idx + 1}`}
                    >
                      <img src={optimizedImageUrl(visiblePhoto(activeProduct,img,!selectedColour && !isBracelet&&!activeProduct.sharedGalleryMainPromoted && idx===defaultImageIdx))} alt={`${activeProduct.name} ${idx + 1}`} />
                    </button>
                  ))}
                </div>
              )}
              {special && (
                <div className="pz-special-badge">
                  {special.deal === 'discount' && special.discountPct ? `${special.discountPct}% OFF`
                    : special.deal === 'bogo' ? `Buy ${special.bogoX || 1} Get ${special.bogoY || 1} Free`
                    : "This Week's Special"}
                </div>
              )}
            </div>

            {/* White details panel */}
            <div className="pz-details">
              <div className="pz-scroll">
                <div className="pz-code-block">
                  <span className="pz-code">{productSkuLabel(activeProduct)}</span>
                  <span className="pz-code pz-code--secondary">{productBarcodeLabel(activeProduct)}</span>
                  <button type="button" className="pz-share-btn" onClick={shareProduct}>
                    <Link size={14} aria-hidden="true" /> {linkCopied ? 'Link copied' : 'Share product'}
                  </button>
                </div>
                <h2 className="pz-name" id={`pz-name-${activeProduct.id || product.id}`}>{displayProductText(activeProduct.name)}</h2>

                {(activeProduct.colourDescription||customerProductDescription(activeProduct)) && (
                  <p className="pz-desc">{displayProductText(activeProduct.colourDescription||customerProductDescription(activeProduct))}</p>
                )}
                {activeProduct.colourUnavailable&&<p role="status" className="pz-stock-advisory">{activeProduct.selectedColourLabel} is currently unavailable. Choose another colour.</p>}

                {/* Specs */}
                {(product.colour || product.packDescription || product.leadTime) && (
                  <div className="pz-specs">
                    {product.colour && <span>Colour: {product.colour}</span>}
                    {product.packDescription && <span>{product.packDescription}</span>}
                    {product.leadTime && <span>{product.leadTime}</span>}
                  </div>
                )}

                {isVariantGroup && !selectedVariant ? (
                  <p className="pz-order-quantity">Choose an option to see its price, selling unit and live stock.</p>
                ) : (
                  <p className="pz-order-quantity">{schoolCollectionCard ? schoolSellingUnitLabel(activeProduct) : orderQuantityLabel(activeProduct)}</p>
                )}

                {/* "To order" disclaimer — item is orderable even without stock on hand. */}
                {modalAvailability.state === 'to_order' && (
                  <p className="pz-to-order-note" style={{ margin: '10px 0 0', fontSize: 13, color: '#b45309', fontWeight: 600 }}>
                    ⏳ Available to order — allow extra lead time. Place your order and we’ll confirm timing on your quote.
                  </p>
                )}
                {modalAvailability.state === 'landed' && (
                  <p className="pz-to-order-note" style={{ margin: '10px 0 0', fontSize: 13, color: '#245aa7', fontWeight: 600 }}>
                    {modalAvailability.incomingStatus === 'landed_awaiting_grv' ? 'Stock available.' : '🚢 This stock has landed and is being received. It can be ordered once it has been received into available stock.'}
                  </p>
                )}
                {['incoming', 'incoming_preorder'].includes(modalAvailability.state) && (
                  <p className="pz-to-order-note" style={{ margin: '10px 0 0', fontSize: 13, color: '#245aa7', fontWeight: 600 }}>
                    🚢 Stock is on the way{modalAvailability.incomingEta ? ` and expected ${formatIncomingEta(modalAvailability.incomingEta)}` : ''}.
                    {modalAvailability.canOrder ? ' Pre-orders are open and timing will be confirmed on your quotation.' : ' Pre-orders are not open yet.'}
                  </p>
                )}

                {/* Variant list for grouped products — click to swap image */}
                {isVariantGroup && variants.length > 0 && (
                  <div ref={variantsRef} className="pz-variants">
                    <span className="pz-variants-label">Select a variant</span>
                    <span className="pz-variants-help">Choose one option to confirm live stock and order quantity.</span>
                    <div className="pz-variants-list" role="radiogroup" aria-label="Select a variant">
                      {variants.map((v) => {
                        const isSelected = selectedVariant?.id === v.id;
                        const optionAvailability = availabilityForProduct(v);
                        const optionClass = STOCK_BADGE_CLASS[optionAvailability.state] || 'out';
                        return (
                          <button
                            key={v.id}
                            data-variant-id={v.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            className={`pz-variant-row${isSelected ? ' pz-variant-row--selected' : ''}`}
                            onClick={() => selectVariant(v)}
                          >
                            {v.image && (
                              <img src={displayPhoto(v,v.image,true)} alt={v.name} className="pz-variant-img" />
                            )}
                            <div className="pz-variant-info">
                              <span className="pz-variant-name">{v.name}</span>
                              <span className="pz-variant-code">{productSkuLabel(v, true)}</span>
                              <span className="pz-variant-barcode">{productBarcodeLabel(v, true)}</span>
                              {v.colour && <span className="pz-variant-colour">{v.colour}</span>}
                              <span className={`pz-variant-availability pz-variant-availability--${optionClass}`}>
                                {customerAvailabilityLabel(optionAvailability)}
                              </span>
                            </div>
                            {Number(v.price) > 0 && <span className="pz-variant-price">R{Number(v.price).toFixed(2)}</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {product.tradeNote && <p className="pz-trade-note">{product.tradeNote}</p>}
                {colourSelector}
                {reviewedColourSelector}
                {supplierBadge}

                {(!isVariantGroup || selectedVariant) && activeProduct.price > 0 && (
                  <div className="price-row" style={{ marginTop: 16, marginBottom: 0 }}>
                    <strong>R{Number(activeProduct.price).toFixed(2)}</strong>
                    <span>incl. VAT{priceUnitSuffix && ` · ${priceUnitSuffix}`}</span>
                  </div>
                )}

                {(!isVariantGroup || selectedVariant) && (
                  <div className="pz-stock-check">
                    {sarongiStockAvailable(activeProduct) && <span className="stock-readout stock-readout--in">Stock available</span>}
                    {showroomStockTarget(activeProduct)?(!sarongiStockAvailable(activeProduct) && <ShowroomStockReadout product={activeProduct} onRetry={onShowroomRetry}/>):<StockCheck
                      sku={activeProduct.code || activeProduct.barcode || activeProduct.sku || activeProduct.id}
                      autoCheck
                      isInstore={Boolean(activeProduct.isExtendedRange)}
                      supplierAvailable={sarongiStockAvailable(activeProduct)}
                      source={activeProduct.imageSource === 'isolated-preview' ? 'instore-preview' : ''}
                      onVerifiedUnit={onVerifiedUnit}
                    />}
                  </div>
                )}
                {showNote && <InstoreNote required={requiresNote} value={note} onChange={setNote} excess={excess} inputRef={modalNoteRef} />}
              </div>

              {/* Fixed buy bar */}
              <div className="pz-buy-bar">
                {isVariantGroup && !selectedVariant ? (
                  <p className="pz-options-prompt">Choose an option above to check live stock and continue.</p>
                ) : (
                  <>
                    {missingNote && !justAdded && (
                      <button type="button" className="instore-note-jump" onClick={focusModalNote}>
                        {excess ? 'Shorten your note to continue' : 'Enter a note to add this item'}
                      </button>
                    )}
                    <div className="pz-qty-row">
                      <div className="qty-stepper" aria-label="Quantity in preview">
                        <button onClick={() => setQty(Math.max(activeProduct.minQty || 1, qty - 1))} type="button" aria-label="Decrease" disabled={qty <= (activeProduct.minQty || 1)}>
                          <Minus size={14} />
                        </button>
                        <ProductQtyInput qty={qty} setQty={setQty} minQty={activeProduct.minQty || 1} maxQty={Math.max(1, instoreQuantityLimit(activeProduct))} />
                        <button onClick={() => setQty(qty + 1)} type="button" aria-label="Increase" disabled={qty >= Math.max(1, instoreQuantityLimit(activeProduct))}>
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>
                    {modalAdvisory.isOverOrder && (
                      <p className="pz-stock-advisory">Only {modalAdvisory.availableStock} in stock &mdash; reduce the quantity before ordering.</p>
                    )}
                    <button
                      className={`pz-add-btn${justAdded ? ' pz-add-btn--added' : ''}`}
                      disabled={!modalCanOrder || needsColourChoice || missingNote}
                      onClick={() => {
                        if (!modalCanOrder || needsColourChoice) return;
                        const accepted = addSelection(null);
                        if (accepted === false) return;
                        setJustAdded(typeof accepted === 'number' ? accepted : qty);
                        setTimeout(() => setJustAdded(false), 1800);
                      }}
                      type="button"
                    >
                      <ShoppingCart size={16} />
                      {justAdded ? `Added ${justAdded} ✓` : `Add ${qty} to order`}
                    </button>
                  </>
                )}
              </div>
            </div>

          </div>
        </div>,
        document.body
      )}
    </>
  );
}

export default memo(ProductCard);

