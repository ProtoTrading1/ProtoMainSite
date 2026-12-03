import { SARONGI_REQUEST_SKUS } from './sarongi-instore-requests.mjs';

// User's standing website rule, confirmed 3 December 2026. Supplier availability
// is distinct from a numeric Positill balance and grants no publication rights.
const reviewedCodes = new Set([...SARONGI_REQUEST_SKUS, 'KBRA2013']);
export function isSarongiSupplier(product) {
  const supplier = String(product?.supplier_name || product?.supplier || '').trim().toUpperCase();
  return supplier === 'SARONGI' || product?.supplierAvailabilitySource === 'sarongi'
    || reviewedCodes.has(String(product?.sku || product?.id || '').trim().toUpperCase());
}

export function attachSarongiAvailability(products, supplierRows = []) {
  const codes = new Set(supplierRows.filter(row => String(row?.supplier_name || '').trim().toUpperCase() === 'SARONGI')
    .map(row => String(row.sku || '').trim().toUpperCase()).filter(Boolean));
  const mark = product => {
    const variants = Array.isArray(product.variants) ? product.variants.map(mark) : null;
    return { ...product, ...(isSarongiSupplier(product) || codes.has(String(product.sku || '').trim().toUpperCase())
      ? {supplierAvailabilitySource:'sarongi'} : {}), ...(variants ? {variants} : {}) };
  };
  return products.map(mark);
}
