import { essentialSender } from './_essential-sender.js';
import {resolveBallsPrices} from './_834-family.js';
import {enforceShowroomCheckout} from '../lib/showroom-listing-policy.mjs';
import { currentShowroomStock } from './_showroom-stock.js';
import {showroomSourceCode} from '../lib/showroom-live-stock.mjs';
import {isBallsAlias} from '../lib/834-customer-gallery.mjs';
import { positillUnitObservation } from '../lib/positill-selling-unit.mjs';
import {readArrivedStockRecords,assertArrivedOrderTotals} from './_arrived-stock.js';
import PDFDocument from 'pdfkit';
import { assertMatchingOrder, assertOrderReplaySchemaReady, checkoutRequestHash, deliverOrderChannel, findMatchingOrder, OrderReplayError } from './_order-replay.js';
import { itemPreferenceFields, normalizeItemPreference } from '../lib/item-preference.mjs';
import { reviewedColourOrderImage, withReviewedColourPhoto } from '../lib/reviewed-colour-options.mjs';
import { attachCatalogueSharedGalleries, reviewedPublicationImages } from '../lib/reviewed-publication-colours.mjs';
import { attachArchivePublicationGalleries } from '../lib/archive-publication-galleries.mjs';
import {attachCatalogueColourControls,colourControlFor} from '../lib/catalogue-colour-controls.mjs';
import { reviewedPlateOrderImage } from '../lib/reviewed-plate-gallery.mjs';
import {readCompletedCat07Receipt,cat07CurrentSource} from './_cat07-family.js';
import {resolveCat07OrderPreview} from '../lib/cat07-order-preview.mjs';
import {isCat07HistoricalAlias} from '../lib/cat07-customer-gallery.mjs';
import sharp from 'sharp';
import { normalizeUnitsOfIssue, sellingUnitDetails } from '../lib/selling-unit.mjs';
import {stockUnitComparisonKey} from '../lib/stock-unit-comparison.mjs';
import { customerFacingCataloguePrice, websitePriceFromExVat } from '../lib/catalogue-price.mjs';
import path from 'node:path';
import { createStockClient, resolveStockCredentials } from '../lib/stock-supabase.mjs';
import { mergeWebsiteOnlyIndex } from './_website-only-index.js';
import { requireApprovedCustomer } from './_auth.js';
import { resolveOrderNotifyRecipients } from './_order-email-recipients.js';
import { runOrderTeamNotify } from './_order-notify-core.js';
import { buildOrderPdfBuffer } from './_order-pdf.js';
import { escapeHtml } from './_escape-html.js';
import { getPortalAdminClient, readOrderNotifyLog, saveOrderNotifyLog } from './_site-config.js';
import websiteOnlyManifest from './_website-only-manifest.json' with { type: 'json' };
import { runtimeWebsiteOnlyProvider } from './_website-only-runtime.js';
import {
  claimPromoRedemption,
  finalisePromoRedemption,
  hasCustomerUsedPromo,
  isCustomerEligibleForPromo,
  releasePromoRedemption,
  validatePromoCode,
} from './_promo-codes.js';
import { APP_ORIGIN, PUBLIC_ASSET_URL } from './_public-site-url.js';
import { orderToken } from './_order-token.js';
import { loadIncomingAvailabilityMap } from './_product-availability.js';
import { evaluateCheckoutSnapshot, isLandedStockAvailable, isToOrderProduct, normaliseStockQty } from '../lib/order-stock-guard.mjs';
import { stockRequestNote } from '../lib/stock-request-note.mjs';
import { stockClient } from './extended-range.js';
import { evaluateInstoreDuplicate } from '../lib/instore-duplicate-gate.mjs';
import { readInstoreWebsiteContent,instoreContentSourceIdentity } from './_instore-website-content.js';
import { applyInstoreWebsiteContent } from '../lib/instore-website-content.mjs';
import {
  assertOrderCaptureSchemaReady,
  isMissingClientRefSchema,
  OrderDeliverySchemaError,
} from './_order-delivery-safety.js';

// Brevo rejects a message over ~10 MB, and base64 inflates the PDF by ~33%.
// Stay well under so the HTML body and headers always fit.
export const MAX_ATTACHMENT_BYTES = 6 * 1024 * 1024;
export const MAX_PDF_IMAGE_SOURCE_BYTES = 5 * 1024 * 1024;
// 250 unique images at this ceiling consume at most 4 MB before PDF overhead,
// leaving roughly 2 MB of safety beneath the Brevo attachment threshold.
export const MAX_PDF_THUMBNAIL_BYTES = 16 * 1024;
export const PDF_IMAGE_CONCURRENCY = 6;

function money(value) {
  return `R${Number(value || 0).toFixed(2)}`;
}

function cleanText(value, fallback = '') {
  return String(value ?? fallback).replace(/\s+/g, ' ').trim();
}

function isPdfKitImage(url = '') {
  return /\.(png|jpe?g)(\?.*)?$/i.test(url);
}

const ALLOWED_IMAGE_HOSTS = [
  process.env.VITE_SUPABASE_URL ? new URL(process.env.VITE_SUPABASE_URL).host : null,
  Object.hasOwn(process.env, 'STOCK_SUPABASE_KEY')
    ? new URL(resolveStockCredentials().url).host
    : process.env.VITE_STOCK_SUPABASE_URL ? new URL(process.env.VITE_STOCK_SUPABASE_URL).host : null,
].filter(Boolean);

async function readResponseWithLimit(response, maxBytes) {
  const declaredBytes = Number(response.headers.get('content-length') || 0);
  if (declaredBytes > maxBytes) return null;

  const chunks = [];
  let totalBytes = 0;
  const reader = response.body?.getReader();
  if (!reader) return null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, totalBytes);
}

export async function compressImageForPdf(sourceBuffer) {
  if (!Buffer.isBuffer(sourceBuffer) || sourceBuffer.length === 0) return null;

  try {
    // The PDF displays these at only 58×58 points. Embedding the original
    // catalogue photograph wastes megabytes on pixels nobody can see.
    const thumbnail = await sharp(sourceBuffer, { failOn: 'warning' })
      .rotate()
      .resize(116, 116, {
        fit: 'contain',
        background: '#ffffff',
        withoutEnlargement: true,
      })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 55, chromaSubsampling: '4:2:0' })
      .toBuffer();

    if (thumbnail.length <= MAX_PDF_THUMBNAIL_BYTES) return thumbnail;

    // Highly detailed/noisy source images can still be unexpectedly large.
    // A smaller second pass keeps every embedded image in the low-kilobyte
    // range; if it cannot, omit that one thumbnail rather than lose the order.
    const compact = await sharp(sourceBuffer, { failOn: 'warning' })
      .rotate()
      .resize(80, 80, {
        fit: 'contain',
        background: '#ffffff',
        withoutEnlargement: true,
      })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 38, chromaSubsampling: '4:2:0' })
      .toBuffer();
    return compact.length <= MAX_PDF_THUMBNAIL_BYTES ? compact : null;
  } catch {
    return null;
  }
}

async function fetchImageBuffer(url) {
  if (!url || !isPdfKitImage(url)) return null;
  try {
    const parsed = new URL(url);
    if (!['https:'].includes(parsed.protocol)) return null;
    if (!ALLOWED_IMAGE_HOSTS.some((host) => parsed.host === host)) return null;
    // Bounded: a slow/hung image host must never hold the checkout function
    // open. Without the image the PDF simply renders that line without a thumb.
    const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return null;
    const sourceBuffer = await readResponseWithLimit(response, MAX_PDF_IMAGE_SOURCE_BYTES);
    return sourceBuffer ? await compressImageForPdf(sourceBuffer) : null;
  } catch {
    return null;
  }
}

async function prepareItems(items) {
  const prepared = new Array(items.length);
  const imagePromises = new Map();
  let nextIndex = 0;

  const worker = async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      const item = items[index];
      const product = item.product || {};
      const imageUrl = product.remoteImage || product.image || '';

      // The same product can appear more than once. Reuse the compressed
      // thumbnail instead of downloading and processing it repeatedly.
      if (!imagePromises.has(imageUrl)) {
        imagePromises.set(imageUrl, fetchImageBuffer(imageUrl));
      }
      const imageBuffer = await imagePromises.get(imageUrl);
      prepared[index] = {
        ...item,
        product: { ...product, imageBuffer },
      };
    }
  };

  await Promise.all(Array.from(
    { length: Math.min(PDF_IMAGE_CONCURRENCY, items.length) },
    () => worker(),
  ));
  return prepared;
}

function computeSubtotal(items) {
  return items.reduce((sum, item) => {
    const product = item.product || {};
    return sum + Number(product.price || 0) * Number(item.qty || 0);
  }, 0);
}

function getStockClient() {
  return createStockClient();
}

export const MAX_ORDER_LINES = 250;
export const MAX_QTY_PER_LINE = 100000;
export const TEAM_EMAIL_TIMEOUT_MS = 15000;
export const TEAM_EMAIL_MAX_ATTEMPTS = 2;

export function isRetryableBrevoStatus(status) {
  const code = Number(status);
  return code === 408 || code === 429 || code >= 500;
}

async function sendTeamEmailWithRetry(payload, orderNumber) {
  let lastError = 'Unknown Brevo delivery error';
  let lastStatus = null;

  for (let attempt = 1; attempt <= TEAM_EMAIL_MAX_ATTEMPTS; attempt += 1) {
    try {
      const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'api-key': process.env.BREVO_API_KEY,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(TEAM_EMAIL_TIMEOUT_MS),
      });
      const body = await resp.json().catch(() => ({}));
      lastStatus = resp.status;

      if (resp.ok || body.code === 'duplicate_parameter') {
        return {
          ok: true,
          attemptCount: attempt,
          messageId: cleanText(body.messageId),
          status: resp.status,
          error: null,
        };
      }

      lastError = body.message || `Brevo ${resp.status}`;
      console.error('send-order: team email rejected by Brevo', {
        orderNumber,
        attempt,
        status: resp.status,
        error: lastError,
      });
      if (!isRetryableBrevoStatus(resp.status)) break;
    } catch (err) {
      lastError = err?.message || 'Network error';
      console.error('send-order: team email request failed', {
        orderNumber,
        attempt,
        error: lastError,
      });
    }

    if (attempt < TEAM_EMAIL_MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
    }
  }

  return {
    ok: false,
    attemptCount: TEAM_EMAIL_MAX_ATTEMPTS,
    messageId: null,
    status: lastStatus,
    error: lastError,
  };
}

function orderError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function textId(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function availableFromBridge(row) {
  if (row?.ONHAND === null || row?.ONHAND === undefined || row?.ONHAND === ''
    || row?.BOOKED === null || row?.BOOKED === undefined || row?.BOOKED === '') return null;
  const onHand = Number(row.ONHAND);
  const booked = Number(row.BOOKED);
  return Number.isFinite(onHand) && Number.isFinite(booked) && booked >= 0 ? Math.floor(onHand - booked) : null;
}

// Pure server boundary used by the checkout tests. Browser titles, prices and
// quantities are not trusted: the reviewed index and fresh bridge response win.
//
// Instore lines are order *requests*, not reservations: live stock is not a
// gate here (owner decision, 2026-10-07). The team confirms availability when
// packing. The bridge row, when present, still supplies the current price and
// is logged so short stock is visible server-side.
export function resolveInstoreOrderLine(item, { indexRow, bridgeRow, normalRows = [], listingStatus = 'visible',arrivalStock } = {}) {
  const sku = textId(item?.product?.sku || item?.product?.id);
  if (!sku || textId(indexRow?.sku) !== sku || normalRows.length) throw orderError('Instore product could not be verified.', normalRows.length ? 409 : 503);
  if(sku==='8640000274')throw orderError('Christmas style lines must be verified together against their completed family.',409);
  // A removed/misleading product photo must never make a separately approved
  // SKU unorderable. Image visibility is presentation-only; the normal index,
  // duplicate and price gates stay authoritative.
  if (indexRow?.image_source !== 'nutstore' || indexRow?.is_active !== true || indexRow?.image_review_status !== 'verified' || indexRow?.visibility_status !== 'search_only') throw orderError('Instore product is no longer approved.', 409);
  if (listingStatus === 'hidden') throw orderError('Instore product is no longer available.', 409);
  const qty = Number(item?.qty);
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE) throw orderError('Invalid Instore quantity.');
  const title = cleanText(indexRow.title, sku);
  const bridgeMatches = textId(bridgeRow?.CODE) === sku;
  const bridgePrice = bridgeMatches ? websitePriceFromExVat(Number(bridgeRow?.PRICE_A)) : NaN;
  // Fresh Positill price first; the reviewed index price when the bridge has
  // no row for this SKU, so a product missing from Positill can still be requested.
  const price = Number.isFinite(bridgePrice) && bridgePrice > 0 ? bridgePrice : customerFacingCataloguePrice(indexRow?.price);
  if (!Number.isFinite(price) || price <= 0) throw orderError(`${title} (${sku}) has no current Instore price and cannot be ordered.`, 409);
  const available = arrivalStock?.qty??(bridgeMatches ? availableFromBridge(bridgeRow) : null);
  const availableQty = available === null ? null : Math.max(0, available);
  const stockRequest = availableQty === null
    ? { stockUnverified: true, requestedQty: qty }
    : availableQty < qty ? { availableQty, requestedQty: qty, shortfallQty: qty - availableQty } : null;
  let unit;
  try { unit=positillUnitObservation(sku,bridgeRow); }
  catch { throw orderError(`${title} (${sku}) needs its Positill selling unit checked before ordering.`,409); }
  if (item.product.unitsOfIssueVerified===true && normalizeUnitsOfIssue(item.product.unitsOfIssue, '')!==unit.unitsOfIssue) {
    throw orderError(`${title} (${sku}) has a changed Positill selling unit. Review this item before ordering.`,409);
  }
  const name = bridgeMatches ? cleanText(bridgeRow.DESCR, title) : title;
  const orderImage = reviewedPlateOrderImage(sku, cleanText(indexRow.image_url), item.preference) || cleanText(indexRow.image_url);
  return { qty, ...itemPreferenceFields(item), product: { id: sku, sku, code: textId(indexRow.barcode) || sku, barcode: textId(indexRow.barcode), name, price, image: orderImage, remoteImage: orderImage, sharedGalleryAnchor:cleanText(indexRow.image_url), ...unit, casePack: sellingUnitDetails(unit.unitsOfIssue).label, packDescription: '', minQty: 1,
    ...(stockRequest ? { stockRequest, availabilityState: 'request', availabilityLabel: 'Subject to confirmation' }
      : { availabilityState: 'in_stock', availabilityLabel: 'In stock' }),
    isExtendedRange: true } };
}

