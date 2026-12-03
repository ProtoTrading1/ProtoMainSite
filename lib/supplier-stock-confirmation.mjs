import manifest from './supplier-confirmed-stock.json' with {type:'json'};
import reviewed from './supplier-stock-list-20261124.json' with {type:'json'};
import {TURTLE_BRACELET_COLOURS} from './kbra2013-colours.mjs';

// Supplier punctuation differs from the existing exact Positill code, e.g.
// B-BOW-2104 -> B-BOW2104. Keep every colour/size suffix; never use prefixes.
const key=value=>{const text=String(value||'').trim().toUpperCase();return /^[A-Z0-9][A-Z0-9._/-]{0,63}$/.test(text)?text.replace(/[^A-Z0-9]/g,''):'';};
const listed = new Set(manifest.positiveCodes.map(key));
const shared = new Set(reviewed.photos.filter(photo=>listed.has(key(photo.supplierCode))).map(photo=>photo.sku));
export function excelNamedColourConfirmed(sku,label) {
  if(sku!=='KBRA2013'||!reviewed.namedOptions?.[sku]?.includes(label))return false;
  const photo=TURTLE_BRACELET_COLOURS.find(option=>option.label===label);
  return Boolean(photo&&listed.has(key(photo.image.split('/').pop().replace(/\.[^.]+$/,''))));
}
if(TURTLE_BRACELET_COLOURS.some(option=>excelNamedColourConfirmed('KBRA2013',option.label)))shared.add('KBRA2013');
export function excelStockConfirmed(product) {
  if(typeof product==='string')product={sku:product};
  const sku=String(product?.sku||product?.id||'').trim().toUpperCase();
  return Boolean(sku&&(shared.has(sku)||[sku,product?.barcode,product?.code].some(value=>listed.has(key(value)))));
}
export function excelOrPositillAvailable(product,qty) {
  return excelStockConfirmed(product)||qty!==null&&qty!==undefined&&qty!==''&&Number.isFinite(Number(qty))&&Number(qty)>0;
}

// The UI may use a positive live reading only after the normal authenticated
// source lookup. A stale catalogue balance or supplier name is not proof.
export function verifiedPositivePositillStock(product,now=Date.now()) {
  const qty=product?.stockOnHand??product?.stockQty;
  if(qty===null||qty===undefined||!Number.isFinite(Number(qty))||Number(qty)<=0)return false;
  const observation=product?.showroomStockObservation;
  const stamp=observation?.status==='verified'?observation.checkedAt:product?.stockCheckedAt||product?.checked_at;
  const verified=observation?.status==='verified'||product?.stockSource==='positill_live'
    ||product?.unitsOfIssueVerified===true&&product?.unitsOfIssueSource==='positill_live';
  const age=now-Date.parse(stamp);
  return Boolean(verified&&Number.isFinite(age)&&age>=-1000&&age<30000);
}
