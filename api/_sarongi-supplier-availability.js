import { readCompleteRows } from './_complete-rows.js';
import { attachSarongiAvailability } from '../lib/sarongi-supplier-availability.mjs';
import {visibleSupplierProducts} from '../lib/supplier-customer-visibility.mjs';

// Read the website's existing supplier index, including hidden Instore source
// rows moved to Showroom. Never unhide a listing or change stock/source data.
export async function withSarongiAvailability(products, client) {
  let rows = [];
  try {
    rows = await readCompleteRows(() => client.from('extended_range_items')
      .select('sku, supplier_name', {count:'exact'}).eq('supplier_name','SARONGI'));
  } catch {
    // Catalogue remains usable with the exact reviewed-code fallback.
  }
  return visibleSupplierProducts(attachSarongiAvailability(products, rows));
}