export async function resolveInstorePrices(items, { websiteOnlyRows = [], websiteOnlyProvider = null, index = null, fetchBridge = fetch, bridgeEnv = process.env } = {}) {
  if (!items.length) return [];
  if(items.some(item=>isCat07HistoricalAlias(item?.product?.sku||item?.product?.id)))throw orderError('Choose a style under Christmas product 8640000274; historical photo references are not separate stock.',409);
  const itemSkus = items.map((item) => textId(item?.product?.sku || item?.product?.id));
  if (itemSkus.some((sku) => !sku)) throw orderError('Each Instore order line needs a product code.');
  const skus = [...new Set(itemSkus)];
  index ||= stockClient();
  let indexRows; let normalRows; let listingControls;
  try {
    const [indexResult, normalSkuResult, normalBarcodeResult, listingResult] = await Promise.all([
      index.from('extended_range_items').select('sku, supplier_name, image_source_key, image_source, barcode, title, price, minimum_stock, image_url, image_review_status, visibility_status, is_active').in('sku', skus),
      index.from('website_stock').select('sku, barcode').in('sku', skus),
      index.from('website_stock').select('sku, barcode').in('barcode', skus),
      index.from('instore_listing_controls').select('sku, status').in('sku', skus),
    ]);
    if (indexResult.error || normalSkuResult.error || normalBarcodeResult.error || listingResult.error) throw indexResult.error || normalSkuResult.error || normalBarcodeResult.error || listingResult.error;
    if (websiteOnlyProvider) {
      const indexed = new Set((indexResult.data || []).map(row => textId(row.sku)));
      const missing = skus.filter(sku => !indexed.has(sku));
      websiteOnlyRows = missing.length ? (await websiteOnlyProvider({ skus: missing })).rows : [];
    }
    indexRows = mergeWebsiteOnlyIndex(indexResult.data || [], websiteOnlyRows.filter(row=>skus.includes(textId(row.sku))));
    normalRows = [...(normalSkuResult.data || []), ...(normalBarcodeResult.data || [])];
    listingControls = new Map((listingResult.data || []).map((row) => [textId(row.sku), String(row.status || '').trim().toLowerCase()]));
  } catch (error) {
    console.error('send-order: Instore index lookup failed:', error?.message || error);
    throw orderError('Current Instore product details could not be verified. Please try again.', 503);
  }
  const duplicates = new Map();
  for (const item of items) {
    const sku = textId(item?.product?.sku || item?.product?.id);
    const outcome = evaluateInstoreDuplicate({ sku }, { status: 'success', complete: true, variantsIncluded: true, checkedIdentifiers: [sku], rows: normalRows });
    duplicates.set(sku, outcome);
  }
  const bridgeUrl = String(bridgeEnv.STOCK_SQL_BRIDGE_URL || '').trim().replace(/\/$/, '');
  const bridgeKey = String(bridgeEnv.STOCK_SQL_BRIDGE_KEY || '').trim();
  // The bridge is best-effort for price and a stock log line only: a bridge
  // outage or an unknown SKU must not block an Instore order request.
  const bridgeBySku = new Map(),bridgeObservedAt=new Map();
  if (bridgeUrl.startsWith('https://') && bridgeKey) {
    await Promise.all(skus.map(async (sku) => {
      try {
        const response = await fetchBridge(`${bridgeUrl}/stmast`, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json', 'x-api-key': bridgeKey }, body: JSON.stringify({ sku }), signal: AbortSignal.timeout(15000) });
        if (response.ok) {const row=(await response.json())?.row;bridgeBySku.set(sku,row);bridgeObservedAt.set(sku,Date.now());}
        else console.warn('send-order: Instore bridge returned', response.status, 'for', sku);
      } catch (error) {
        console.warn('send-order: Instore bridge unreachable for', sku, error?.message || error);
      }
    }));
  } else {
    console.warn('send-order: Instore bridge not configured; using index prices');
  }
  const arrivals=await readArrivedStockRecords(index,skus);
  const verifiedArrivals=assertArrivedOrderTotals(items,arrivals,bridgeBySku);
  const contentSnapshot=await readInstoreWebsiteContent(index,skus);
  const familyItems=items.filter(item=>textId(item?.product?.sku||item?.product?.id)==='8640000274');
  let familyLines=[],familyLine=0;
  if(familyItems.length){
    const matching=indexRows.filter(row=>textId(row.sku)==='8640000274');
    if(matching.length!==1||duplicates.get('8640000274')?.decision!=='eligible'||listingControls.get('8640000274')==='hidden')throw orderError('Christmas family is unavailable or duplicated.',409);
    const row=matching[0],receipt=await readCompletedCat07Receipt(index,row),observedAt=bridgeObservedAt.get('8640000274');
    if(!Number.isSafeInteger(observedAt))throw orderError('Current Christmas stock must be refreshed.',409);
    const source=cat07CurrentSource(bridgeBySku.get('8640000274'),{now:observedAt});
    const canonicalItems=familyItems.map(item=>({...item,product:{...item.product,sku:'8640000274'}}));
    familyLines=resolveCat07OrderPreview(canonicalItems,{receipt,indexRow:{sku:row.sku,barcode:row.barcode,destination:'instore',image:row.image_url,hidden:false},source}).items;
    familyLines=familyLines.map(line=>({...line,product:{...line.product,name:cleanText(row.title,source.description)}}));
  }
  return items.map((item) => {
    const sku = textId(item?.product?.sku || item?.product?.id);
    const matching = indexRows.filter((row) => textId(row.sku) === sku);
    if (matching.length !== 1 || duplicates.get(sku)?.decision !== 'eligible') throw orderError('Instore product is unavailable or already listed in the main catalogue.', 409);
    const line=sku==='8640000274'?familyLines[familyLine++]:resolveInstoreOrderLine(item, { indexRow: matching[0], bridgeRow: bridgeBySku.get(sku), listingStatus: listingControls.get(sku) || 'visible',arrivalStock:verifiedArrivals.get(sku) });
    const bound={...line.product,instoreSourceIdentity:instoreContentSourceIdentity(matching[0])};
    const display=applyInstoreWebsiteContent([bound],contentSnapshot)[0];
    return display===bound?line:{...line,product:{...line.product,name:display.name,description:display.description,sourceDescription:line.product.name}};
  });
}

export async function resolveStandardPrices(items, { index = null, fetchBridge = fetch, bridgeEnv = process.env, readStock } = {}) {
  if (!items.length) return [];
  if (items.length > MAX_ORDER_LINES) {
    const error = new Error(`An order can contain at most ${MAX_ORDER_LINES} product lines.`);
    error.status = 400;
    throw error;
  }

  const skus = [...new Set(items
    .map((i) => String(i.product?.sku || i.product?.id || '').trim().toUpperCase())
    .filter(Boolean))];
  const barcodes = [...new Set(items
    .map((i) => String(i.product?.code || i.product?.barcode || '').trim())
    .filter(Boolean))];
  const productBySku = new Map();
  const productByBarcode = new Map();
  let incomingBySku;
  const sb = index || getStockClient();
  try {
    if (skus.length) {
      const { data, error } = await sb
        .from('website_stock')
        .select('sku, barcode, title, price, image_url_one, units_of_issue, pack_description, min_order_qty, stock_qty, available_stock, to_order')
        .in('sku', skus);
      if (error) throw error;
      for (const row of data || []) productBySku.set(String(row.sku).trim().toUpperCase(), row);
    }
    if (barcodes.length) {
      const { data, error } = await sb
        .from('website_stock')
        .select('sku, barcode, title, price, image_url_one, units_of_issue, pack_description, min_order_qty, stock_qty, available_stock, to_order')
        .in('barcode', barcodes);
      if (error) throw error;
      for (const row of data || []) {
        if (row.barcode != null) productByBarcode.set(String(row.barcode).trim(), row);
      }
    }
    const resolvedSkus = [...new Set([
      ...productBySku.values(),
      ...productByBarcode.values(),
    ].map((row) => row.sku).filter(Boolean))];
    incomingBySku = await loadIncomingAvailabilityMap(sb, resolvedSkus);
  } catch (err) {
    console.error('send-order: authoritative product lookup failed:', err?.message || err);
    const unavailable = new Error('Current product pricing could not be verified. Please try again.');
    unavailable.status = 503;
    throw unavailable;
  }

  const resolvedRows = items.map(item => {
    const product=item.product||{};
    const sku=String(product.sku||product.id||'').trim().toUpperCase();
    const barcode=String(product.code||product.barcode||'').trim();
    return productBySku.get(sku)||(barcode?productByBarcode.get(barcode):null);
  }).filter(Boolean);
  const uniqueRows = [...new Map(resolvedRows.map(row => [row.sku, row])).values()];
  const liveBySku = await currentShowroomStock(uniqueRows, incomingBySku, {readStock, fetchBridge, bridgeEnv});
  const stockPoolKey = row => {try{return showroomSourceCode(row);}catch{return '';}};
  const reviewChanges = [];
  const requestedBySku = new Map();
  const requestedByBarcode = new Map();
  const authItems = items.map((item, index) => {
    const product = item.product || {};
    const sku = String(product.sku || product.id || '').trim().toUpperCase();
    const barcode = String(product.code || product.barcode || '').trim();
    const qty = Number(item.qty);
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE) {
      const error = new Error(`Invalid quantity on order line ${index + 1}.`);
      error.status = 400;
      throw error;
    }
    const row = productBySku.get(sku) || (barcode ? productByBarcode.get(barcode) : null);
    const rawPrice = Number(row?.price);
    if (!row || !Number.isFinite(rawPrice) || rawPrice < 0) {
      const error = new Error(`Product on order line ${index + 1} is unavailable.`);
      error.status = 400;
      throw error;
    }
    const live = liveBySku.get(row.sku);
    const availability = live.availability;
    const price = customerFacingCataloguePrice(rawPrice);
    const toOrder = isToOrderProduct(row);
    const aggregateKey = textId(row.sku);
    const aggregate = requestedBySku.get(aggregateKey) || { qty: 0, row, availability, toOrder, submittedSnapshot: product.checkoutSnapshot || {} };
    aggregate.qty += qty;
    requestedBySku.set(aggregateKey, aggregate);
    // Distinct website variants can point at one Positill product. Their
    // capped quantities must not each consume the full shared balance.
    const sharedBarcode = stockPoolKey(row);
    if (sharedBarcode && !toOrder && !isLandedStockAvailable(availability)) {
      const group=requestedByBarcode.get(sharedBarcode)||{qty:0,stockQty:null,hasUnknown:false,variants:new Map(),units:new Set()};
      const stock=normaliseStockQty(availability.stockQty);
      group.qty+=qty;group.hasUnknown||=stock===null;
      if(stock!==null)group.stockQty=group.stockQty===null?stock:Math.min(group.stockQty,stock);
      group.variants.set(aggregateKey,{row,snapshot:product.checkoutSnapshot||{}});
      const rawUnit=row.units_of_issue||'EACH';
      group.units.add(stockUnitComparisonKey(rawUnit)??JSON.stringify(['invalid-unit',rawUnit]));
      requestedByBarcode.set(sharedBarcode,group);
    }
    const review = evaluateCheckoutSnapshot({
      sku: row.sku,
      name: cleanText(row.title, `Product on line ${index + 1}`),
      quantity: qty,
      isToOrder: toOrder,
      submittedSnapshot: product.checkoutSnapshot || {},
      currentPrice: price,
      currentStockQty: normaliseStockQty(availability.stockQty),
      allowKnownStockRequests: true,
      allowUnknownStockRequests: true,
      currentAvailability: availability,
    });
    if (review && (review.priceChanged || review.stockUnavailable)) reviewChanges.push(review);
    const minQty = Math.max(1, Math.min(MAX_QTY_PER_LINE, Math.floor(Number(row.min_order_qty) || 1)));
    if (qty < minQty) {
      const unitLabel = sellingUnitDetails(row.units_of_issue || 'EACH').label.toLowerCase();
      const error = new Error(`${cleanText(row.title, `Product on line ${index + 1}`)} has a minimum order of ${minQty} ${unitLabel}.`);
      error.status = 400;
      throw error;
    }
    const authoritativeSku = cleanText(row.sku);
    const authoritativeBarcode = cleanText(row.barcode);
    const unitsOfIssue = normalizeUnitsOfIssue(row.units_of_issue || 'EACH');
    return {
      qty,
      ...itemPreferenceFields(item),
      product: {
        id: authoritativeSku,
        sku: authoritativeSku,
        code: authoritativeBarcode,
        barcode: authoritativeBarcode,
        name: cleanText(row.title, authoritativeSku),
        price,
        image: reviewedColourOrderImage(authoritativeSku,cleanText(row.image_url_one),item.preference),
        remoteImage: reviewedColourOrderImage(authoritativeSku,cleanText(row.image_url_one),item.preference),
        ...(reviewedPublicationImages(authoritativeSku,cleanText(row.image_url_one))?{images:reviewedPublicationImages(authoritativeSku,cleanText(row.image_url_one))}:{}),
        sharedGalleryAnchor:cleanText(row.image_url_one),
        unitsOfIssue,
        casePack: sellingUnitDetails(unitsOfIssue).label,
        packDescription: cleanText(row.pack_description),
        minQty,
        availabilityState: availability.state,
        availabilityLabel: availability.label,
        stockQty: live.stockOnHand,
        stockOnHand: live.stockOnHand,
        stockSource: live.stockSource,
        stockCheckedAt: live.stockCheckedAt,
      },
    };
  });

  // Preferences form separate order lines but share the same physical SKU.
  // Resolve identifiers first so SKU/barcode aliases cannot split the cap.
  for (const { qty, row, availability, toOrder, submittedSnapshot } of requestedBySku.values()) {
    if (toOrder || isLandedStockAvailable(availability)) continue;
    const stockQty = normaliseStockQty(availability.stockQty);
    if (stockQty !== null && qty <= stockQty) continue;
    const aggregateReview = evaluateCheckoutSnapshot({
      sku: row.sku, name: cleanText(row.title, row.sku), quantity: qty,
      allowKnownStockRequests: true, allowUnknownStockRequests: true, submittedSnapshot, currentPrice: customerFacingCataloguePrice(Number(row.price)), currentStockQty: stockQty,
    });
    const existing = reviewChanges.filter(change => textId(change.sku) === textId(row.sku));
    if (existing.length) {
      for (const change of existing) Object.assign(change, { requestedQty: qty });
    } else if (aggregateReview && (aggregateReview.priceChanged || aggregateReview.stockUnavailable)) {
      reviewChanges.push(aggregateReview);
    }
  }

  for (const group of requestedByBarcode.values()) {
    if(group.variants.size>1 && group.units.size>1){
      const error=new Error('These product options have different selling units and need to be checked before ordering.');
      error.status=409;error.code='SHARED_STOCK_UNIT_MISMATCH';throw error;
    }
    if (group.variants.size<2 || (!group.hasUnknown && group.stockQty!==null && group.qty<=group.stockQty)) continue;
    for (const {row,snapshot} of group.variants.values()) {
      const change=evaluateCheckoutSnapshot({sku:row.sku,name:cleanText(row.title,row.sku),quantity:group.qty,allowKnownStockRequests:true,allowUnknownStockRequests:true,submittedSnapshot:snapshot,currentPrice:customerFacingCataloguePrice(Number(row.price)),currentStockQty:group.hasUnknown?null:group.stockQty});
      const existing=reviewChanges.find(entry=>textId(entry.sku)===textId(row.sku));
      if(existing)Object.assign(existing,{requestedQty:group.qty});
      else if(change && (change.priceChanged || change.stockUnavailable))reviewChanges.push(change);
    }
  }

  if (reviewChanges.length) {
    const error = new Error('Price or stock changed while you were shopping. Review the affected products before sending your order request.');
    error.status = 409;
    error.code = 'ORDER_REVIEW_REQUIRED';
    error.changes = reviewChanges;
    throw error;
  }

  // Preserve every requested quantity. A shortage is an order request for staff
  // review, not a reservation, stock adjustment, backorder or fulfilment promise.
  for (const item of authItems) {
    const aggregate = requestedBySku.get(textId(item.product.sku));
    const shared = requestedByBarcode.get(stockPoolKey(aggregate.row));
    const total = shared?.variants.size > 1 ? shared.qty : aggregate.qty;
    const stock = shared?.variants.size > 1 ? (shared.hasUnknown ? null : shared.stockQty) : normaliseStockQty(aggregate.availability.stockQty);
    if (!aggregate.toOrder && !isLandedStockAvailable(aggregate.availability) && stock === null) {
      item.product.stockRequest = { stockUnverified: true, requestedQty: total, sharedStock: shared?.variants.size > 1 };
    } else if (!aggregate.toOrder && !isLandedStockAvailable(aggregate.availability) && stock !== null && total > stock) {
      item.product.stockRequest = { availableQty: stock, requestedQty: total, shortfallQty: total - stock, sharedStock: shared?.variants.size > 1 };
    }
  }
  return authItems;
}

