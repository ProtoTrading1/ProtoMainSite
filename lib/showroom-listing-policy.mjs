import {resolveProductAvailability} from './product-availability.mjs';

export function applyShowroomPolicy(product, policy = {}) {
  if (product?.isExtendedRange) return product;
  const allowZero = policy.allowZeroStock === true;
  const next = {...product, showroomHidden: policy.hidden === true,
    showroomAllowZeroStock: allowZero, showroomPolicyRevision: policy.revision || 0};
  if (allowZero) {
    next.toOrder = true;
    next.orderableWhenOutOfStock = true;
    next.availability = resolveProductAvailability({stockQty: product.stockOnHand ?? product.stockQty,
      toOrder: true, incoming: product.availability || product});
  }
  return next;
}

export async function readShowroomPolicies(products, client, {customer = true} = {}) {
  if (!Array.isArray(products) || !products.length) return products;
  const source = typeof client === 'function' ? client() : client;
  const skus = [...new Set(products.filter(p=>!p.isExtendedRange).map(p=>p.sku).filter(Boolean))];
  const policies = new Map();
  for (let start=0; start<skus.length; start+=200) {
    const {data,error} = await source.rpc('website_showroom_listing_policy_v1',
      {p_action:'read',p_body:{skus:skus.slice(start,start+200)}});
    if (error || !Array.isArray(data)) throw Object.assign(Error('Showroom listing status could not be verified.'),{status:503});
    for (const policy of data) {
      if (!skus.slice(start,start+200).includes(policy.sku) || policies.has(policy.sku)
        || typeof policy.hidden!=='boolean' || typeof policy.allowZeroStock!=='boolean'
        || !Number.isSafeInteger(policy.revision) || policy.revision<1) {
        throw Object.assign(Error('Showroom listing status is invalid.'),{status:503});
      }
      policies.set(policy.sku,policy);
    }
  }
  return products.map(p=>applyShowroomPolicy(p,policies.get(p.sku)))
    .filter(p=>!customer || p.isExtendedRange || !p.showroomHidden);
}

export async function enforceShowroomCheckout(items,client) {
  const products=await readShowroomPolicies(items.map(i=>i.product),client,{customer:false});
  return items.map((item,index)=>{
    const product=products[index];
    if (product.showroomHidden) throw Object.assign(Error(`${product.sku} is hidden from Showroom customers. Your basket has been kept.`),{status:409});
    return {...item,product};
  });
}
