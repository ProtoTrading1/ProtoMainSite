import {isSarongiSupplier} from './sarongi-supplier-availability.mjs';
import {excelStockConfirmed,verifiedPositivePositillStock} from './supplier-stock-confirmation.mjs';

export const supplierVisibilityScoped=product=>isSarongiSupplier(product)||excelStockConfirmed(product);
export function visibleSupplierProducts(products,{now=Date.now()}={}) {
  return products.flatMap(product=>{
    if(product.isVariantGroup&&Array.isArray(product.variants)){
      const variants=visibleSupplierProducts(product.variants,{now});
      if(!variants.length)return [];
      if(variants.length===product.variants.length&&variants.every((variant,index)=>variant===product.variants[index]))return [product];
      return [{...product,variants,variantCount:variants.length}];
    }
    if(!supplierVisibilityScoped(product))return [product];
    return excelStockConfirmed(product)||verifiedPositivePositillStock(product,now)?[product]:[];
  });
}