// The browser's isExtendedRange flag is a hint, not the source of truth: older
// account baskets lost it on save/restore. A line that is not in the main
// catalogue (by SKU or barcode) but is in the Instore index is an Instore line.
// Lookup failures fall back to the browser flag so checkout is never blocked
// by this reclassification step alone.
export async function detectUnflaggedInstoreSkus(items, client = null, { websiteOnlyRows = [], websiteOnlyProvider = null } = {}) {
  const unflagged = items.filter((item) => item?.product?.isExtendedRange !== true);
  const skus = [...new Set(unflagged.map((item) => textId(item?.product?.sku || item?.product?.id)).filter(Boolean))];
  if (!skus.length) return new Set();
  const websiteOnlyCodes = new Set(websiteOnlyManifest.items.map(item => textId(item.sku)));
  const requestedWebsiteOnly = websiteOnlyProvider ? skus.filter(sku => websiteOnlyCodes.has(sku)) : [];
  const barcodes = [...new Set(unflagged.map((item) => String(item?.product?.code || item?.product?.barcode || '').trim()).filter(Boolean))];
  try {
    client = client || getStockClient();
    const [bySku, byBarcode, instore] = await Promise.all([
      client.from('website_stock').select('sku, barcode').in('sku', skus),
      barcodes.length ? client.from('website_stock').select('sku, barcode').in('barcode', barcodes) : Promise.resolve({ data: [] }),
      client.from('extended_range_items').select('sku').in('sku', skus),
    ]);
    if (bySku.error || byBarcode.error || instore.error) throw bySku.error || byBarcode.error || instore.error;
    const mainSkus = new Set((bySku.data || []).map((row) => textId(row.sku)));
    const mainBarcodes = new Set((byBarcode.data || []).map((row) => String(row.barcode ?? '').trim()));
    // A listing may have moved into either catalogue since the manifest was built.
    // Only an exact SKU can replace website-only verification, never a client barcode.
    const indexed = new Set((instore.data || []).map(row => textId(row.sku)));
    if (websiteOnlyProvider) {
      const missing = skus.filter(sku => !mainSkus.has(sku) && !indexed.has(sku));
      websiteOnlyRows = missing.length ? (await websiteOnlyProvider({ skus: missing })).rows : [];
      const verified = new Set(websiteOnlyRows.map(row => textId(row.sku)));
      if (requestedWebsiteOnly.some(sku => !mainSkus.has(sku) && !indexed.has(sku) && !verified.has(sku))) {
        throw orderError('An Instore item could not be verified. Please try again.', 409);
      }
    }
    const instoreSkus = new Set(mergeWebsiteOnlyIndex(instore.data || [],websiteOnlyRows.filter(row=>skus.includes(textId(row.sku)))).map((row) => textId(row.sku)));
    const detected = new Set();
    for (const item of unflagged) {
      const sku = textId(item?.product?.sku || item?.product?.id);
      const barcode = String(item?.product?.code || item?.product?.barcode || '').trim();
      if (instoreSkus.has(sku) && !mainSkus.has(sku) && (websiteOnlyCodes.has(sku) || !mainBarcodes.has(barcode))) detected.add(sku);
    }
    return detected;
  } catch (error) {
    console.error('send-order: Instore line classification failed:', error?.message || error);
    if (requestedWebsiteOnly.length) throw orderError('An Instore item could not be verified. Please try again.', 409);
    return new Set();
  }
}

export async function resolveAuthoritativePrices(items, { classify = null, websiteOnlyProvider = null, index = null, fetchBridge = fetch, bridgeEnv = process.env, publicTransport=globalThis.fetch, readStock } = {}) {
  if(items.length>MAX_ORDER_LINES)throw orderError('Too many order lines.');
  const identities=item=>['sku','id','code','barcode'].map(key=>item?.product?.[key]).filter(value=>value!=null&&String(value).trim()!=='');
  if(items.some(item=>identities(item).some(isBallsAlias)))throw orderError('Choose a colour under Christmas product 8-34; historical photo references are not separate stock.',409);
  const ballsItems=items.filter(item=>identities(item).some(value=>textId(value)==='8-34'));
  if(ballsItems.length){
    // A family barcode fallback must not enter ordinary stock-request handling,
    // including unknown primary SKUs. Conflicting identities need a fresh card.
    if(ballsItems.some(item=>identities(item).some(value=>textId(value)!=='8-34')))throw orderError('Christmas ball product identifiers disagree. Refresh the product before ordering.',409);
    const canonical=ballsItems.map(item=>({...item,product:{...item.product,sku:'8-34',id:'8-34',code:'8-34',barcode:'8-34'}}));
    const resolved=await applyPublishedColourChoices(await resolveBallsPrices(canonical,{client:index||getStockClient(),fetchBridge,bridgeEnv,publicTransport}),index||(()=>getStockClient()));
    const others=items.filter(item=>!ballsItems.includes(item));let rest=[];
    try{if(others.length)rest=await resolveAuthoritativePrices(others,{classify,websiteOnlyProvider,index,fetchBridge,bridgeEnv,publicTransport,readStock});}
    catch(error){const match=/^(Product on order line|Invalid quantity on order line) (\d+)/.exec(error?.message||'');if(match){const original=items.indexOf(others[Number(match[2])-1]);if(original>=0)error.message=error.message.replace(`line ${match[2]}`,`line ${original+1}`);}throw error;}
    let a=0,b=0;return items.map(item=>ballsItems.includes(item)?resolved[a++]:rest[b++]);
  }

  if(items.some(item=>isCat07HistoricalAlias(item?.product?.sku||item?.product?.id)))throw orderError('Choose a style under Christmas product 8640000274; historical photo references are not separate stock.',409);
  if (items.length > MAX_ORDER_LINES) throw orderError(`An order can contain at most ${MAX_ORDER_LINES} product lines.`);
  const detectedInstore = await (classify ? classify(items) : detectUnflaggedInstoreSkus(items,index,{websiteOnlyProvider}));
  const isInstore = (item) => textId(item?.product?.sku||item?.product?.id)==='8640000274'
    || item?.product?.isExtendedRange === true
    || detectedInstore.has(textId(item?.product?.sku || item?.product?.id));
  const instoreItems = items.filter(isInstore);
  const standardItems = items.filter((item) => !isInstore(item));
  let resolvedInstore; let resolvedStandard;
  try {
    [resolvedInstore, resolvedStandard] = await Promise.all([resolveInstorePrices(instoreItems,{websiteOnlyProvider,index,fetchBridge,bridgeEnv}), resolveStandardPrices(standardItems,{index,fetchBridge,bridgeEnv,readStock})]);
  } catch (error) {
    // Line numbers inside each resolver count only that group; report the
    // basket's own line number to the customer.
    const match = /^(Product on order line|Invalid quantity on order line) (\d+)/.exec(error?.message || '');
    if (match) {
      const groupIndex = Number(match[2]) - 1;
      const basketIndex = items.indexOf(standardItems[groupIndex]);
      if (basketIndex >= 0) error.message = error.message.replace(`line ${match[2]}`, `line ${basketIndex + 1}`);
    }
    throw error;
  }
  let instoreIndex = 0; let standardIndex = 0;
  const resolved=items.map((item) => isInstore(item) ? resolvedInstore[instoreIndex++] : resolvedStandard[standardIndex++]);
  return applyPublishedColourChoices(resolved,index||(()=>getStockClient()));
}

