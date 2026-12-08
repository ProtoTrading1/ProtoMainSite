import { productSellingUnit } from '../../lib/positill-selling-unit.mjs';

// Display the recorded selling unit only. Product titles and pack descriptions
// can describe contents, not the quantity purchased by a basket increment.
export function schoolSellingUnitLabel(product) {
  if (product?.isVariantGroup) return 'Choose an option to see how it is sold.';
  const recorded = String(product?.unitsOfIssue ?? '').trim();
  const unit = !recorded && !product?.isExtendedRange ? 'Unit not specified' : productSellingUnit(product).label;
  const minimum = Number.isSafeInteger(product?.minQty) && product.minQty > 1 ? ` · Minimum quantity: ${product.minQty}` : '';
  return `Sold as: ${unit}${minimum}`;
}

export function schoolPriceUnitSuffix(product) {
  if (product?.isVariantGroup) return '';
  if (!String(product?.unitsOfIssue ?? '').trim() && !product?.isExtendedRange) return '';
  return productSellingUnit(product).priceSuffix;
}
