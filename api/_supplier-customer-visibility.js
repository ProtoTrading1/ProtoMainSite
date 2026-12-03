import {readShowroomBatchStock} from '../lib/showroom-batch-stock.mjs';
import {excelStockConfirmed} from '../lib/supplier-stock-confirmation.mjs';
import {supplierVisibilityScoped,visibleSupplierProducts} from '../lib/supplier-customer-visibility.mjs';

// Called only after normal listing, image, duplicate, price and customer-auth
// checks. The batch report is SELECT-only. No basket, stock or publication write.
export async function visibleInstoreSupplierProducts(products,{readStock=readShowroomBatchStock,now=Date.now}={}) {
  const targets=products.filter(product=>supplierVisibilityScoped(product)&&!excelStockConfirmed(product));
  const codes=[...new Set(targets.map(product=>product.sku))];
  let observations=new Map();
  try{if(codes.length)observations=await readStock(codes);}catch{/* Unconfirmed stock is hidden, never invented. */}
  const refreshed=products.map(product=>{
    if(!supplierVisibilityScoped(product)||excelStockConfirmed(product))return product;
    const stock=observations.get(product.sku);
    if(stock?.sourceCode!==product.sku||stock?.stockSource!=='positill_live'||!Number.isSafeInteger(stock.qty)||stock.qty<0)
      return {...product,stockSource:'unavailable',stockQty:null,stockOnHand:null};
    return {...product,stockQty:stock.qty,stockOnHand:stock.qty,stockSource:'positill_live',stockCheckedAt:stock.stockCheckedAt};
  });
  return visibleSupplierProducts(refreshed,{now:now()});
}