// Re-read published photo choices using server credentials. Browser image URLs
// and cached choice manifests never authorize the saved order's photo.
export async function applyPublishedColourChoices(items,client){
  items=await enforceShowroomCheckout(items,client);
  const groups=await Promise.all(['website','instore'].map(async destination=>{
    const selected=items.filter(item=>(item.product.isExtendedRange===true?'instore':'website')===destination&&(item.preference||item.preferenceId));
    const unique=[...new Map(selected.map(item=>[item.product.sku,item.product])).values()];
    const archived=await attachArchivePublicationGalleries(unique,client,destination);
    const requiredSkus=new Set(selected.filter(item=>item.preferenceId).map(item=>item.product.sku));
    const optionalSkus=new Set(selected.filter(item=>!item.preferenceId).map(item=>item.product.sku));
    const required=await attachCatalogueSharedGalleries(archived.filter(product=>requiredSkus.has(product.sku)),client,destination,{strict:true});
    const optional=await attachCatalogueSharedGalleries(archived.filter(product=>optionalSkus.has(product.sku)),client,destination);
    const sharedBySku=new Map([...optional,...required].map(product=>[product.sku,product]));
    const prepared=archived.map(product=>sharedBySku.get(product.sku)||product);
    return attachCatalogueColourControls(prepared,client,destination,{allowSelected:true,includeSingle:true,strict:true});
  }));
  const bySku=new Map(groups.flat().map(product=>[`${product.isExtendedRange===true?'instore':'website'}:${product.sku}`,product]));
  const resolved=items.map(item=>{
    const product=bySku.get(`${item.product.isExtendedRange===true?'instore':'website'}:${item.product.sku}`);
    if(!product)return item;
    const managedGallery=typeof product.publicationColourGallery?.anchor==='string'&&Number.isInteger(product.publicationColourGallery.revision);
    const chosen=managedGallery?withReviewedColourPhoto({...product,colourControls:product.colourControls},item.preference,item.preferenceId)
      :product.publicationColourGallery?withReviewedColourPhoto({...product,colourControls:product.colourControls},item.preference)
        :{...item.product,colourControls:product.colourControls};
    if(item.preferenceId&&!chosen.selectedColourLabel){const error=Error('That colour/design option changed. Your basket is safe; reload the product and choose an option again.');error.status=409;throw error;}
    const control=colourControlFor(chosen,chosen.image);
    if(control?.unavailable){const error=Error(`${item.preference} is currently unavailable for ${item.product.name||item.product.sku}. Choose another colour; your basket has been kept.`);error.status=409;throw error;}
    const option=product.publicationColourGallery?.options?.find(candidate=>candidate.id===item.preferenceId
      ||[candidate.label,...(candidate.aliases||[])].some(label=>{
        const saved=String(item.preference||'').trim().toLowerCase(),key=String(label).trim().toLowerCase();
        return saved===key||saved.startsWith(`${key};`);
      }));
    let preference=item.preference;
    if(option&&chosen.selectedColourLabel&&preference){
      const prefix=new RegExp(`^${String(option.label).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?=\\s*;|$)`,'i');
      const alias=(option.aliases||[]).find(label=>preference.toLowerCase().startsWith(`${String(label).toLowerCase()};`));
      if(alias)preference=preference.replace(new RegExp(`^${String(alias).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}`,'i'),chosen.selectedColourLabel);
      else if(prefix.test(preference))preference=preference.replace(prefix,chosen.selectedColourLabel);
    }
    return chosen.image===item.product.image&&!control?.description&&preference===item.preference?item
      :{...item,...(preference!==item.preference?{preference}:{}),product:{...item.product,image:chosen.image,remoteImage:chosen.image,...(control?.description?{description:control.description}:{})}};
  });
  return resolved.map(item=>{
    if(!item.product?.sharedGalleryAnchor)return item;
    const product={...item.product};
    delete product.sharedGalleryAnchor;
    return {...item,product};
  });
}

function estimatedTotal(subtotal, discountAmount) {
  return Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100);
}

const ORDER_PDF_PAGE = { width: 595.28, height: 841.89, margin: 30 };
const ORDER_PDF_ROW_HEIGHT = 68;
const ORDER_PDF_CONTINUATION_LIMIT = 9;
const ORDER_PDF_COL = {
  number: 30,
  image: 45,
  code: 115,
  product: 190,
  qty: 365,
  unit: 398,
  total: 452,
  added: 521,
};

export function paginateOrderItems(itemCount, firstPageLimit = 9) {
  const count = Math.max(0, Number(itemCount) || 0);
  const firstLimit = Math.max(1, Math.min(9, Number(firstPageLimit) || 9));
  if (count <= firstLimit) return [count];

  const sizes = [firstLimit];
  let remaining = count - firstLimit;
  while (remaining > 0) {
    const size = Math.min(ORDER_PDF_CONTINUATION_LIMIT, remaining);
    sizes.push(size);
    remaining -= size;
  }

  // Avoid a continuation page containing only one item while still keeping
  // earlier pages usefully full.
  if (sizes.length > 1 && sizes.at(-1) === 1 && sizes.at(-2) > 2) {
    sizes[sizes.length - 2] -= 1;
    sizes[sizes.length - 1] = 2;
  }
  return sizes;
}

function drawInternalPdfLogo(doc) {
  const logoPath = path.join(process.cwd(), 'public', 'proto-trading-online-email.png');
  try {
    doc.image(logoPath, ORDER_PDF_PAGE.margin, 18, {
      fit: [178, 49],
      align: 'left',
      valign: 'center',
    });
  } catch {
    doc.rect(ORDER_PDF_PAGE.margin, 18, 178, 49).fill('#000000');
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#ffffff')
      .text('PROTO ', ORDER_PDF_PAGE.margin + 12, 33, { continued: true });
    doc.fillColor('#e02020').text('TRADING');
  }
}

function drawInternalPdfColumnHeader(doc, y) {
  const right = ORDER_PDF_PAGE.width - ORDER_PDF_PAGE.margin;
  doc.rect(ORDER_PDF_PAGE.margin, y, right - ORDER_PDF_PAGE.margin, 21).fill('#f8fafc');
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#64748b');
  doc.text('#', ORDER_PDF_COL.number + 4, y + 7, { width: 14 });
  doc.text('IMAGE', ORDER_PDF_COL.image + 3, y + 7, { width: 52 });
  doc.text('CODE', ORDER_PDF_COL.code, y + 7, { width: 68 });
  doc.text('PRODUCT', ORDER_PDF_COL.product, y + 7, { width: 170 });
  doc.text('QTY', ORDER_PDF_COL.qty, y + 7, { width: 27, align: 'center' });
  doc.text('UNIT PRICE', ORDER_PDF_COL.unit - 5, y + 7, { width: 50, align: 'right' });
  doc.text('TOTAL', ORDER_PDF_COL.total, y + 7, { width: 54, align: 'right' });
  doc.text('ADDED', ORDER_PDF_COL.added, y + 7, { width: 48, align: 'center' });
  doc.moveTo(ORDER_PDF_PAGE.margin, y + 21).lineTo(right, y + 21)
    .strokeColor('#cbd5e1').lineWidth(0.8).stroke();
  return y + 21;
}

// Customer preferences belong to a specific basket/order line, not to the
// product description or the staff's handwritten notes.
const ITEM_NOTE_X = ORDER_PDF_COL.code;
const ITEM_NOTE_WIDTH = ORDER_PDF_PAGE.width - ORDER_PDF_PAGE.margin - ITEM_NOTE_X - 8;
function internalPdfItemNote(doc, item) {
  const preference = normalizeItemPreference(item.preference);
  if (!preference) return { text: '', height: 0 };
  const text = 'Customer item note: ' + preference;
  const height = doc.font('Helvetica-Bold').fontSize(9)
    .heightOfString(text, { width: ITEM_NOTE_WIDTH, lineGap: 1 });
  return { text, height: Math.ceil(height) + 10 };
}

// Notes are measured before pagination so the complete note stays with its
// line (including on continuation pages), above totals and staff notes.
function paginateMeasuredOrderRows(rowHeights, firstRowsStart, promo) {
  const sizes = [];
  const finalBottom = promo?.code ? 700 : 718;
  let offset = 0;
  do {
    const start = sizes.length === 0 ? firstRowsStart : 72;
    const remaining = rowHeights.slice(offset);
    const remainingHeight = remaining.reduce((sum, height) => sum + height, 0);
    if (start + remainingHeight <= finalBottom) {
      sizes.push(remaining.length);
      break;
    }
    let y = start;
    let count = 0;
    while (count < remaining.length && y + remaining[count] <= 804) {
      y += remaining[count++];
    }
    // Leave a row for the final page if totals will not fit here.
    if (count === remaining.length && count > 1) count -= 1;
    // A long customer order note may occupy the first page. Subsequent
    // pages always have room for a validated item note (max 240 chars).
    if (count === 0 && sizes.length > 0) throw new Error('Order PDF item note exceeds page height');
    sizes.push(count);
    offset += count;
  } while (offset <= rowHeights.length);
  return sizes;
}

function drawInternalPdfProductRow(doc, item, rowNumber, y, rowHeight = ORDER_PDF_ROW_HEIGHT, note = { text: '', height: 0 }) {
  const right = ORDER_PDF_PAGE.width - ORDER_PDF_PAGE.margin;
  const product = item.product || {};
  const qty = Number(item.qty || 0);
  const price = Number(product.price || 0);
  const lineTotal = qty * price;
  const sku = cleanText(product.sku || product.id);
  const unitLabel = sellingUnitDetails(product.unitsOfIssue).label;
  const productDescription = `${stockRequestNote(product) ? `${stockRequestNote(product)} ` : ''}${cleanText(product.name, 'Unnamed product')} · ${unitLabel}${sku ? ` [SKU: ${sku}]` : ''}`;
  const verticalOffset = Math.max(0, (rowHeight - note.height - ORDER_PDF_ROW_HEIGHT) / 2);

  doc.font('Helvetica').fontSize(9).fillColor('#64748b')
    .text(String(rowNumber), ORDER_PDF_COL.number + 5, y + 30 + verticalOffset, { width: 12 });

  doc.roundedRect(ORDER_PDF_COL.image, y + 2 + verticalOffset, 64, 64, 6)
    .fillAndStroke('#ffffff', '#e2e8f0');
  if (product.imageBuffer) {
    try {
      doc.image(product.imageBuffer, ORDER_PDF_COL.image + 3, y + 5 + verticalOffset, {
        fit: [58, 58],
        align: 'center',
        valign: 'center',
      });
    } catch {
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#c40000')
        .text('IMAGE', ORDER_PDF_COL.image + 17, y + 30 + verticalOffset);
    }
  } else {
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#c40000')
      .text('IMAGE', ORDER_PDF_COL.image + 17, y + 30 + verticalOffset);
  }

  doc.font('Helvetica-Bold').fontSize(8.7).fillColor('#334155')
    .text(cleanText(product.code, '-'), ORDER_PDF_COL.code, y + 27 + verticalOffset, {
      width: ORDER_PDF_COL.product - ORDER_PDF_COL.code - 6,
      height: 22,
      ellipsis: true,
    });
  doc.font('Helvetica-Bold').fontSize(9.4).fillColor('#0f172a')
    .text(productDescription, ORDER_PDF_COL.product, y + 9 + verticalOffset, {
      width: ORDER_PDF_COL.qty - ORDER_PDF_COL.product - 7,
      height: 50,
      ellipsis: true,
      lineGap: 0.8,
    });
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a')
    .text(String(qty), ORDER_PDF_COL.qty, y + 27 + verticalOffset, { width: 27, align: 'center' });
  doc.font('Helvetica').fontSize(9).fillColor('#475569')
    .text(money(price), ORDER_PDF_COL.unit, y + 27 + verticalOffset, { width: 47, align: 'right' });
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a')
    .text(money(lineTotal), ORDER_PDF_COL.total, y + 27 + verticalOffset, { width: 58, align: 'right' });

  doc.rect(ORDER_PDF_COL.added + 12, y + 23 + verticalOffset, 22, 22)
    .strokeColor('#334155').lineWidth(1).stroke();
  if (note.text) {
    const noteY = y + rowHeight - note.height;
    doc.roundedRect(ITEM_NOTE_X - 4, noteY, right - ITEM_NOTE_X + 4, note.height - 3, 3).fill('#fff7ed');
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#7c2d12')
      .text(note.text, ITEM_NOTE_X, noteY + 3, { width: ITEM_NOTE_WIDTH, lineGap: 1 });
  }
  doc.moveTo(ORDER_PDF_PAGE.margin, y + rowHeight)
    .lineTo(right, y + rowHeight)
    .strokeColor('#e2e8f0').lineWidth(0.6).stroke();
  return y + rowHeight;
}

function drawInternalPdfTotals(doc, y, totals, promo) {
  const left = ORDER_PDF_PAGE.margin;
  const right = ORDER_PDF_PAGE.width - ORDER_PDF_PAGE.margin;

  doc.font('Helvetica').fontSize(8.5).fillColor('#475569')
    .text('Subtotal (incl. VAT)', left, y + 5);
  doc.font('Helvetica-Bold').fillColor('#0f172a')
    .text(money(totals?.subtotal), right - 90, y + 5, { width: 90, align: 'right' });
  y += 20;

  if (promo?.code) {
    doc.font('Helvetica').fontSize(8).fillColor('#15803d')
      .text(`Promo ${cleanText(promo.code)} (${Number(promo.discountPct || 0)}%)`, left, y + 3);
    doc.font('Helvetica-Bold').fillColor('#15803d')
      .text(`-${money(promo.discountAmount)}`, right - 90, y + 3, { width: 90, align: 'right' });
    y += 18;
  }

  doc.moveTo(left, y).lineTo(right, y).strokeColor('#cbd5e1').lineWidth(0.8).stroke();
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a')
    .text('Estimated total', left, y + 11);
  doc.font('Helvetica-Bold').fontSize(14).fillColor('#c40000')
    .text(money(totals?.total ?? totals?.subtotal), right - 120, y + 8, {
      width: 120,
      align: 'right',
    });
  return y + 35;
}

function drawInternalPdfStaffNotes(doc, y) {
  const left = ORDER_PDF_PAGE.margin;
  const right = ORDER_PDF_PAGE.width - ORDER_PDF_PAGE.margin;
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#334155').text('STAFF NOTES', left, y + 5);
  for (let line = 0; line < 2; line += 1) {
    const lineY = y + 20 + line * 16;
    doc.moveTo(left, lineY).lineTo(right, lineY).strokeColor('#94a3b8').lineWidth(0.6).stroke();
  }
}

export function formatPdfAddress(value, fallback = 'To confirm') {
  const text = (cleanText(value) || cleanText(fallback)).toUpperCase();
  const parts = text.split(/\s*,\s*/).map((part) => part.trim()).filter(Boolean);
  return parts.length > 1 ? parts.join('\n') : text;
}

export function buildPdfBuffer({
  items,
  customer,
  totals,
  deliveryMethod,
  customerNotes,
  promo,
  orderNumber,
  orderDate,
}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: ORDER_PDF_PAGE.margin,
      autoFirstPage: false,
      bufferPages: true,
    });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const safeItems = Array.isArray(items) ? items : [];
    const ref = cleanText(orderNumber, 'Pending');
    const customerCode = cleanText(customer?.customerCode);
    const dateLabel = orderDateLabel(orderDate);
    const deliveryAddress = formatPdfAddress(customer?.deliveryAddress || customer?.region);
    const invoiceAddress = formatPdfAddress(
      customer?.companyAddress || customer?.deliveryAddress || customer?.region,
    );
    const customerName = cleanText(customer?.name, 'Not provided');
    const business = cleanText(customer?.business, '');
    const note = cleanText(customerNotes, '');
    const contentWidth = ORDER_PDF_PAGE.width - ORDER_PDF_PAGE.margin * 2;

    doc.addPage();
    drawInternalPdfLogo(doc);
    doc.font('Helvetica-Bold').fontSize(20).fillColor('#0f172a')
      .text('INTERNAL ORDER SHEET', 255, 22, { width: 310, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a')
      .text('Order', 350, 51, { width: 70, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(14).fillColor('#c40000')
      .text(ref, 425, 48, { width: 140, align: 'right' });
    doc.font('Helvetica').fontSize(8.5).fillColor('#64748b')
      .text(`${customerCode ? `Customer code: ${customerCode} · ` : ''}${dateLabel} · ${cleanText(deliveryMethod, 'Delivery to confirm')}`, 255, 69, {
        width: 310,
        align: 'right',
      });
    doc.moveTo(ORDER_PDF_PAGE.margin, 82)
      .lineTo(ORDER_PDF_PAGE.width - ORDER_PDF_PAGE.margin, 82)
      .strokeColor('#cbd5e1').lineWidth(0.8).stroke();

    const panelY = 92;
    const panelHeight = 138;
    doc.roundedRect(ORDER_PDF_PAGE.margin, panelY, contentWidth, panelHeight, 8)
      .fillAndStroke('#f8fafc', '#dbe2ea');
    const dividerX = 313;
    doc.moveTo(dividerX, panelY + 10).lineTo(dividerX, panelY + panelHeight - 10)
      .strokeColor('#d1d9e2').lineWidth(0.7).stroke();

    doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a')
      .text('Invoice To', ORDER_PDF_PAGE.margin + 12, panelY + 10);
    let invoiceY = panelY + 27;
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a')
      .text(business || customerName, ORDER_PDF_PAGE.margin + 12, invoiceY, {
        width: 245,
        height: 12,
        ellipsis: true,
      });
    invoiceY += 12;
    if (business && customerName.toLowerCase() !== business.toLowerCase()) {
      doc.font('Helvetica').fontSize(8.3).fillColor('#334155')
        .text(customerName, ORDER_PDF_PAGE.margin + 12, invoiceY, {
          width: 245,
          height: 11,
          ellipsis: true,
        });
      invoiceY += 11;
    }
    doc.font('Helvetica').fontSize(8).fillColor('#334155')
      .text(invoiceAddress, ORDER_PDF_PAGE.margin + 12, invoiceY, {
        width: 245,
        height: 61,
        ellipsis: true,
        lineGap: 0.4,
      });
    doc.font('Helvetica').fontSize(8).fillColor('#475569')
      .text(`Phone: ${cleanText(customer?.phone, 'Not provided')}`, ORDER_PDF_PAGE.margin + 12, panelY + 119, {
        width: 120,
        height: 10,
        ellipsis: true,
      });
    doc.text(`Email: ${cleanText(customer?.email, 'Not provided')}`, ORDER_PDF_PAGE.margin + 133, panelY + 119, {
        width: 124,
        height: 10,
        ellipsis: true,
      });

    doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a')
      .text('Delivery Address', dividerX + 14, panelY + 10);
    let deliveryY = panelY + 27;
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a')
      .text(customerName, dividerX + 14, deliveryY, {
        width: 224,
        height: 12,
        ellipsis: true,
      });
    deliveryY += 12;
    if (business && customerName.toLowerCase() !== business.toLowerCase()) {
      doc.font('Helvetica').fontSize(8.3).fillColor('#334155')
        .text(business, dividerX + 14, deliveryY, {
          width: 224,
          height: 11,
          ellipsis: true,
        });
      deliveryY += 11;
    }
    doc.font('Helvetica').fontSize(8).fillColor('#334155')
      .text(deliveryAddress, dividerX + 14, deliveryY, {
        width: 224,
        height: 61,
        ellipsis: true,
        lineGap: 0.4,
      });
    // Order-wide instructions were previously clipped to a single line in
    // the address panel. Give them a separate, fully wrapped area.
    let firstTableHeaderY = panelY + panelHeight + 11;
    if (note) {
      const orderNoteWidth = contentWidth - 20;
      doc.font('Helvetica').fontSize(9);
      const noteHeight = Math.ceil(doc.heightOfString(note, { width: orderNoteWidth, lineGap: 1 }));
      const boxHeight = 26 + noteHeight;
      doc.roundedRect(ORDER_PDF_PAGE.margin, firstTableHeaderY, contentWidth, boxHeight, 5).fill('#fff7ed');
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#7c2d12')
        .text('CUSTOMER ORDER NOTES', ORDER_PDF_PAGE.margin + 10, firstTableHeaderY + 6);
      doc.font('Helvetica').text(note, ORDER_PDF_PAGE.margin + 10, firstTableHeaderY + 19, {
        width: orderNoteWidth, lineGap: 1,
      });
      firstTableHeaderY += boxHeight + 8;
    }

    const firstRowsStart = firstTableHeaderY + 21;
    const itemNotes = safeItems.map(item => internalPdfItemNote(doc, item));
    const hasMeasuredRows = Boolean(note) || itemNotes.some(item => item.height > 0);
    const rowHeights = itemNotes.map(item => ORDER_PDF_ROW_HEIGHT + item.height);
    const totalsReserve = promo?.code ? 102 : 84;
    const singlePageLimit = Math.max(1, Math.min(
      7,
      Math.floor((ORDER_PDF_PAGE.height - 24 - totalsReserve - firstRowsStart) / ORDER_PDF_ROW_HEIGHT),
    ));
    // Preserve the established layout for orders with no customer notes.
    const firstPageLimit = safeItems.length > singlePageLimit ? 8 : singlePageLimit;
    const pageSizes = hasMeasuredRows
      ? paginateMeasuredOrderRows(rowHeights, firstRowsStart, promo)
      : paginateOrderItems(safeItems.length, firstPageLimit);

    let itemOffset = 0;
    let finalContentY = firstRowsStart;
    pageSizes.forEach((pageSize, pageIndex) => {
      const isLastPage = pageIndex === pageSizes.length - 1;
      if (pageIndex > 0) {
        doc.addPage();
        doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a')
          .text(`Order ${ref}`, ORDER_PDF_PAGE.margin, 22);
        doc.font('Helvetica').fontSize(8).fillColor('#64748b')
          .text('Items continued', ORDER_PDF_PAGE.margin, 36);
        finalContentY = drawInternalPdfColumnHeader(doc, 51);
      } else {
        finalContentY = drawInternalPdfColumnHeader(doc, firstTableHeaderY);
      }

      // Expand rows within sensible limits so continuation and short pages use
      // the printable area instead of leaving an arbitrary block of whitespace.
      // The final page reserves a fixed lower zone for totals and staff notes.
      const tableBottomTarget = isLastPage
        ? (promo?.code ? 700 : 718)
        : 804;
      const pageRowHeight = pageSize > 0
        ? Math.max(
            ORDER_PDF_ROW_HEIGHT,
            Math.min(82, Math.floor((tableBottomTarget - finalContentY) / pageSize)),
          )
        : ORDER_PDF_ROW_HEIGHT;

      safeItems.slice(itemOffset, itemOffset + pageSize).forEach((item, index) => {
        finalContentY = drawInternalPdfProductRow(
          doc,
          item,
          itemOffset + index + 1,
          finalContentY,
          hasMeasuredRows ? rowHeights[itemOffset + index] : pageRowHeight,
          itemNotes[itemOffset + index],
        );
      });
      itemOffset += pageSize;

      if (isLastPage) {
        finalContentY = drawInternalPdfTotals(doc, finalContentY + 4, totals, promo);
        drawInternalPdfStaffNotes(doc, finalContentY + 3);
      }
    });

    const range = doc.bufferedPageRange();
    for (let page = range.start; page < range.start + range.count; page += 1) {
      doc.switchToPage(page);
      doc.page.margins.bottom = 0;
      doc.rect(ORDER_PDF_PAGE.margin, 812, contentWidth, 24).fill('#f8fafc');
      doc.moveTo(ORDER_PDF_PAGE.margin, 812)
        .lineTo(ORDER_PDF_PAGE.width - ORDER_PDF_PAGE.margin, 812)
        .strokeColor('#cbd5e1').lineWidth(0.8).stroke();
      doc.font('Helvetica').fontSize(8).fillColor('#64748b')
        .text(ref, ORDER_PDF_PAGE.margin + 8, 820, {
          width: 140,
          lineBreak: false,
        });
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#334155')
        .text(`Page ${page - range.start + 1} of ${range.count}`, ORDER_PDF_PAGE.margin, 818, {
          width: contentWidth,
          align: 'center',
          lineBreak: false,
        });
    }
    doc.flushPages();
    doc.end();
  });
}

function orderDateLabel(value) {
  const d = value ? new Date(value) : new Date();
  try {
    return d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

// Product table rows shared by both order emails. Mirrors the packing slip:
// #, image, code, product, qty.
function buildOrderEmailRows(items) {
  return items.map((item, i) => {
    const product = item.product || {};
    const qty = Number(item.qty || 0);
    const unitPrice = Number(product.price || 0);
    const lineTotal = qty * unitPrice;
    const code = escapeHtml(cleanText(product.code, '—'));
    const name = escapeHtml(cleanText(product.name, 'Product'));
    const preference = normalizeItemPreference(item.preference);
    const stockHtml = stockRequestNote(product) ? `<br><strong style="color:#92400e">${escapeHtml(stockRequestNote(product))}</strong>` : '';
    const preferenceHtml = preference ? `<br><span style="color:#64748b;font-size:11px;font-weight:600;">Preferred colour/design: ${escapeHtml(preference)} (subject to availability)</span>` : '';
    const unitLabel = escapeHtml(sellingUnitDetails(product.unitsOfIssue).label);
    const img = cleanText(product.image || product.remoteImage || '');
    const imgCell = /^https:\/\//i.test(img)
      ? `<img src="${escapeHtml(img)}" alt="" width="46" height="46" style="width:46px;height:46px;object-fit:cover;border-radius:8px;background:#f1f5f9;border:1px solid #e5e7eb;display:block;" />`
      : `<div style="width:46px;height:46px;border-radius:8px;background:#f1f5f9;border:1px solid #e5e7eb;"></div>`;
    return `
      <tr>
        <td style="padding:12px 10px;border-bottom:1px solid #ececec;color:#94a3b8;font-size:13px;font-weight:700;text-align:center;">${i + 1}</td>
        <td style="padding:12px 10px;border-bottom:1px solid #ececec;">${imgCell}</td>
        <td style="padding:12px 10px;border-bottom:1px solid #ececec;color:#475569;font-size:12px;font-weight:700;white-space:nowrap;">${code}</td>
        <td style="padding:12px 10px;border-bottom:1px solid #ececec;color:#0f172a;font-size:13px;font-weight:600;line-height:1.4;">${name}<br><span style="color:#64748b;font-size:11px;font-weight:600;">Sold as: ${unitLabel}</span>${preferenceHtml}${stockHtml}</td>
        <td style="padding:12px 7px;border-bottom:1px solid #ececec;color:#0f172a;font-size:14px;font-weight:800;text-align:center;">${qty}</td>
        <td style="padding:12px 7px;border-bottom:1px solid #ececec;color:#475569;font-size:12px;font-weight:700;text-align:right;white-space:nowrap;">${money(unitPrice)}</td>
        <td style="padding:12px 7px;border-bottom:1px solid #ececec;color:#0f172a;font-size:12px;font-weight:800;text-align:right;white-space:nowrap;">${money(lineTotal)}</td>
      </tr>`;
  }).join('');
}

// Single print-friendly, PROTO-branded order email used for BOTH the internal
// team notification and customer acknowledgement. Structured like the packing
// slip: order meta header, contact/delivery, product table, note, estimate.
export function buildOrderEmailHtml({
  audience = 'team',
  orderNumber,
  orderDate,
  customer,
  deliveryMethod,
  customerNotes,
  items = [],
  totals,
  promo,
  // Optional banner rendered above the line items — used to explain a missing
  // PDF attachment and offer the download link instead.
  notice = '',
}) {
  const isTeam = audience === 'team';
  const name = escapeHtml(cleanText(customer?.name, 'there'));
  const contactName = cleanText(customer?.name, 'Not provided');
  const businessName = cleanText(customer?.business);
  const distinctContact = businessName
    && contactName
    && businessName.toLowerCase() !== contactName.toLowerCase();
  const teamCustomerPrimary = escapeHtml(businessName || contactName);
  const teamCustomerContact = distinctContact
    ? `<div style="font-size:13px;color:#475569;line-height:1.6;">Contact: ${escapeHtml(contactName)}</div>`
    : '';
  const rows = buildOrderEmailRows(items);
  const itemCount = items.length;
  const ref = escapeHtml(cleanText(orderNumber, ''));
  const dateLabel = escapeHtml(orderDateLabel(orderDate));
  const delivery = escapeHtml(cleanText(deliveryMethod, 'To confirm'));

  const heading = isTeam ? 'New wholesale order' : 'Order received';
  const subheading = isTeam ? 'Straight from the trade portal' : "Thank you — we're on it";

  const metaCell = (label, value) => `
    <td style="padding:0 8px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#94a3b8;margin-bottom:3px;">${label}</div>
      <div style="font-size:14px;font-weight:800;color:#0f172a;">${value}</div>
    </td>`;

  const metaRow = `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border-collapse:collapse;background:#f8fafc;border:1px solid #eef2f7;border-radius:12px;">
      <tr>
        ${ref ? metaCell('Order', ref) : ''}
        ${metaCell('Order date', dateLabel)}
        ${metaCell('Shipping', delivery)}
      </tr>
    </table>`;

  const intro = isTeam
    ? `<p style="margin:0 0 22px;color:#334155;font-size:15px;line-height:1.6;">A new quote request just came in through the trade portal. The order-request PDF is attached. Customer, delivery and line items are below.</p>`
    : `<p style="margin:0 0 6px;color:#0f172a;font-size:18px;line-height:1.6;font-weight:800;">Hi ${name},</p>
       <p style="margin:0 0 22px;color:#334155;font-size:15px;line-height:1.6;">We've received your order request${itemCount ? ` (${itemCount} item${itemCount === 1 ? '' : 's'})` : ''}. Our team will be in touch shortly to confirm stock, final pricing and delivery. Here's your summary:</p>`;

  const contactBlock = isTeam
    ? `<table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;">
        <tr>
          <td style="vertical-align:top;padding-right:10px;width:50%;">
            <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#94a3b8;margin-bottom:6px;">Company / customer</div>
            <div style="font-size:14px;font-weight:800;color:#0f172a;line-height:1.5;">${teamCustomerPrimary}</div>
            ${teamCustomerContact}
            <div style="font-size:13px;color:#475569;line-height:1.6;">${escapeHtml(cleanText(customer?.email, 'No email'))}<br/>${escapeHtml(cleanText(customer?.phone, 'No phone'))}</div>
          </td>
          <td style="vertical-align:top;padding-left:10px;width:50%;">
            <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#94a3b8;margin-bottom:6px;">Delivery</div>
            <div style="font-size:14px;font-weight:800;color:#0f172a;line-height:1.5;">${delivery}</div>
            <div style="font-size:13px;color:#475569;line-height:1.6;">${escapeHtml(cleanText(customer?.region, 'Region to confirm'))}</div>
          </td>
        </tr>
      </table>`
    : '';

  const notesBlock = customerNotes
    ? `<div style="margin:22px 0 0;padding:14px 16px;background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#c2410c;margin-bottom:4px;">Note from customer</div>
        <div style="font-size:14px;color:#7c2d12;line-height:1.5;">${escapeHtml(cleanText(customerNotes))}</div>
      </div>`
    : '';

  const promoLine = promo?.code
    ? `<tr><td style="padding:2px 0;color:#15803d;font-size:13px;">Promo <strong>${escapeHtml(promo.code)}</strong>${promo.discountPct ? ` (${promo.discountPct}%)` : ''}</td><td style="padding:2px 0;text-align:right;color:#15803d;font-size:13px;font-weight:700;">−${money(promo.discountAmount)}</td></tr>`
    : '';
  const totalsBlock = `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 0;">
      <tr><td style="padding:2px 0;color:#475569;font-size:13px;">Subtotal (incl. VAT)</td><td style="padding:2px 0;text-align:right;color:#0f172a;font-size:13px;font-weight:700;">${money(totals?.subtotal)}</td></tr>
      ${promoLine}
      <tr><td style="padding:8px 0 0;color:#0f172a;font-size:15px;font-weight:800;">Estimated total</td><td style="padding:8px 0 0;text-align:right;color:#c40000;font-size:18px;font-weight:900;">${money(totals?.total ?? totals?.subtotal)}</td></tr>
    </table>
    <p style="margin:8px 0 0;color:#94a3b8;font-size:11px;line-height:1.5;">Estimated only — final pricing, stock and delivery are confirmed by our team on reply.</p>`;
  const paymentNotice = isTeam
    ? ''
    : `<div style="margin:22px 0 0;padding:15px 17px;background:#fff7f7;border:1px solid #fecaca;border-left:4px solid #c40000;border-radius:10px;">
        <div style="font-size:14px;font-weight:800;color:#7f1d1d;margin-bottom:4px;">Please do not pay this estimated amount.</div>
        <div style="font-size:13px;color:#7f1d1d;line-height:1.55;">Payment should only be made after you receive your official pro-forma invoice from Proto Trading.</div>
      </div>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/><title>${heading} — Proto Trading</title>
<style>
  @media print {
    body, .page-wrap, .receipt-card { background:#ffffff !important; }
    .page-wrap { padding:0 !important; }
    .receipt-card { border-color:#e5e7eb !important; box-shadow:none !important; }
  }
</style></head>
<body style="margin:0;padding:0;background:#ffffff;font-family:Arial,Helvetica,sans-serif;">
<table class="page-wrap" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;padding:24px 12px;"><tr><td align="center">
<table class="receipt-card" width="640" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e5e7eb;box-shadow:0 8px 24px rgba(15,23,42,0.08);">
<tr><td style="height:6px;background:#c40000;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td align="center" style="padding:28px 34px 24px;background:#ffffff;border-bottom:1px solid #e5e7eb;">
  <div style="display:inline-block;background:#000000;padding:4px 8px;border-radius:9px;margin-bottom:18px;line-height:0;overflow:hidden;">
    <img src="${PUBLIC_ASSET_URL}/proto-trading-online-email.png" alt="Proto Trading Online" width="280" height="77" style="display:block;width:280px;max-width:100%;height:auto;border:0;" />
  </div>
  <h1 style="margin:0;color:#0f172a;font-size:28px;line-height:1.2;font-weight:900;letter-spacing:-0.4px;">${heading}</h1>
  <p style="margin:10px 0 0;color:#475569;font-size:14px;line-height:1.6;">${subheading}${ref ? ` &nbsp;·&nbsp; <span style="color:#c40000;font-weight:800;">${ref}</span>` : ''}</p>
</td></tr>
<tr><td style="padding:34px 32px 30px;background:#ffffff;">
  ${notice}
  ${intro}
  ${metaRow}
  ${contactBlock}
  <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
    <thead>
      <tr>
        <th style="text-align:center;padding:0 10px 10px;font-size:11px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#94a3b8;border-bottom:2px solid #ececec;">#</th>
        <th style="text-align:left;padding:0 10px 10px;font-size:11px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#94a3b8;border-bottom:2px solid #ececec;">Image</th>
        <th style="text-align:left;padding:0 10px 10px;font-size:11px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#94a3b8;border-bottom:2px solid #ececec;">Code</th>
        <th style="text-align:left;padding:0 10px 10px;font-size:11px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#94a3b8;border-bottom:2px solid #ececec;">Product</th>
        <th style="text-align:center;padding:0 7px 10px;font-size:10px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#94a3b8;border-bottom:2px solid #ececec;">Qty</th>
        <th style="text-align:right;padding:0 7px 10px;font-size:10px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#94a3b8;border-bottom:2px solid #ececec;white-space:nowrap;">Unit price</th>
        <th style="text-align:right;padding:0 7px 10px;font-size:10px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#94a3b8;border-bottom:2px solid #ececec;white-space:nowrap;">Line total</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
    ${paymentNotice}
    ${totalsBlock}
  ${notesBlock}
  <p style="margin:26px 0 0;color:#666666;font-size:13px;line-height:1.6;">Questions? Contact us at <a href="mailto:online@proto.co.za" style="color:#c40000;">online@proto.co.za</a> or call <a href="tel:+27214615883" style="color:#c40000;">+27 21 461 5883</a>.</p>
</td></tr>
<tr><td align="center" style="padding:24px 34px;background:#ffffff;border-top:1px solid #e5e7eb;">
  <p style="margin:0 0 8px;color:#0f172a;font-size:18px;font-weight:900;">Proto Trading Online</p>
  <p style="margin:0;color:#64748b;font-size:13px;line-height:1.6;">De Roos Street, off Sir Lowry Road, District Six, Cape Town, South Africa</p>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

export function teamOrderSubject({ customer, orderNumber } = {}) {
  const contactName = cleanText(customer?.name);
  const businessName = cleanText(customer?.business);
  const distinctContact = businessName
    && contactName
    && businessName.toLowerCase() !== contactName.toLowerCase();
  const identity = businessName || contactName || 'a trade customer';
  const contactSuffix = distinctContact ? ` (${contactName})` : '';
  return `New order received from ${identity}${contactSuffix}${orderNumber ? ` — ${cleanText(orderNumber)}` : ''}`;
}

async function sendCustomerOrderAck({ customer, toEmail, orderNumber, items, totals, deliveryMethod, customerNotes, promo, providerKey }) {
  // Recipient is the AUTHENTICATED account email, never the client-supplied
  // customer.email — otherwise a logged-in user could make Proto's Brevo send
  // "order received" mail to any address they type. Name is cosmetic only.
  const to = cleanText(toEmail);
  if (!to || !to.includes('@')) {
    return { sent: false, recipient: to || null, error: 'Customer email address is unavailable' };
  }
  try {
    const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': process.env.BREVO_API_KEY,
      },
      body: JSON.stringify({
        ...essentialSender(),
        to: [{ email: to, name: cleanText(customer?.name) || to }],
        headers: { idempotencyKey: providerKey },
        subject: orderNumber
          ? `Order received ${orderNumber} — Proto Trading Online`
          : 'We have received your order — Proto Trading Online',
        htmlContent: buildOrderEmailHtml({
          audience: 'customer',
          orderNumber,
          customer,
          items: Array.isArray(items) ? items : [],
          totals,
          deliveryMethod,
          customerNotes,
          promo,
        }),
      }),
      // Bounded so a hung Brevo connection can't stall the order response.
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) {
      const body = await resp.json().catch(() => ({}));
      if (body.code === 'duplicate_parameter') return { sent: true, recipient: to, deduplicated: true, at: new Date().toISOString() };
      console.error('send-order: customer ack email error:', resp.status, JSON.stringify(body));
      return {
        sent: false,
        recipient: to,
        providerStatus: resp.status,
        error: body.message || `Brevo ${resp.status}`,
      };
    }
    const body = await resp.json().catch(() => ({}));
    return {
      sent: true,
      recipient: to,
      providerStatus: resp.status,
      messageId: body.messageId || body.message_id || null,
      at: new Date().toISOString(),
    };
  } catch (err) {
    console.error('send-order: customer ack email failed:', err?.message || err);
    return { sent: false, recipient: to, error: err?.message || 'Customer acknowledgement failed' };
  }
}

/** Persist a verified order. Idempotency is scoped to the authenticated user. */
export async function captureOrderRow({ supabase, userId, items, subtotal, deliveryMethod, customerNotes, promo, clientRef, requestHash, notificationSnapshot }) {
  try {
    if (clientRef) {
      const { data: existing, error: lookupError } = await supabase
        .from('orders')
        .select('*')
        .eq('client_ref', clientRef)
        .eq('customer_id', userId)
        .maybeSingle();
      if (lookupError) throw lookupError;
      if (existing) return assertMatchingOrder(existing, requestHash);
    }

    const rows = items.map((item) => {
      const product = item.product || {};
      const qty = Number(item.qty || 0);
      const unitPrice = Number(product.price || 0);
      return {
        productId: product.id,
        ...itemPreferenceFields(item),
        code: product.code,
        name: product.name,
        qty,
        unitPrice,
        lineTotal: unitPrice * qty,
        image: product.remoteImage || product.image || '',
        unitsOfIssue: normalizeUnitsOfIssue(product.unitsOfIssue || 'EACH'),
        sellingUnit: sellingUnitDetails(product.unitsOfIssue).label,
        packDescription: cleanText(product.packDescription),
        ...(product.stockRequest ? { stockRequest: product.stockRequest, stockNote: stockRequestNote(product) } : {}),
      };
    });

    const insertRow = {
      customer_id: userId,
      checkout_request_hash: requestHash,
      checkout_notification_snapshot: notificationSnapshot,
      items: rows,
      original_items: rows,
      final_items: rows,
      order_match: 'order-match',
      total_ex_vat: subtotal,
      delivery_method: deliveryMethod,
      ...(customerNotes ? { customer_notes: customerNotes } : {}),
      ...(items.some(item => item.product?.stockRequest) ? { order_change_notes: items.filter(item => item.product?.stockRequest).map(item => `${item.product.sku}: ${stockRequestNote(item.product)}`).join('\n') } : {}),
      ...(promo?.code ? {
        promo_code: promo.code,
        discount_pct: promo.discountPct,
        discount_amount: promo.discountAmount,
      } : {}),
      ...(clientRef ? { client_ref: clientRef } : {}),
    };

    const { data, error } = await supabase.from('orders').insert([insertRow]).select().single();
    if (error && error.code === '23505' && clientRef) {
      const { data: existing, error: existingError } = await supabase
        .from('orders')
        .select('*')
        .eq('client_ref', clientRef)
        .eq('customer_id', userId)
        .maybeSingle();
      if (existingError) throw existingError;
      if (existing) return assertMatchingOrder(existing, requestHash);
    }
    if (error) {
      console.error('send-order: server-side order capture failed:', error.message);
      return null;
    }
    return data;
  } catch (err) {
    if (err instanceof OrderReplayError) throw err;
    if (isMissingClientRefSchema(err)) {
      throw new OrderDeliverySchemaError(
        'Ordering is temporarily unavailable while duplicate-order protection is restored. Your basket is safe — please try again shortly.',
      );
    }
    console.error('send-order: server-side order capture failed:', err?.message || err);
    return null;
  }
}

const ORDER_HANDLER_DEPENDENCIES = { requireApprovedCustomer, getPortalAdminClient, resolveAuthoritativePrices, resolveOrderNotifyRecipients, prepareItems, buildPdfBuffer, buildOrderPdfBuffer, sendTeamEmailWithRetry, sendCustomerOrderAck, runOrderTeamNotify, readOrderNotifyLog, saveOrderNotifyLog, validatePromoCode, isCustomerEligibleForPromo, hasCustomerUsedPromo, claimPromoRedemption, finalisePromoRedemption, releasePromoRedemption };

export function createSendOrderHandler(overrides = {}) {
  const { requireApprovedCustomer, getPortalAdminClient, resolveAuthoritativePrices, resolveOrderNotifyRecipients, prepareItems, buildPdfBuffer, buildOrderPdfBuffer, sendTeamEmailWithRetry, sendCustomerOrderAck, runOrderTeamNotify, readOrderNotifyLog, saveOrderNotifyLog, validatePromoCode, isCustomerEligibleForPromo, hasCustomerUsedPromo, claimPromoRedemption, finalisePromoRedemption, releasePromoRedemption } = { ...ORDER_HANDLER_DEPENDENCIES, ...overrides };

  async function deliverCapturedOrder(captured, portal, user, res) {
    const { items: orderItems, customer, totals, deliveryMethod, customerNotes, promo, notifyEmails } = captured.checkout_notification_snapshot;
  const orderId = String(captured.id);
  const orderNumber = cleanText(captured.order_number);

  // Attachment generation is pure. Both renderers use the protected checkout
  // snapshot; storage and fulfilment handover run only inside their claim.
  let pdfBuffer = null;
  let pdfSource = 'order-email';
  try {
    const preparedItems = await prepareItems(orderItems);
    pdfBuffer = await buildPdfBuffer({
      items: preparedItems,
      customer,
      totals,
      deliveryMethod,
      customerNotes,
      promo,
      orderNumber,
      orderDate: captured.created_at,
    });
  } catch (err) {
    console.error('send-order: PDF generation failed:', err?.stack || err?.message || err);
    try {
      pdfBuffer = await buildOrderPdfBuffer({
        order: { id: orderId, order_number: orderNumber, created_at: captured.created_at, delivery_method: deliveryMethod, customer_notes: customerNotes },
        customer,
        items: orderItems.map(item => ({
          productId: item.product.id,
          code: item.product.code,
          name: item.product.name,
          ...itemPreferenceFields(item),
          qty: item.qty,
          stockNote: stockRequestNote(item.product),
        })),
      });
      pdfSource = 'fulfilment-fallback';
      console.warn('send-order: attached fulfilment PDF fallback:', orderNumber);
    } catch (fallbackErr) {
      console.error('send-order: fallback PDF generation failed:', fallbackErr?.stack || fallbackErr?.message || fallbackErr);
    }
  }

  // Brevo caps a message at ~10 MB and `content` is base64, which inflates the
  // PDF by ~33%. A large order (hundreds of lines, each with a product image)
  // can blow past that; Brevo then rejects the whole send and the team receives
  // NOTHING — the worst possible outcome, and it lands hardest on the biggest
  // orders. Cap the attachment well under the limit and fall back to a signed
  // download link rather than losing the notification.
  const pdfTooLarge = Boolean(pdfBuffer) && pdfBuffer.length > MAX_ATTACHMENT_BYTES;
  if (pdfTooLarge) {
    console.warn('send-order: order PDF too large to attach, sending download link instead', {
      orderNumber,
      pdfBytes: pdfBuffer.length,
      limitBytes: MAX_ATTACHMENT_BYTES,
      lineCount: orderItems.length,
    });
  }

  const attachment = pdfBuffer && !pdfTooLarge
    ? [{
        name: `proto-order-${cleanText(orderNumber, String(Date.now()))}.pdf`,
        content: pdfBuffer.toString('base64'),
      }]
    : undefined;

  // Signed, per-order link to the stored PDF. The route regenerates the file if
  // it is missing, so this works even when PDF generation failed a moment ago.
  const pdfLink = orderId && orderToken(orderId)
    ? `${APP_ORIGIN}/api/orders/${orderId}/pdf?k=${orderToken(orderId)}`
    : null;

  // The email ALWAYS goes out. Previously a missing attachment skipped the send
  // entirely, so a PDF failure silently cost the team the whole order.
  const pdfNotice = attachment
    ? ''
    : `<p style="margin:0 0 18px;padding:12px 16px;background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;color:#9a3412;font-size:14px;line-height:1.6;">
        <strong>${pdfTooLarge ? 'This order is too large to attach as a PDF.' : 'The order PDF could not be generated automatically.'}</strong><br/>
        ${pdfLink
          ? `Every line is listed below, and the full PDF is here: <a href="${pdfLink}" style="color:#c40000;font-weight:700;">Download order ${escapeHtml(cleanText(orderNumber, ''))}</a>`
          : 'Every line is listed below — open the order in the admin portal for the PDF.'}
      </p>`;

  const teamEmailResult = await deliverOrderChannel(portal, orderId, 'team_email', async (providerKey) => ({
    ...await sendTeamEmailWithRetry({
      sender: {
        name: process.env.BREVO_SENDER_NAME || 'Proto Trading Portal',
        email: process.env.BREVO_SENDER_EMAIL || 'online@proto.co.za',
      },
      to: notifyEmails.map((email) => ({ email })),
      replyTo: customer.email ? { email: customer.email } : undefined,
      // Reads as what it is — a new order from a customer — and carries the
      // order number so the team can find it without opening the mail.
      subject: teamOrderSubject({ customer, orderNumber }),
      htmlContent: buildOrderEmailHtml({ audience: 'team', orderNumber, customer, items: orderItems, totals, deliveryMethod, customerNotes, promo, notice: pdfNotice }),
      attachment,
      // Brevo applies this key when a timed-out request is retried, preventing
      // the same order email from being delivered twice.
      headers: { idempotencyKey: providerKey },
    }, orderNumber),
    pdfAttached: Boolean(attachment),
  }));

  const emailDeliveryFailed = !teamEmailResult.ok;
  const emailFailReason = teamEmailResult.error;
  const emailMessageId = teamEmailResult.messageId;
  const emailAttemptCount = teamEmailResult.attemptCount;
  const emailProviderStatus = teamEmailResult.status;

  if (teamEmailResult.ok) {
    console.info('send-order: team email accepted by Brevo', {
      orderNumber,
      recipients: notifyEmails,
      lineCount: orderItems.length,
      pdfAttached: Boolean(attachment),
      pdfBytes: pdfBuffer?.length ?? 0,
      pdfTooLarge,
      pdfLinkSent: !attachment && Boolean(pdfLink),
      pdfSource,
      attemptCount: emailAttemptCount,
      providerStatus: emailProviderStatus,
      messageId: emailMessageId || null,
    });
  }

  let notifyResult = null;
  let customerAckResult;
  if (orderId) {
    // The order is already durably saved at this point, and these three tasks
    // are independent of one another. Running them CONCURRENTLY (instead of
    // serially) cuts the time this function is held open from the sum of three
    // network fan-outs to the slowest one — which is what protects serverless
    // concurrency during a burst of checkouts. Each is individually best-effort:
    // a failure is logged and never fails the order.
    const [notifySettled, tierSettled, ackSettled] = await Promise.allSettled([
      // 1) Team WhatsApp notification (+ stored fulfilment PDF).
      deliverOrderChannel(portal, orderId, 'pdf', () => runOrderTeamNotify(orderId, {
        emailSent: !emailDeliveryFailed,
        emailRecipients: notifyEmails,
        emailMessageId,
        emailFailReason,
        emailAttemptCount,
        emailProviderStatus,
        pdfAttached: Boolean(attachment),
        pdfSource,
      })),

      // 2) Premium tier upgrade — recomputed from the immutable, protected
      //    checkout snapshot, never browser-editable order rows/client totals.
      (async () => {
        const supabase = getPortalAdminClient();
        const storedItems = orderItems;
        const serverTotal = storedItems.reduce(
          (sum, it) => sum + Number(it.product?.price || 0) * Number(it.qty || 0),
          0,
        );
        const qualifies = serverTotal > 4000 && storedItems.some((it) => Number(it.qty || 0) > 10);
        if (qualifies && captured.customer_id) {
          await supabase
            .from('customers')
            .update({ tier: 'premium' })
            .eq('id', captured.customer_id)
            .eq('tier', 'regular');
        }
      })(),

      // 3) Customer acknowledgement email (to their verified account email).
      deliverOrderChannel(portal, orderId, 'customer_email', (providerKey) => sendCustomerOrderAck({
        customer,
        toEmail: customer.email,
        providerKey,
        orderNumber,
        items: orderItems,
        totals,
        deliveryMethod,
        customerNotes,
        promo,
      })),
    ]);

    if (notifySettled.status === 'fulfilled') {
      notifyResult = notifySettled.value;
    } else {
      console.error('send-order: team notify failed:', notifySettled.reason?.message || notifySettled.reason);
    }
    customerAckResult = ackSettled.status === 'fulfilled'
      ? ackSettled.value
      : { sent: false, error: ackSettled.reason?.message || 'Customer acknowledgement failed' };
    // Keep a server-side trace for the other two as well — allSettled would
    // otherwise swallow them, leaving a missing acknowledgement email or a
    // silently-skipped tier upgrade with no evidence in the logs.
    for (const [label, settled] of [['premium tier check', tierSettled], ['customer ack email', ackSettled]]) {
      if (settled.status === 'rejected') {
        console.error(`send-order: ${label} failed:`, settled.reason?.message || settled.reason);
      }
    }

    // Complete the delivery audit only after the parallel send operations have
    // settled. Merging with the notification log preserves the WhatsApp/PDF
    // evidence written by runOrderTeamNotify while adding the independently
    // delivered customer acknowledgement result.
    try {
      const customerAck = customerAckResult;
      const currentLog = await readOrderNotifyLog(orderId) || { orderId };
      if (!customerAck?.pending) await saveOrderNotifyLog(orderId, {
        ...currentLog,
        customerEmailSent: Boolean(customerAck?.sent),
        customerEmailRecipient: customerAck?.recipient || cleanText(user?.email) || null,
        customerEmailMessageId: customerAck?.messageId || null,
        customerEmailProviderStatus: customerAck?.providerStatus ?? null,
        customerEmailFailReason: customerAck?.error || null,
        customerEmailAt: customerAck?.at || new Date().toISOString(),
      });
    } catch (err) {
      console.error('send-order: failed to persist customer acknowledgement audit:', err?.message || err);
    }

  }

  return res.status(200).json({
    success: true,
    orderId,
    orderNumber,
    dbCaptureFailed: false,
    emailDeliveryFailed,
    emailFailReason: emailDeliveryFailed ? emailFailReason : null,
    pdfAttached: Boolean(teamEmailResult.pdfAttached),
    emailMessageId,
    notify: notifyResult,
    notifyWarning: notifyResult && !notifyResult.ok
      ? notifyResult.statusBlockedReason || 'Order notification is awaiting confirmation'
      : null,
  });
  }

  return async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Preview is a visual/test environment only. Production uses the same
  // verified checkout path; this guard prevents a preview from sending mail or
  // creating an order while reviewers exercise the Instore basket.
  if (process.env.VERCEL_ENV === 'preview') {
    return res.status(403).json({ error: 'Ordering is disabled in Preview. Your basket has not changed.' });
  }

  const access = await requireApprovedCustomer(req, res);
  if (!access) return;
  const { user } = access;

  if (!process.env.BREVO_API_KEY) {
    return res.status(500).json({ error: 'Brevo API key not configured' });
  }

  const {
    items = [],
    clientRef: rawClientRef,
    deliveryMethod: rawDeliveryMethod,
    customerNotes: rawCustomerNotes,
    promoCode: rawPromoCode,
  } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'No order items supplied' });
  }

  const deliveryMethod = cleanText(rawDeliveryMethod);
  const customerNotes = cleanText(rawCustomerNotes);
  const allowedDeliveryMethods = new Set([
    "Customer's own courier",
    'Proto Trading delivers',
    'In store pick up',
  ]);
  if (!allowedDeliveryMethods.has(deliveryMethod)) {
    return res.status(400).json({ error: 'Delivery method is required' });
  }
  if (customerNotes.length > 2000) {
    return res.status(400).json({ error: 'Customer notes are too long.' });
  }
  const clientRef = cleanText(rawClientRef);
  if (!/^(?:[0-9a-f]{8}-[0-9a-f-]{27}|ref-[A-Za-z0-9-]{12,80})$/i.test(clientRef)) {
    return res.status(400).json({ error: 'Invalid checkout reference.' });
  }

  const portal = getPortalAdminClient();
  try {
    await assertOrderCaptureSchemaReady(portal);
    await assertOrderReplaySchemaReady(portal);
  } catch (error) {
    console.error('send-order: order capture schema is not ready:', error?.message || error);
    return res.status(error?.status || 503).json({
      error: error?.message || 'Ordering is temporarily unavailable. Your basket is safe — please try again shortly.',
      code: error?.code || 'ORDER_CAPTURE_SCHEMA_NOT_READY',
    });
  }

  let requestHash;
  try {
    requestHash = checkoutRequestHash({ items, deliveryMethod, customerNotes, promoCode: rawPromoCode });
    const existing = await findMatchingOrder(portal, user.id, clientRef, requestHash);
    if (existing) return deliverCapturedOrder(existing, portal, user, res);
  } catch (error) {
    return res.status(error?.status || 503).json({ error: error.message, code: error.code });
  }

  let orderItems;
  try {
    orderItems = await resolveAuthoritativePrices(items);
  } catch (err) {
    // Another same-reference request may have captured while this one was
    // validating stock. Recheck the saved intent before exposing a new review.
    try {
      const existing = await findMatchingOrder(portal, user.id, clientRef, requestHash);
      if (existing) return deliverCapturedOrder(existing, portal, user, res);
    } catch (error) {
      return res.status(error?.status || 503).json({ error: error.message, code: error.code });
    }
    return res.status(err?.status || 500).json({
      error: err?.message || 'Order items could not be verified.',
      code: err?.code || null,
      changes: Array.isArray(err?.changes) ? err.changes : undefined,
    });
  }
  const subtotal = computeSubtotal(orderItems);
  let promo = null;
  let promoRedemptionId = null;
  const promoCode = cleanText(rawPromoCode).toUpperCase();
  if (promoCode) {
    const promoResult = await validatePromoCode(promoCode, subtotal);
    if (!promoResult.valid) {
      return res.status(400).json({ error: promoResult.error || 'Invalid promo code.' });
    }
    try {
      if (!await isCustomerEligibleForPromo(portal, user.id, promoResult.code)) {
        return res.status(400).json({ error: 'PROTO75 is available only to eligible 10,000 Club customers.' });
      }
      if (await hasCustomerUsedPromo(portal, user.id, promoResult.code)) {
        const existing = await findMatchingOrder(portal, user.id, clientRef, requestHash);
        if (existing) return deliverCapturedOrder(existing, portal, user, res);
        return res.status(400).json({ error: 'This promo code has already been used on a previous order.' });
      }
    } catch (err) {
      return res.status(err?.status || 503).json({ error: err.message, code: err?.code || null });
    }
    promo = {
      code: promoResult.code,
      discountPct: promoResult.discountPct,
      discountAmount: promoResult.discountAmount,
    };
  }

  const totals = {
    subtotal,
    discountAmount: promo?.discountAmount || 0,
    total: promo ? estimatedTotal(subtotal, promo.discountAmount) : subtotal,
  };

  const notifyEmails = resolveOrderNotifyRecipients();

  const { data: profile, error: profileError } = await portal
    .from('customers')
    .select('*')
    .eq('id', user.id)
    .single();
  if (profileError || !profile) {
    console.error('send-order: customer profile lookup failed:', profileError?.message);
    return res.status(503).json({ error: 'Your customer profile could not be verified. Please try again.' });
  }
  // Prefer the trusted Positill account code once the customer has been created
  // there and the active-customer register has synced. The website profile is a
  // fallback for codes allocated manually in the portal. Matching is only by
  // the authenticated user's verified email.
  let customerCode = cleanText(profile.customer_code);
  try {
    const verifiedEmail = cleanText(user.email).toLowerCase();
    if (verifiedEmail) {
      const { data: positillCustomer } = await portal
        .from('proto_active_customers')
        .select('account_code')
        .eq('email', verifiedEmail)
        .maybeSingle();
      customerCode = cleanText(positillCustomer?.account_code) || customerCode;
    }
  } catch (err) {
    console.warn('send-order: Positill customer code lookup failed:', err?.message || err);
  }

  const customer = {
    name: cleanText(
      profile.contact_name || profile.name || profile.first_name || profile.business_name,
      'Trade customer',
    ),
    business: cleanText(profile.business_name),
    customerCode,
    email: cleanText(user.email),
    phone: cleanText(profile.phone),
    companyAddress: cleanText(profile.company_address || profile.delivery_address, 'To confirm'),
    deliveryAddress: cleanText(profile.delivery_address || [
      profile.unit_number ? `Unit ${profile.unit_number}` : '',
      profile.street_name,
      profile.suburb,
      profile.city,
      profile.postal_code,
      profile.province,
      profile.country,
    ].filter(Boolean).join(', '), 'To confirm'),
    region: cleanText([profile.city, profile.province, profile.country].filter(Boolean).join(', '), 'To confirm'),
  };

  if (promo?.code) {
    try {
      promoRedemptionId = await claimPromoRedemption(portal, { customerId: user.id, code: promo.code });
      if (!promoRedemptionId) {
        const existing = await findMatchingOrder(portal, user.id, clientRef, requestHash);
        if (existing) return deliverCapturedOrder(existing, portal, user, res);
        return res.status(409).json({ error: 'A checkout using this promo is still being captured. Please try this same checkout again shortly.', code: 'PROMO_REDEMPTION_IN_PROGRESS' });
      }
    } catch (error) {
      return res.status(error?.status || 503).json({ error: error.message, code: error?.code || null });
    }
  }

  let captured;
  try {
    captured = await captureOrderRow({
      supabase: portal,
      userId: user.id,
      items: orderItems,
      subtotal,
      deliveryMethod,
      customerNotes,
      promo,
      clientRef,
      requestHash,
      notificationSnapshot: { version: 1, items: orderItems, customer, totals, deliveryMethod, customerNotes, promo, notifyEmails },
    });
  } catch (error) {
    await releasePromoRedemption(portal, promoRedemptionId);
    if (error instanceof OrderDeliverySchemaError || error instanceof OrderReplayError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    throw error;
  }
  if (!captured?.id) {
    await releasePromoRedemption(portal, promoRedemptionId);
    return res.status(500).json({
      error: 'Your order could not be submitted. Nothing was lost from your cart — please try again.',
    });
  }
  const orderId = String(captured.id);
  const orderNumber = cleanText(captured.order_number);
  await finalisePromoRedemption(portal, { redemptionId: promoRedemptionId, orderId, orderNumber });
  return deliverCapturedOrder(captured, portal, user, res);
}

}

export default createSendOrderHandler({resolveAuthoritativePrices:items=>resolveAuthoritativePrices(items,{websiteOnlyProvider:runtimeWebsiteOnlyProvider})});

